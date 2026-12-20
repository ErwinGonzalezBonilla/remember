"""Ajustes de la cuenta: datos personales, cambio de correo, preferencias, espacio usado,
verificación en dos pasos y dispositivos con la sesión iniciada."""
from datetime import datetime, timedelta, timezone
from html import escape

import pyotp
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from .. import twofactor
from ..config import settings
from ..database import get_db
from ..deps import get_current_user
from ..later import Later, get_later
from ..mailer import first_name, send_email
from ..models import EmailChange, User, UserSession
from ..schemas import (EmailChangeIn, EmailConfirmIn, PasswordConfirmIn, PersonalIn, PreferencesIn, SessionOut,
                       TwoFactorCodeIn, UserOut)
from ..security import (encrypt, decrypt, hash_email_code, hash_recovery_code, new_email_code, new_recovery_codes,
                        verify_password)
from ..sessions import aware, revoke_sessions
from ..usage import measure_missing, usage

router = APIRouter(prefix="/api/me", tags=["ajustes"])

EMAIL_CODE_MINUTES = 15
EMAIL_CODE_ATTEMPTS = 5
EMAIL_CODES_PER_HOUR = 5


def _check_password(user: User, password: str):
    if not verify_password(password, user.password_hash):
        raise HTTPException(400, "La contraseña no es correcta.")


