"""Límites de intentos (inicio de sesión, códigos, contraseñas), en la base de datos: valen aunque haya varias copias
del servidor. Se guarda solo una huella del correo o de la IP, nunca el dato.

El intento se apunta ANTES de comprobar nada y se borra si sale bien, así que lanzar muchas peticiones a la vez no se
salta el límite. Un intento rechazado por el límite no alarga la espera.
"""
import hashlib
import hmac
import ipaddress
import math
import os
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

from fastapi import HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .config import settings
from .i18n import tr
from .models import AuthAttempt, User
from .security import verify_password


class Rule(NamedTuple):
    max: int       # intentos permitidos…
    minutes: int   # …en estos minutos


LOGIN_EMAIL = Rule(5, 15)        # fallos por correo
LOGIN_IP = Rule(30, 15)          # fallos por IP (más alto: en el móvil mucha gente comparte IP)
CODES_EMAIL = Rule(5, 60)        # códigos de recuperación pedidos por correo
CODES_IP = Rule(20, 60)          # códigos de recuperación pedidos por IP
CODE_TRIES_IP = Rule(30, 15)     # códigos incorrectos por IP (por código hay, además, 5 intentos)
PASSWORD_USER = Rule(10, 15)     # contraseña incorrecta dentro de Ajustes
INVITE_IP = Rule(30, 60)         # invitaciones que no existen, por IP
REGISTER_IP = Rule(10, 60)       # registros con un correo que ya existe, por IP
LOOKUP_USER = Rule(30, 60)       # búsquedas de personas sin resultado, por cuenta

KEEP = timedelta(days=1)


def _hash(kind: str, key: str) -> str:
    return hmac.new(settings.secret_key.encode(), f"limit:{kind}:{key}".encode(), hashlib.sha256).hexdigest()


def client_ip(request: Request) -> str:
    """La IP de quien llama. Las cabeceras solo valen detrás de Vercel o Railway, que ponen la suya: en otro sitio
    cualquiera podría inventarse una por petición. En IPv6 cuenta la red (/64), que es lo que tiene cada conexión."""
    ip = request.client.host if request.client else "?"
    if settings.on_vercel or os.getenv("RAILWAY_ENVIRONMENT"):
        ip = (request.headers.get("x-real-ip") or request.headers.get("x-forwarded-for", "").split(",")[0]).strip() or ip
    try:
        addr = ipaddress.ip_address(ip)
        return str(ipaddress.ip_network(f"{ip}/64", strict=False)) if addr.version == 6 else ip
    except ValueError:
        return ip


def attempt(db: Session, kind: str, key: str, rule: Rule, message: str | None = None) -> int:
    """Apunta un intento y devuelve su id. 429 si ya se había llegado al máximo."""
    now = datetime.now(timezone.utc)
    db.execute(delete(AuthAttempt).where(AuthAttempt.created_at < now - KEEP))
    row = AuthAttempt(key_hash=_hash(kind, key), created_at=now)
    db.add(row)
    db.commit()
    earlier = db.scalars(select(AuthAttempt.created_at).where(
        AuthAttempt.key_hash == row.key_hash, AuthAttempt.id < row.id,
        AuthAttempt.created_at >= now - timedelta(minutes=rule.minutes)).order_by(AuthAttempt.id.desc()).limit(rule.max)).all()
    if len(earlier) < rule.max:
        return row.id
    forget(db, row.id)
    oldest = min(d.replace(tzinfo=d.tzinfo or timezone.utc) for d in earlier)
    seconds = max(1, int((oldest + timedelta(minutes=rule.minutes) - now).total_seconds()))
    minutes = math.ceil(seconds / 60)
    raise HTTPException(429, tr("errores.espera", message=message or tr("errores.demasiados-intentos"), n=minutes),
                        headers={"Retry-After": str(seconds)})


def attempts(db: Session, *limits: tuple[str, str, Rule], message: str | None = None) -> list[int]:
    """Varios límites a la vez (correo e IP). Si uno se ha pasado, el intento no cuenta en los demás."""
    ids: list[int] = []
    for kind, key, rule in limits:
        try:
            ids.append(attempt(db, kind, key, rule, message))
        except HTTPException:
            forget(db, *ids)
            raise
    return ids


def forget(db: Session, *ids: int):
    """El intento salió bien (o no llegó a comprobarse): no cuenta."""
    db.execute(delete(AuthAttempt).where(AuthAttempt.id.in_(ids)))
    db.commit()


def clear(db: Session, kind: str, key: str):
    db.execute(delete(AuthAttempt).where(AuthAttempt.key_hash == _hash(kind, key)))
    db.commit()


def check_password(user: User, password: str, db: Session, message: str | None = None):
    """Confirmar la contraseña con la sesión abierta (Ajustes), con límite: una sesión robada no sirve para adivinarla."""
    attempt(db, "password", str(user.id), PASSWORD_USER)
    if not verify_password(password, user.password_hash):
        raise HTTPException(400, message or tr("errores.la-contrasena-no-es-correcta"))
    clear(db, "password", str(user.id))
