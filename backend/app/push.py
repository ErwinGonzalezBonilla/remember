"""Avisos en el móvil (Web Push).
Las claves VAPID se crean solas la primera vez y se guardan en la base de datos: no hay nada que configurar.
Un fallo al enviar nunca rompe la petición; las suscripciones caducadas (404/410) se borran."""
import base64
import json
import logging

from concurrent.futures import ThreadPoolExecutor, wait

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .i18n import lang_of, say
from .models import AppSetting, PushSubscription, User

log = logging.getLogger("rehomi.push")
CLAIMS = {"sub": "mailto:hola@rehomi.app"}
_cache: dict[str, object] = {}


def webpush(*args, **kwargs):
    from pywebpush import webpush as _webpush   # import diferido: no retrasa el arranque
    return _webpush(*args, **kwargs)


def _vapid(db: Session):
    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid02
    if "vapid" in _cache:
        return _cache["vapid"], _cache["public"]
    row = db.get(AppSetting, "vapid_private_pem")
    if not row:
        v = Vapid02()
        v.generate_keys()
        db.add(AppSetting(key="vapid_private_pem", value=v.private_pem().decode()))
        try:
            db.commit()
        except IntegrityError:  # otra instancia la creó a la vez: usar la suya
            db.rollback()
        row = db.get(AppSetting, "vapid_private_pem")
    v = Vapid02.from_pem(row.value.encode())
    raw = v.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    public = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    _cache.update(vapid=v, public=public)
    return v, public


def public_key(db: Session) -> str:
    return _vapid(db)[1]


PUSH_BUDGET = 2.0   # tope en total para un envío: todos los móviles a la vez, nunca uno detrás de otro
_pool = ThreadPoolExecutor(max_workers=16, thread_name_prefix="rehomi-push")


def _prepare(db: Session, user_ids, title, body, url: str, tag: str | None):
    """Lo que necesita la base de datos (rápido, dentro de la petición): los móviles y la clave VAPID."""
    ids = {u for u in user_ids if u}
    if not ids:
        return None
    subs = db.execute(select(PushSubscription.id, PushSubscription.endpoint, PushSubscription.p256dh, PushSubscription.auth,
                             User.language).join(User, User.id == PushSubscription.user_id)
                      .where(PushSubscription.user_id.in_(ids))).all()
    if not subs:
        return None
    vapid, _ = _vapid(db)
    # Cada móvil lo recibe en el idioma de su cuenta
    payloads = {lang: json.dumps({"title": say(title, lang), "body": say(body, lang), "url": url, "tag": tag})
                for lang in {lang_of(s) for s in subs}}
    return [(*s[:4], payloads[lang_of(s)]) for s in subs], vapid


def _send_one(sub, vapid) -> str:
    """'ok', 'dead' (el móvil ya no existe) o 'fail'."""
    _id, endpoint, p256dh, auth, payload = sub
    try:
        webpush({"endpoint": endpoint, "keys": {"p256dh": p256dh, "auth": auth}}, data=payload,
                vapid_private_key=vapid, vapid_claims=dict(CLAIMS), ttl=86400, timeout=5)
        return "ok"
    except Exception as exc:  # noqa: BLE001 - un aviso fallido no debe romper la app
        status = getattr(getattr(exc, "response", None), "status_code", None)
        if status in (404, 410):
            return "dead"
        log.warning("Aviso no entregado (%s): %s", status, type(exc).__name__)   # exc llevaría la dirección del móvil
        return "fail"


def _deliver(prepared, budget: float = PUSH_BUDGET) -> int:
    """Envía a todos los móviles en paralelo y espera como mucho `budget` segundos en total.
    No usa la sesión de la petición: los móviles caducados se borran con una sesión propia."""
    subs, vapid = prepared
    futures = {_pool.submit(_send_one, s, vapid): s for s in subs}
    done, _ = wait(futures, timeout=budget)
    results = {futures[f][0]: f.result() for f in done}
    dead = [sid for sid, r in results.items() if r == "dead"]
    if dead:
        from .database import SessionLocal
        with SessionLocal() as db:
            db.execute(delete(PushSubscription).where(PushSubscription.id.in_(dead)))
            db.commit()
    return sum(r == "ok" for r in results.values())


def send_push(db: Session, user_ids, title, body, url: str = "/", tag: str | None = None,
              later=None) -> int:
    """Envía el aviso a todos los móviles de esos usuarios, en paralelo.
    `title` y `body`: un texto o un msg() de i18n, que se escribe en el idioma de cada persona.
    Con `later` (app/later.py) se envía después de responder y devuelve cuántos móviles hay;
    sin él (el cron) espera, como mucho PUSH_BUDGET s, y devuelve cuántos se entregaron."""
    prepared = _prepare(db, user_ids, title, body, url, tag)
    if not prepared:
        return 0
    if later is not None:
        later.add(_deliver, prepared)
        return len(prepared[0])
    return _deliver(prepared)
