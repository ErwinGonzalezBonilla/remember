import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from ..later import Later, get_later
from ..config import settings
from ..mailer import first_name, send_email
from .. import twofactor
from ..database import SessionLocal, get_db
from ..deps import get_current_user
from ..models import PasswordReset, RecoveryCode, User
from ..ratelimit import (CODE_TRIES_IP, CODES_EMAIL, CODES_IP, LOGIN_EMAIL, LOGIN_IP, REGISTER_IP, attempt, attempts,
                         clear, client_ip, forget)
from ..schemas import (ForgotIn, LoginIn, RecoveryCodeIn, RegisterIn, ResetIn, TokenOut, TwoFactorLoginIn, TwoFactorRequired,
                       UserOut)
from ..security import (DUMMY_HASH, create_two_factor_token, decode_two_factor_token, hash_password,
                        hash_recovery_login_code, hash_token, new_email_code, new_reset_token, verify_password)
from ..sessions import revoke_sessions, start_session

router = APIRouter(prefix="/api/auth", tags=["auth"])

RECOVERY_MINUTES = 15
RECOVERY_ATTEMPTS = 5      # por código; y CODES_EMAIL (ratelimit.py) limita cuántos códigos se piden por hora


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
    tried = attempt(db, "register", client_ip(request), REGISTER_IP)
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya existe una cuenta con este correo.")
    forget(db, tried)   # solo cuentan los intentos con un correo que ya existe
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
    """Mensaje genérico a propósito: ni el texto, ni la espera por intentos, ni lo que tarda dicen si el correo existe."""
    email = data.email.lower()
    _, by_ip = attempts(db, ("login", email, LOGIN_EMAIL), ("login-ip", client_ip(request), LOGIN_IP),
                        message="Demasiados intentos de inicio de sesión.")
    user = db.scalar(select(User).where(User.email == email))
    ok = verify_password(data.password, user.password_hash if user else DUMMY_HASH)
    if not user or not ok:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Correo o contraseña incorrectos.")
    clear(db, "login", email)
    forget(db, by_ip)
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


# ---------- ¿Olvidaste tu contraseña? ----------
def send_recovery_code(email: str):
    """Crea y envía el código, después de responder. Si el correo no tiene cuenta, no hace nada (y no se nota)."""
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email))
        if not user:
            return
        now = datetime.now(timezone.utc)
        db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id, RecoveryCode.expires_at < now))
        # Solo vale el último código (un permiso ya ganado con uno anterior sigue su curso)
        db.execute(update(RecoveryCode).where(RecoveryCode.user_id == user.id).values(done=True))
        row = RecoveryCode(user_id=user.id, code_hash="", expires_at=now + timedelta(minutes=RECOVERY_MINUTES))
        db.add(row)
        db.flush()
        code = new_email_code()
        row.code_hash = hash_recovery_login_code(row.id, code)
        db.commit()
        send_email(user.email, f"{code} es tu código de Rehomi", "Crea una nueva contraseña",
                   [f"Hola, {first_name(user.full_name)}. Para crear una nueva contraseña, escribe este código en la app:",
                    f'<span style="font-size:30px;font-weight:800;letter-spacing:6px">{code}</span>',
                    f"Caduca en <b>{RECOVERY_MINUTES} minutos</b> y solo se puede usar una vez. No se lo des a nadie."],
                   footer="Si no fuiste tú, ignora este correo: tu contraseña no cambiará.")


@router.post("/forgot-password")
def forgot_password(data: ForgotIn, request: Request, later: Later = Depends(get_later), db: Session = Depends(get_db)):
    """Envía un código de 6 dígitos. La respuesta (también la del límite) es la misma exista o no el correo."""
    email = data.email.lower()
    attempts(db, ("recovery", email, CODES_EMAIL), ("recovery-ip", client_ip(request), CODES_IP),
             message="Has pedido muchos códigos.")
    later.add(send_recovery_code, email)
    later.hold()
    return {"message": "Si el correo está registrado, recibirás un código para crear una nueva contraseña.",
            "expires_minutes": RECOVERY_MINUTES}


@router.post("/recovery-code")
def check_recovery_code(data: RecoveryCodeIn, request: Request, db: Session = Depends(get_db)):
    """Cambia el código por un permiso de un solo uso para poner la contraseña nueva (POST /reset-password).
    Cualquier fallo da el mismo error: no se dice si el correo existe ni si había un código pedido."""
    by_ip = attempt(db, "recovery-try", client_ip(request), CODE_TRIES_IP)
    now = datetime.now(timezone.utc)
    row = db.scalar(select(RecoveryCode).join(User, User.id == RecoveryCode.user_id).where(
        User.email == data.email.lower(), RecoveryCode.done.is_(False), RecoveryCode.expires_at > now)
        .order_by(RecoveryCode.id.desc()))
    good = False
    if row:
        # El intento se cuenta en la propia consulta: probar varios a la vez no se salta el máximo
        counted = db.execute(update(RecoveryCode).where(
            RecoveryCode.id == row.id, RecoveryCode.done.is_(False), RecoveryCode.attempts < RECOVERY_ATTEMPTS)
            .values(attempts=RecoveryCode.attempts + 1)).rowcount
        good = bool(counted) and hmac.compare_digest(hash_recovery_login_code(row.id, data.code), row.code_hash)
    if good:
        token, token_hash = new_reset_token()
        good = bool(db.execute(update(RecoveryCode).where(RecoveryCode.id == row.id, RecoveryCode.done.is_(False)).values(
            done=True, ticket_hash=token_hash, expires_at=now + timedelta(minutes=RECOVERY_MINUTES))).rowcount)
    db.commit()
    if not good:
        raise HTTPException(400, "El código no es correcto o ha caducado. Revísalo o pide uno nuevo.")
    forget(db, by_ip)
    return {"token": token}


@router.post("/reset-password", response_model=TokenOut | TwoFactorRequired)
def reset_password(data: ResetIn, request: Request, db: Session = Depends(get_db)):
    """La contraseña nueva, con el permiso del código o con un enlace antiguo que aún no haya caducado."""
    token_hash, now = hash_token(data.token), datetime.now(timezone.utc)
    user_id = db.scalar(delete(RecoveryCode).where(RecoveryCode.ticket_hash == token_hash, RecoveryCode.expires_at > now)
                        .returning(RecoveryCode.user_id))
    if not user_id:
        user_id = db.scalar(update(PasswordReset).where(
            PasswordReset.token_hash == token_hash, PasswordReset.used.is_(False), PasswordReset.expires_at > now)
            .values(used=True).returning(PasswordReset.user_id))
    user = db.get(User, user_id) if user_id else None
    if not user:
        raise HTTPException(400, "El permiso para cambiar la contraseña ha caducado. Pide un código nuevo.")
    user.password_hash = hash_password(data.password)
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    revoke_sessions(db, user)   # con la contraseña nueva se cierran todas las sesiones abiertas
    db.commit()
    clear(db, "login", user.email)
    # Con la verificación en dos pasos activa, el código del correo no basta para entrar: también el de la app
    return _login_response(user, db, request)
