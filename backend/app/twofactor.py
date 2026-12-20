"""Verificación en dos pasos (TOTP, compatible con Google Authenticator, Authy, 1Password…).

- El secreto se guarda cifrado (security.encrypt) y no vuelve a salir del servidor una vez activada.
- Un código ya usado no vale otra vez (totp_last_timecode), y se acepta el intervalo anterior y el siguiente
  (±30 s) por si el reloj del móvil va algo desfasado.
- 8 códigos de recuperación de un solo uso: se guardan solo sus hashes.
- Tras MAX_FAILS códigos incorrectos seguidos, hay que esperar LOCK_MINUTES.
"""
import re
from datetime import datetime, timedelta, timezone

import pyotp
from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.orm import Session

from .models import User
from .security import decrypt, hash_recovery_code
from .sessions import aware

ISSUER = "Rehomi"
MAX_FAILS = 5
LOCK_MINUTES = 15


def provisioning_uri(secret: str, user: User) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name=ISSUER)


def check_not_locked(user: User):
    if (user.two_factor_fails or 0) >= MAX_FAILS and user.two_factor_failed_at:
        if datetime.now(timezone.utc) - aware(user.two_factor_failed_at) < timedelta(minutes=LOCK_MINUTES):
            raise HTTPException(429, f"Demasiados códigos incorrectos. Espera {LOCK_MINUTES} minutos y vuelve a intentarlo.")
        user.two_factor_fails = 0


def _failed(db: Session, user: User):
    user.two_factor_fails = (user.two_factor_fails or 0) + 1
    user.two_factor_failed_at = datetime.now(timezone.utc)
    db.commit()


def totp_ok(db: Session, user: User, secret: str, code: str) -> bool:
    """Comprueba un código de 6 cifras y lo marca como usado (atómico: dos peticiones no pueden usar el mismo)."""
    code = re.sub(r"\s", "", code)
    if not re.fullmatch(r"\d{6}", code):
        return False
    try:
        timecode = pyotp.TOTP(secret).verify_and_get_timecode(code, valid_window=1)
    except pyotp.OTPVerificationError:
        return False
    done = db.execute(
        update(User).where(User.id == user.id,
                           (User.totp_last_timecode.is_(None)) | (User.totp_last_timecode < timecode))
        .values(totp_last_timecode=timecode)
    )
    if done.rowcount != 1:
        return False
    user.totp_last_timecode = timecode
    return True


def verify(db: Session, user: User, code: str) -> bool:
    """Código de la app o de recuperación (que se gasta). Cuenta los fallos. Hace commit."""
    check_not_locked(user)
    secret = decrypt(user.totp_secret) if user.totp_secret else None
    ok = False
    if secret and totp_ok(db, user, secret, code):
        ok = True
    elif not re.fullmatch(r"\s*\d{6}\s*", code):
        hashed = hash_recovery_code(code)
        remaining = list(user.totp_recovery or [])
        if hashed in remaining:
            remaining.remove(hashed)
            user.totp_recovery = remaining
            ok = True
    if not ok:
        _failed(db, user)
        return False
    user.two_factor_fails = 0
    db.commit()
    return True


def verify_setup(db: Session, user: User, secret: str, code: str) -> bool:
    """Al activarla: solo vale un código de la app recién configurada."""
    check_not_locked(user)
    if totp_ok(db, user, secret, code):
        user.two_factor_fails = 0
        return True
    _failed(db, user)
    return False
