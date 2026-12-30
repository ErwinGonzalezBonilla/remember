"""Repetir una petición no crea nada dos veces (cabecera Idempotency-Key, un UUID por acción).

La app manda la misma clave al reintentar. Si este usuario ya la usó en las últimas 24 horas, se devuelve la respuesta
original sin ejecutar nada. Todo está en la base de datos, así que funciona con varias copias del servidor (Vercel):

1. Se reserva la clave (única por usuario). Quien llega segundo con la misma espera la respuesta del primero.
2. Lo que crea el endpoint y la marca `committed` van en la MISMA transacción (after_flush): si el servidor se cae justo
   después de guardar, se sabe que se guardó y no se repite.
3. Al terminar bien se guarda la respuesta. Si falla sin haber guardado nada, la clave queda libre para reintentar.
"""
import json
import re
import time
from datetime import datetime, timedelta, timezone

import anyio
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import delete, event, select, update
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from .database import SessionLocal
from .deps import get_current_user
from .i18n import tr
from .models import AuthAttempt, IdempotencyKey, UserSession
from .sessions import aware

KEEP = timedelta(hours=24)
UPLOAD_KEEP = timedelta(minutes=10)   # el permiso de subida caduca a los 15: uno más viejo no serviría de nada
STALE = timedelta(minutes=5)          # más que la vida de una función: quien la reservó ya no va a responder
WAIT = 10.0                           # segundos esperando a la primera petición con la misma clave
VALID = re.compile(r"[\w-]{8,80}")
UPLOADS = "/api/uploads"

# Lo que crea algo. Fuera quedan el acceso, la seguridad y las invitaciones: sus respuestas llevan secretos
CREATES = {
    "POST": re.compile(r"/api/(uploads|people(/\d+/(chat|collection|photo))?|memories(/\d+/(media|comments))?"
                       r"|ideas(/\d+/(share|unshare|converted))?|capsules(/\d+/(items|cover|seal|seen|comments))?"
                       r"|connect/requests(/\d+/(accept|reject))?)"),
    "PUT": re.compile(r"/api/(memories|capsules)/\d+/reaction"),
}


@event.listens_for(SessionLocal, "after_flush")
def _mark(session, _ctx):
    """El endpoint está guardando algo: queda apuntado en su misma transacción."""
    row_id = session.info.get("idempotency")
    if row_id and any(not isinstance(o, (UserSession, AuthAttempt)) for o in (*session.new, *session.dirty, *session.deleted)):
        session.connection().execute(update(IdempotencyKey).where(IdempotencyKey.id == row_id).values(committed=True))


def _user_id(scope) -> int | None:
    """Quién llama, con su sesión activa. None: que responda el endpoint (401)."""
    scheme, _, token = Request(scope).headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer":
        return None
    with SessionLocal() as db:
        try:
            return get_current_user(Request(scope), HTTPAuthorizationCredentials(scheme=scheme, credentials=token), db).id
        except HTTPException:
            return None


def _claim(user_id: int, key: str, route: str):
    """("run", id) si toca ejecutarla, ("reply", respuesta) si ya se sabe qué contestar o ("wait", None)."""
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        db.execute(delete(IdempotencyKey).where(IdempotencyKey.created_at < now - KEEP))
        db.commit()
        row = IdempotencyKey(user_id=user_id, key=key, route=route, created_at=now)
        db.add(row)
        try:
            db.commit()
            return "run", row.id
        except IntegrityError:
            db.rollback()
        row = db.scalar(select(IdempotencyKey).where(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key))
        if row is None:        # la primera acaba de fallar y soltó la clave
            return "wait", None
        if row.route != route:
            return "reply", JSONResponse({"detail": tr("errores.esa-clave-ya-se-uso-para-otra-accion")}, 422)
        age = now - aware(row.created_at)
        if row.status is not None and not (route == f"POST {UPLOADS}" and age > UPLOAD_KEEP):
            return "reply", Response(row.body or None, row.status, {"Idempotent-Replayed": "true"},
                                     "application/json" if row.body else None)
        if row.status is None and age < STALE:
            return "wait", None
        if row.status is None and row.committed:
            return "reply", JSONResponse({"detail": tr("errores.ya-se-guardo")}, 409)
        # Se quedó a medias sin guardar nada (o es un permiso de subida caducado): la toma una sola petición
        taken = db.execute(update(IdempotencyKey).where(IdempotencyKey.id == row.id, IdempotencyKey.created_at == row.created_at)
                           .values(created_at=now, status=None, body=None, committed=False))
        db.commit()
        return ("run", row.id) if taken.rowcount else ("wait", None)


def _finish(row_id: int, status: int, body: bytes):
    with SessionLocal() as db:
        this = IdempotencyKey.id == row_id
        if 200 <= status < 300:
            db.execute(update(IdempotencyKey).where(this).values(status=status, body=body.decode()))
        elif status < 500:
            db.execute(delete(IdempotencyKey).where(this))
        else:                  # un fallo después de guardar: la clave se queda, para no guardarlo otra vez
            db.execute(delete(IdempotencyKey).where(this, IdempotencyKey.committed.is_(False)))
            db.execute(update(IdempotencyKey).where(this).values(status=409, body=json.dumps({"detail": tr("errores.ya-se-guardo")})))
        db.commit()


class IdempotencyMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        rule = CREATES.get(scope.get("method")) if scope["type"] == "http" else None
        key = Request(scope).headers.get("idempotency-key") if rule and rule.fullmatch(scope["path"]) else None
        if not key:
            return await self.app(scope, receive, send)
        if not VALID.fullmatch(key):
            return await JSONResponse({"detail": tr("errores.idempotency-key-no-valida")}, 422)(scope, receive, send)
        user_id = await run_in_threadpool(_user_id, scope)
        if user_id is None:
            return await self.app(scope, receive, send)

        limit = time.monotonic() + WAIT
        while True:
            what, value = await run_in_threadpool(_claim, user_id, key, f"{scope['method']} {scope['path']}")
            if what != "wait":
                break
            if time.monotonic() > limit:
                value = JSONResponse({"detail": tr("errores.todavia-se-esta-guardando-espera-un-momento-y")},
                                     503, {"Retry-After": "5"})
                break
            await anyio.sleep(0.25)
        if what != "run":
            return await value(scope, receive, send)

        scope.setdefault("state", {})["idempotency"] = value      # get_db lo pasa a la sesión: ver _mark
        start, body, done = None, bytearray(), False

        async def hold(message):
            """La respuesta (un JSON corto) se guarda antes de enviarla: si se pierde por el camino, el reintento la tiene."""
            nonlocal start, done
            if message["type"] == "http.response.start":
                start = message
                return
            if done or message["type"] != "http.response.body":
                return await send(message)
            body.extend(message.get("body", b""))
            if message.get("more_body"):
                return
            done = True
            await run_in_threadpool(_finish, value, start["status"], bytes(body))
            await send(start)
            await send({"type": "http.response.body", "body": bytes(body)})

        try:
            await self.app(scope, receive, hold)
        except Exception:
            if not done:
                await run_in_threadpool(_finish, value, 500, b"")
            raise
