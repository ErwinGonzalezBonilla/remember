import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..later import Later, get_later
from ..config import settings
from ..mailer import first_name, send_email
from .. import twofactor
from ..database import get_db
from ..deps import get_current_user
from ..models import PasswordReset, User
from ..schemas import (ForgotIn, LoginIn, RegisterIn, ResetIn, TokenOut, TwoFactorLoginIn, TwoFactorRequired,
                       UserOut)
from ..security import create_two_factor_token, decode_two_factor_token, hash_password, hash_token, new_reset_token, verify_password
from ..sessions import revoke_sessions, start_session

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _token_response(user: User, db: Session, request: Request) -> TokenOut:
    """Crea la sesión de este dispositivo (Ajustes → Dispositivos y sesiones) y devuelve su token."""
    return TokenOut(access_token=start_session(db, user, request), user=UserOut.model_validate(user))


def _login_response(user: User, db: Session, request: Request) -> TokenOut | TwoFactorRequired:
    """Con la verificación en dos pasos activa, todavía no hay sesión: primero el código (POST /login/2fa)."""
    if user.totp_enabled_at:
        return TwoFactorRequired(challenge=create_two_factor_token(user.id))
    return _token_response(user, db, request)


def username_from_email(email: str, db: Session) -> str:
    """@usuario a partir del correo (ana.garcia@… → ana.garcia), libre y editable luego en el perfil."""
    base = re.sub(r"[^a-z0-9_.]", "", email.split("@")[0].lower()).strip(".")[:24]
    if len(base) < 3:
        base = (base + "rehomi")[:24]
    name = base
    while db.scalar(select(User.id).where(User.username == name)):
        name = f"{base}{secrets.randbelow(9000) + 1000}"
    return name


def name_from_email(email: str, fallback: str) -> str:
    """Nombre provisional hasta "Completa tus datos personales" (ana.garcia@… → Ana)."""
    word = next(iter(re.findall(r"[^\W\d_]{2,}", email.split("@")[0])), "")
    return word[:120].capitalize() or fallback


@router.get("/config")
def public_config():
    """Edades que usa el registro y el cofre de un menor (provisionales, en config), el espacio del plan
    gratuito y el correo de soporte (vacío: no se muestra "Contactar con Rehomi")."""
    return {"min_account_age": settings.min_account_age, "minor_access_age": settings.minor_access_age,
            "free_storage_gb": settings.free_storage_gb, "support_email": settings.support_email.strip()}


@router.post("/register", response_model=TokenOut, status_code=201)
def register(data: RegisterIn, request: Request, later: Later = Depends(get_later), db: Session = Depends(get_db)):
    """"Configura tu cuenta". La edad ya se comprobó en el esquema (MIN_ACCOUNT_AGE).
    La cuenta nace con el registro a medias: después la app sube el borrador (persona y primer recuerdo)
    y pide los datos personales, ya con sesión."""
    email = data.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe una cuenta con este correo.")
    username = username_from_email(email, db)
    name = (data.full_name or "").strip()
    user = User(full_name=name or name_from_email(email, username), email=email,
                password_hash=hash_password(data.password), birth_date=data.birth_date, username=username,
                onboarding_done=False)
    db.add(user)
    db.commit()
    later.add(send_email,
        user.email, "Bienvenido a REHOMI", f"¡Hola, {first_name(name)}! Bienvenido a REHOMI" if name else "¡Hola! Bienvenido a REHOMI",
        ["Ya tienes tu espacio privado para guardar los recuerdos con las personas que importan.",
         "Empieza añadiendo a tu primera persona y guarda una foto, un audio o una nota. "
         "Cuando esa persona se una a REHOMI y os conectéis, su cofre se abrirá."],
        button=("Guardar mi primer recuerdo", settings.public_url),
    )
    return _token_response(user, db, request)


@router.post("/login", response_model=TokenOut | TwoFactorRequired)
def login(data: LoginIn, request: Request, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    # Mensaje genérico a propósito: no revelamos si el correo está registrado.
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Correo o contraseña incorrectos.")
    return _login_response(user, db, request)


@router.post("/login/2fa", response_model=TokenOut)
def login_two_factor(data: TwoFactorLoginIn, request: Request, db: Session = Depends(get_db)):
    """Segundo paso: el código de la app de autenticación o uno de los códigos de recuperación."""
    user_id = decode_two_factor_token(data.challenge)
    user = db.get(User, user_id) if user_id else None
    if not user or not user.totp_enabled_at:
        raise HTTPException(401, "Han pasado más de 5 minutos. Vuelve a escribir tu contraseña.")
    if not twofactor.verify(db, user, data.code):
        raise HTTPException(400, "El código no es correcto. Revisa tu app de autenticación e inténtalo de nuevo.")
    return _token_response(user, db, request)


@router.post("/session", response_model=TokenOut)
def upgrade_session(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Los tokens anteriores a las sesiones (sin "sid") se cambian por uno con sesión sin volver a entrar,
    para que este dispositivo aparezca en Dispositivos y sesiones y se pueda cerrar."""
    if request.state.session_id is not None:
        raise HTTPException(400, "Esta sesión ya está al día.")
    return _token_response(user, db, request)


@router.post("/forgot-password")
def forgot_password(data: ForgotIn, later: Later = Depends(get_later), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if user:
        token, token_hash = new_reset_token()
        db.add(PasswordReset(
            user_id=user.id, token_hash=token_hash,
            expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        ))
        db.commit()
        link = f"{settings.public_url}/restablecer/{token}"
        later.add(send_email,
            user.email, "Crea una nueva contraseña", "Recupera el acceso a tu cuenta",
            [f"Hola, {first_name(user.full_name)}. Recibimos una solicitud para cambiar la contraseña de tu cuenta de REHOMI.",
             "El enlace es válido durante <b>1 hora</b> y solo se puede usar una vez."],
            button=("Crear nueva contraseña", link),
            footer="Si no fuiste tú, ignora este correo: tu contraseña no cambiará.",
        )
    return {"message": "Si el correo está registrado, recibirás un enlace para crear una nueva contraseña."}


@router.post("/reset-password", response_model=TokenOut | TwoFactorRequired)
def reset_password(data: ResetIn, request: Request, db: Session = Depends(get_db)):
    reset = db.scalar(select(PasswordReset).where(PasswordReset.token_hash == hash_token(data.token)))
    expires = reset.expires_at.replace(tzinfo=reset.expires_at.tzinfo or timezone.utc) if reset else None
    if not reset or reset.used or expires < datetime.now(timezone.utc):
        raise HTTPException(400, "El enlace no es válido o ha caducado. Solicita uno nuevo.")
    user = db.get(User, reset.user_id)
    user.password_hash = hash_password(data.password)
    reset.used = True
    revoke_sessions(db, user)   # con la contraseña nueva se cierran todas las sesiones abiertas
    db.commit()
    # Con la verificación en dos pasos activa, el enlace del correo no basta para entrar: también el código
    return _login_response(user, db, request)
