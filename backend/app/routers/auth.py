import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..later import Later, get_later
from ..config import settings
from ..mailer import first_name, send_email
from ..database import get_db
from ..models import PasswordReset, User
from ..schemas import ForgotIn, LoginIn, RegisterIn, ResetIn, TokenOut, UserOut
from ..security import create_access_token, hash_password, hash_token, new_reset_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _token_response(user: User) -> TokenOut:
    return TokenOut(access_token=create_access_token(user.id), user=UserOut.model_validate(user))


def username_from_email(email: str, db: Session) -> str:
    """@usuario a partir del correo (ana.garcia@… → ana.garcia), libre y editable luego en el perfil."""
    base = re.sub(r"[^a-z0-9_.]", "", email.split("@")[0].lower()).strip(".")[:24]
    if len(base) < 3:
        base = (base + "rehomi")[:24]
    name = base
    while db.scalar(select(User.id).where(User.username == name)):
        name = f"{base}{secrets.randbelow(9000) + 1000}"
    return name


@router.get("/config")
def public_config():
    """Edades que usa el registro y el cofre de un menor (provisionales, en config)."""
    return {"min_account_age": settings.min_account_age, "minor_access_age": settings.minor_access_age}


@router.post("/register", response_model=TokenOut, status_code=201)
def register(data: RegisterIn, later: Later = Depends(get_later), db: Session = Depends(get_db)):
    """Paso 3 del registro nuevo. La edad ya se comprobó en el esquema (MIN_ACCOUNT_AGE).
    La cuenta nace con el registro a medias: los pasos 4 a 7 se hacen ya con sesión."""
    email = data.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe una cuenta con este correo.")
    user = User(full_name=data.full_name.strip(), email=email, password_hash=hash_password(data.password),
                birth_date=data.birth_date, username=username_from_email(email, db), onboarding_done=False)
    db.add(user)
    db.commit()
    later.add(send_email,
        user.email, "Bienvenido a REHOMI", f"¡Hola, {first_name(user.full_name)}! Bienvenido a REHOMI",
        ["Ya tienes tu espacio privado para guardar los recuerdos con las personas que importan.",
         "Empieza añadiendo a tu primera persona y guarda una foto, un audio o una nota. "
         "Cuando esa persona se una a REHOMI y os conectéis, su cofre se abrirá."],
        button=("Guardar mi primer recuerdo", settings.public_url),
    )
    return _token_response(user)


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    # Mensaje genérico a propósito: no revelamos si el correo está registrado.
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Correo o contraseña incorrectos.")
    return _token_response(user)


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


@router.post("/reset-password", response_model=TokenOut)
def reset_password(data: ResetIn, db: Session = Depends(get_db)):
    reset = db.scalar(select(PasswordReset).where(PasswordReset.token_hash == hash_token(data.token)))
    expires = reset.expires_at.replace(tzinfo=reset.expires_at.tzinfo or timezone.utc) if reset else None
    if not reset or reset.used or expires < datetime.now(timezone.utc):
        raise HTTPException(400, "El enlace no es válido o ha caducado. Solicita uno nuevo.")
    user = db.get(User, reset.user_id)
    user.password_hash = hash_password(data.password)
    reset.used = True
    db.commit()
    return _token_response(user)
