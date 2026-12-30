"""Sesiones: un dispositivo o navegador con la sesión iniciada (Ajustes → Seguridad → Dispositivos y sesiones).

- Cada inicio de sesión crea una fila en user_sessions y el token lleva su id ("sid").
- En cada petición, deps.get_current_user carga el usuario y su sesión en UNA sola consulta (la misma que ya
  hacía para cargar el usuario), así que comprobar que la sesión sigue activa no añade consultas.
- La hora de último uso se apunta como mucho una vez cada TOUCH_EVERY: casi ninguna petición escribe.
"""
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote

from fastapi import Request
from sqlalchemy import update
from sqlalchemy.orm import Session

from .i18n import tr
from .models import User, UserSession
from .security import create_access_token

TOUCH_EVERY = timedelta(minutes=5)


def aware(dt: datetime | None) -> datetime | None:
    """SQLite devuelve las fechas sin zona horaria: se tratan como UTC."""
    return dt.replace(tzinfo=timezone.utc) if dt and dt.tzinfo is None else dt


def device_label(user_agent: str | None) -> str:
    """"Safari en iPhone", "Chrome en Android"… a partir del User-Agent (aproximado, sin librerías)."""
    ua = (user_agent or "").lower()
    if not ua:
        return "Dispositivo desconocido"
    if "iphone" in ua:
        system = "iPhone"
    elif "ipad" in ua:
        system = "iPad"
    elif "android" in ua:
        system = "Android"
    elif "windows" in ua:
        system = "Windows"
    elif "mac os" in ua or "macintosh" in ua:
        system = "Mac"
    elif "linux" in ua:
        system = "Linux"
    else:
        system = ""
    if "edg" in ua:
        browser = "Edge"
    elif "opr/" in ua or "opera" in ua:
        browser = "Opera"
    elif "samsungbrowser" in ua:
        browser = "Samsung Internet"
    elif "firefox" in ua or "fxios" in ua:
        browser = "Firefox"
    elif "chrome" in ua or "crios" in ua:
        browser = "Chrome"
    elif "safari" in ua:
        browser = "Safari"
    elif "python" in ua or "httpx" in ua or "testclient" in ua:
        browser = "App"
    else:
        browser = "Navegador"
    return f"{browser} en {system}" if system else browser


def device_text(device: str | None) -> str | None:
    """Se guarda en español ("Safari en iPhone") y se enseña en el idioma de quien lo mira."""
    if not device:
        return device
    if device == "Dispositivo desconocido":
        return tr("errores.dispositivo-desconocido")
    browser, _, system = device.partition(" en ")
    browser = tr("errores.navegador") if browser == "Navegador" else browser
    return tr("errores.navegador-en", browser=browser, system=system) if system else browser


def approximate_city(request: Request | None) -> str | None:
    """Ciudad aproximada por la IP: solo en Vercel, que la añade en una cabecera. En otro sitio, nada."""
    if request is None:
        return None
    city = request.headers.get("x-vercel-ip-city")
    return unquote(city)[:80] if city else None


def start_session(db: Session, user: User, request: Request | None) -> str:
    """Crea la sesión de este dispositivo y devuelve su token. Hace commit."""
    ua = request.headers.get("user-agent") if request is not None else None
    s = UserSession(user_id=user.id, device=device_label(ua), city=approximate_city(request))
    db.add(s)
    db.commit()
    return create_access_token(user.id, s.id)


def touch(db: Session, session_id: int, last_used_at: datetime):
    now = datetime.now(timezone.utc)
    if now - aware(last_used_at) >= TOUCH_EVERY:
        db.execute(update(UserSession).where(UserSession.id == session_id).values(last_used_at=now))
        db.commit()


def revoke_sessions(db: Session, user: User, keep: int | None = None):
    """Cierra todas las sesiones del usuario menos `keep` (y los tokens antiguos sin sesión). No hace commit."""
    now = datetime.now(timezone.utc)
    q = update(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
    if keep is not None:
        q = q.where(UserSession.id != keep)
    db.execute(q.values(revoked_at=now))
    user.sessions_since = now
