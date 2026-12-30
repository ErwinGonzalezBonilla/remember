"""Ajustes de la cuenta: datos personales, cambio de correo, preferencias, espacio usado,
verificación en dos pasos y dispositivos con la sesión iniciada."""
from datetime import datetime, timedelta, timezone
from html import escape

import pyotp
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .. import twofactor
from ..config import settings
from ..database import get_db
from ..deps import get_current_user
from ..i18n import lang_of, tr
from ..later import Later, get_later
from ..mailer import first_name, send_email
from ..models import EmailChange, RecoveryCode, User, UserSession
from ..plan import plan_of
from ..ratelimit import check_password
from ..schemas import (EmailChangeIn, EmailConfirmIn, PasswordConfirmIn, PersonalIn, PreferencesIn, SessionOut,
                       TwoFactorCodeIn, UserOut)
from ..security import (encrypt, decrypt, hash_email_code, hash_recovery_code, new_email_code, new_recovery_codes)
from ..sessions import aware, device_text, revoke_sessions
from ..usage import measure_missing, usage

router = APIRouter(prefix="/api/me", tags=["ajustes"])

EMAIL_CODE_MINUTES = 15
EMAIL_CODE_ATTEMPTS = 5
EMAIL_CODES_PER_HOUR = 5


# ---------- Datos personales ----------
@router.patch("/personal", response_model=UserOut)
def update_personal(data: PersonalIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Nombre, apellido, @usuario (único) y cumpleaños (opcional, nunca por debajo de MIN_ACCOUNT_AGE).
    El correo se cambia aparte, con código (POST /api/me/email)."""
    if data.username != user.username and db.scalar(
            select(User.id).where(User.username == data.username, User.id != user.id)):
        raise HTTPException(409, tr("errores.usuario-en-uso", username=data.username))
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
    return {"available": not taken, "reason": tr("errores.usuario-ocupado", username=name) if taken else None}


# ---------- Cambiar el correo (con código al correo nuevo) ----------
@router.post("/email")
def request_email_change(data: EmailChangeIn, later: Later = Depends(get_later),
                         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_password(user, data.password, db)
    new = data.new_email.lower()
    if new == user.email:
        raise HTTPException(400, tr("errores.ese-ya-es-tu-correo"))
    if db.scalar(select(User.id).where(User.email == new)):
        raise HTTPException(409, tr("errores.ya-existe-una-cuenta-con-este-correo"))
    hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
    recent = db.scalar(select(func.count(EmailChange.id))
                       .where(EmailChange.user_id == user.id, EmailChange.created_at >= hour_ago))
    if recent >= EMAIL_CODES_PER_HOUR:
        raise HTTPException(429, tr("errores.has-pedido-muchos-codigos-espera-un-rato-y"))
    # Solo vale el último código
    db.execute(update(EmailChange).where(EmailChange.user_id == user.id, EmailChange.done.is_(False)).values(done=True))
    change = EmailChange(user_id=user.id, new_email=new, code_hash="",
                         expires_at=datetime.now(timezone.utc) + timedelta(minutes=EMAIL_CODE_MINUTES))
    db.add(change)
    db.flush()
    code = new_email_code()
    change.code_hash = hash_email_code(change.id, code)
    db.commit()
    lang = lang_of(user)
    later.add(send_email, new, tr("correo.codigo-asunto", lang, code=code), tr("correo.cambio-titulo", lang),
              [tr("correo.cambio-texto", lang, name=first_name(user.full_name)),
               f'<span style="font-size:30px;font-weight:800;letter-spacing:6px">{code}</span>',
               tr("correo.caduca", lang, minutes=EMAIL_CODE_MINUTES)],
              footer=tr("correo.cambio-pie", lang), lang=lang)
    return {"message": tr("errores.codigo-enviado", email=new), "expires_minutes": EMAIL_CODE_MINUTES}


@router.post("/email/confirm", response_model=UserOut)
def confirm_email_change(data: EmailConfirmIn, later: Later = Depends(get_later),
                         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    change = db.scalar(select(EmailChange).where(EmailChange.user_id == user.id, EmailChange.done.is_(False))
                       .order_by(EmailChange.id.desc()))
    if not change:
        raise HTTPException(400, tr("errores.no-hay-ningun-cambio-de-correo-pendiente-pide-un"))
    if aware(change.expires_at) < datetime.now(timezone.utc):
        raise HTTPException(400, tr("errores.el-codigo-ha-caducado-pide-uno-nuevo"))
    if change.attempts >= EMAIL_CODE_ATTEMPTS:
        raise HTTPException(400, tr("errores.has-agotado-los-intentos-pide-un-codigo-nuevo"))
    if hash_email_code(change.id, data.code) != change.code_hash:
        change.attempts += 1
        db.commit()
        left = EMAIL_CODE_ATTEMPTS - change.attempts
        raise HTTPException(400, tr("errores.codigo-incorrecto", n=left) if left
                            else tr("errores.el-codigo-no-es-correcto-has-agotado-los"))
    if db.scalar(select(User.id).where(User.email == change.new_email, User.id != user.id)):
        raise HTTPException(409, tr("errores.ya-existe-una-cuenta-con-este-correo"))
    old = user.email
    user.email = change.new_email
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))   # los enviados al correo antiguo
    change.done = True
    db.commit()
    lang = lang_of(user)
    later.add(send_email, old, tr("correo.cambiado-asunto", lang), tr("correo.cambiado-titulo", lang),
              [tr("correo.cambiado-texto", lang, name=first_name(user.full_name), email=escape(user.email)),
               tr("correo.cambiado-desde-ahora", lang)],
              footer=tr("correo.cambiado-pie", lang), lang=lang)
    return user


# ---------- Preferencias ----------
@router.patch("/preferences", response_model=UserOut)
def update_preferences(data: PreferencesIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if data.daily_questions is not None:
        user.daily_questions = data.daily_questions
    if data.date_format is not None:
        user.date_format = data.date_format
    if data.language is not None:
        user.language = data.language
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
    out["plan"] = plan_of(user)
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
        raise HTTPException(400, tr("errores.la-verificacion-en-dos-pasos-ya-esta-activada"))
    secret = pyotp.random_base32()
    user.totp_pending = encrypt(secret)
    db.commit()
    return {"secret": secret, "otpauth_uri": twofactor.provisioning_uri(secret, user)}


@router.post("/2fa/enable")
def two_factor_enable(data: TwoFactorCodeIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Paso 2: con el primer código de la app queda activada. Devuelve los 8 códigos de recuperación (una sola vez)."""
    if user.totp_enabled_at:
        raise HTTPException(400, tr("errores.la-verificacion-en-dos-pasos-ya-esta-activada"))
    secret = decrypt(user.totp_pending) if user.totp_pending else None
    if not secret:
        raise HTTPException(400, tr("errores.vuelve-a-empezar-escanea-el-codigo-qr-otra-vez"))
    user.totp_last_timecode = None
    if not twofactor.verify_setup(db, user, secret, data.code):
        raise HTTPException(400, tr("errores.el-codigo-no-es-correcto-comprueba-que-la-hora"))
    codes = new_recovery_codes()
    user.totp_secret = user.totp_pending
    user.totp_pending = None
    user.totp_enabled_at = datetime.now(timezone.utc)
    user.totp_recovery = [hash_recovery_code(c) for c in codes]
    db.commit()
    return {"recovery_codes": codes, "user": UserOut.model_validate(user).model_dump(mode="json")}


@router.post("/2fa/disable", response_model=UserOut)
def two_factor_disable(data: PasswordConfirmIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_password(user, data.password, db)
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
    check_password(user, data.password, db)
    if not user.totp_enabled_at:
        raise HTTPException(400, tr("errores.primero-activa-la-verificacion-en-dos-pasos"))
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
    out = [SessionOut(id=s.id, device=device_text(s.device), city=s.city, created_at=aware(s.created_at),
                      last_used_at=aware(s.last_used_at), current=s.id == current)
           for s in rows if s.id == current or aware(s.created_at) > cutoff]   # las caducadas ya no se muestran
    out.sort(key=lambda s: not s.current)
    return out


@router.delete("/sessions/{session_id}", status_code=204)
def close_session(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.get(UserSession, session_id)
    if not s or s.user_id != user.id:
        raise HTTPException(404, tr("errores.sesion-no-encontrada"))
    if not s.revoked_at:
        s.revoked_at = datetime.now(timezone.utc)
        db.commit()


@router.post("/sessions/close-others")
def close_other_sessions(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current = request.state.session_id
    if current is None:
        raise HTTPException(400, tr("errores.actualiza-la-app-y-vuelve-a-intentarlo"))
    revoke_sessions(db, user, keep=current)
    db.commit()
    return {"message": tr("errores.hemos-cerrado-la-sesion-en-tus-otros")}