# ---------- Datos personales ----------
@router.patch("/personal", response_model=UserOut)
def update_personal(data: PersonalIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Nombre, apellido, @usuario (único) y cumpleaños (opcional, nunca por debajo de MIN_ACCOUNT_AGE).
    El correo se cambia aparte, con código (POST /api/me/email)."""
    if data.username != user.username and db.scalar(
            select(User.id).where(User.username == data.username, User.id != user.id)):
        raise HTTPException(409, f"El @{data.username} ya está en uso. Prueba con otro.")
    user.full_name = data.full_name.strip()
    user.last_name = (data.last_name or "").strip() or None
    user.username = data.username
    user.birth_date = data.birth_date
    db.commit()
    return user


@router.get("/username-available")
def username_available(u: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Para avisar mientras se escribe el @usuario (el servidor lo vuelve a comprobar al guardar)."""
    from ..schemas import _check_username
    try:
        name = _check_username(u)
    except ValueError as e:
        return {"available": False, "reason": str(e)}
    taken = db.scalar(select(User.id).where(User.username == name, User.id != user.id))
    return {"available": not taken, "reason": f"El @{name} ya está en uso." if taken else None}


# ---------- Cambiar el correo (con código al correo nuevo) ----------
@router.post("/email")
def request_email_change(data: EmailChangeIn, later: Later = Depends(get_later),
                         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _check_password(user, data.password)
    new = data.new_email.lower()
    if new == user.email:
        raise HTTPException(400, "Ese ya es tu correo.")
    if db.scalar(select(User.id).where(User.email == new)):
        raise HTTPException(409, "Ya existe una cuenta con este correo.")
    hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
    recent = db.scalar(select(func.count(EmailChange.id))
                       .where(EmailChange.user_id == user.id, EmailChange.created_at >= hour_ago))
    if recent >= EMAIL_CODES_PER_HOUR:
        raise HTTPException(429, "Has pedido muchos códigos. Espera un rato y vuelve a intentarlo.")
    # Solo vale el último código
    db.execute(update(EmailChange).where(EmailChange.user_id == user.id, EmailChange.done.is_(False)).values(done=True))
    change = EmailChange(user_id=user.id, new_email=new, code_hash="",
                         expires_at=datetime.now(timezone.utc) + timedelta(minutes=EMAIL_CODE_MINUTES))
    db.add(change)
    db.flush()
    code = new_email_code()
    change.code_hash = hash_email_code(change.id, code)
    db.commit()
    later.add(send_email, new, f"{code} es tu código de Rehomi", "Confirma tu nuevo correo",
              [f"Hola, {first_name(user.full_name)}. Para usar este correo en tu cuenta de Rehomi, escribe este código en la app:",
               f'<span style="font-size:30px;font-weight:800;letter-spacing:6px">{code}</span>',
               f"Caduca en <b>{EMAIL_CODE_MINUTES} minutos</b>."],
              footer="Si no has pedido este cambio, ignora este correo: no cambiará nada.")
    return {"message": f"Te hemos enviado un código a {new}.", "expires_minutes": EMAIL_CODE_MINUTES}


@router.post("/email/confirm", response_model=UserOut)
def confirm_email_change(data: EmailConfirmIn, later: Later = Depends(get_later),
                         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    change = db.scalar(select(EmailChange).where(EmailChange.user_id == user.id, EmailChange.done.is_(False))
                       .order_by(EmailChange.id.desc()))
    if not change:
        raise HTTPException(400, "No hay ningún cambio de correo pendiente. Pide un código nuevo.")
    if aware(change.expires_at) < datetime.now(timezone.utc):
        raise HTTPException(400, "El código ha caducado. Pide uno nuevo.")
    if change.attempts >= EMAIL_CODE_ATTEMPTS:
        raise HTTPException(400, "Has agotado los intentos. Pide un código nuevo.")
    if hash_email_code(change.id, data.code) != change.code_hash:
        change.attempts += 1
        db.commit()
        left = EMAIL_CODE_ATTEMPTS - change.attempts
        raise HTTPException(400, f"El código no es correcto. Te quedan {left} intentos." if left
                            else "El código no es correcto. Has agotado los intentos: pide un código nuevo.")
    if db.scalar(select(User.id).where(User.email == change.new_email, User.id != user.id)):
        raise HTTPException(409, "Ya existe una cuenta con este correo.")
    old = user.email
    user.email = change.new_email
    change.done = True
    db.commit()
    later.add(send_email, old, "Has cambiado el correo de tu cuenta", "El correo de tu cuenta ha cambiado",
              [f"Hola, {first_name(user.full_name)}. El correo de tu cuenta de Rehomi es ahora <b>{escape(user.email)}</b>.",
               "Desde ahora, los avisos y la recuperación de la contraseña irán a ese correo."],
              footer="Si no has sido tú, escríbenos cuanto antes respondiendo a este correo.")
    return user


# ---------- Preferencias ----------
@router.patch("/preferences", response_model=UserOut)
def update_preferences(data: PreferencesIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if data.daily_questions is not None:
        user.daily_questions = data.daily_questions
    if data.date_format is not None:
        user.date_format = data.date_format
    db.commit()
    return user


# ---------- Plan y almacenamiento ----------
@router.get("/storage")
def storage_usage(later: Later = Depends(get_later), user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    """Espacio que ocupan tus archivos. Los antiguos sin tamaño se miden una vez en segundo plano;
    mientras tanto, `approximate` es true. FREE_STORAGE_GB todavía no bloquea subidas."""
    out = usage(db, user)
    pending = out.pop("_pending")
    if pending:
        later.add_nowait(measure_missing, user.id, pending)
    out["plan"] = "free"
    return out


# ---------- Verificación en dos pasos ----------
@router.get("/security")
def security_overview(user: User = Depends(get_current_user)):
    return {"two_factor_enabled": user.totp_enabled_at is not None,
            "two_factor_since": user.totp_enabled_at,
            "recovery_codes_left": len(user.totp_recovery or []) if user.totp_enabled_at else 0}


@router.post("/2fa/setup")
def two_factor_setup(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Paso 1: un secreto nuevo para el QR. Solo se devuelve aquí, ANTES de activarla."""
    if user.totp_enabled_at:
        raise HTTPException(400, "La verificación en dos pasos ya está activada.")
    secret = pyotp.random_base32()
    user.totp_pending = encrypt(secret)
    db.commit()
    return {"secret": secret, "otpauth_uri": twofactor.provisioning_uri(secret, user)}


@router.post("/2fa/enable")
def two_factor_enable(data: TwoFactorCodeIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Paso 2: con el primer código de la app queda activada. Devuelve los 8 códigos de recuperación (una sola vez)."""
    if user.totp_enabled_at:
        raise HTTPException(400, "La verificación en dos pasos ya está activada.")
    secret = decrypt(user.totp_pending) if user.totp_pending else None
    if not secret:
        raise HTTPException(400, "Vuelve a empezar: escanea el código QR otra vez.")
    user.totp_last_timecode = None
    if not twofactor.verify_setup(db, user, secret, data.code):
        raise HTTPException(400, "El código no es correcto. Comprueba que la hora del móvil esté bien y vuelve a intentarlo.")
    codes = new_recovery_codes()
    user.totp_secret = user.totp_pending
    user.totp_pending = None
    user.totp_enabled_at = datetime.now(timezone.utc)
    user.totp_recovery = [hash_recovery_code(c) for c in codes]
    db.commit()
    return {"recovery_codes": codes, "user": UserOut.model_validate(user).model_dump(mode="json")}


@router.post("/2fa/disable", response_model=UserOut)
def two_factor_disable(data: PasswordConfirmIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _check_password(user, data.password)
    user.totp_secret = user.totp_pending = None
    user.totp_enabled_at = None
    user.totp_recovery = None
    user.totp_last_timecode = None
    user.two_factor_fails = 0
    db.commit()
    return user


@router.post("/2fa/recovery-codes")
def two_factor_new_codes(data: PasswordConfirmIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """8 códigos nuevos; los anteriores dejan de valer."""
    _check_password(user, data.password)
    if not user.totp_enabled_at:
        raise HTTPException(400, "Primero activa la verificación en dos pasos.")
    codes = new_recovery_codes()
    user.totp_recovery = [hash_recovery_code(c) for c in codes]
    db.commit()
    return {"recovery_codes": codes}


# ---------- Dispositivos y sesiones ----------
@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current = request.state.session_id
    rows = db.scalars(select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
                      .order_by(UserSession.last_used_at.desc()))
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=settings.access_token_minutes)
    out = [SessionOut(id=s.id, device=s.device, city=s.city, created_at=aware(s.created_at),
                      last_used_at=aware(s.last_used_at), current=s.id == current)
           for s in rows if s.id == current or aware(s.created_at) > cutoff]   # las caducadas ya no se muestran
    out.sort(key=lambda s: not s.current)
    return out


@router.delete("/sessions/{session_id}", status_code=204)
def close_session(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.get(UserSession, session_id)
    if not s or s.user_id != user.id:
        raise HTTPException(404, "Sesión no encontrada.")
    if not s.revoked_at:
        s.revoked_at = datetime.now(timezone.utc)
        db.commit()


@router.post("/sessions/close-others")
def close_other_sessions(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current = request.state.session_id
    if current is None:
        raise HTTPException(400, "Actualiza la app y vuelve a intentarlo.")
    revoke_sessions(db, user, keep=current)
    db.commit()
    return {"message": "Hemos cerrado la sesión en tus otros dispositivos."}
