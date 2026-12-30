import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from .config import settings
from .i18n import tr

ALGORITHM = "HS256"
# Sin caracteres ambiguos (0/O, 1/I/L) para que el código se pueda dictar
INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

PASSWORD_RULES = [
    (r".{8,}", "errores.minimo-8-caracteres"),
    (r"[^\W\d_]", "errores.una-letra"),
    (r"\d", "errores.un-numero"),
]


def password_problems(password: str) -> list[str]:
    return [tr(key) for pattern, key in PASSWORD_RULES if not re.search(pattern, password)]


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


# Se compara con esto cuando el correo no existe, para tardar lo mismo que cuando existe
DUMMY_HASH = bcrypt.hashpw(secrets.token_bytes(16), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


def create_access_token(user_id: int, session_id: int) -> str:
    """Token de sesión. `sid` es la fila de user_sessions: el servidor comprueba en cada petición que siga activa."""
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_minutes)
    return jwt.encode({"sub": str(user_id), "sid": session_id, "exp": expire}, settings.secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str) -> tuple[int, int | None] | None:
    """(usuario, sesión). La sesión es None en los tokens anteriores a las sesiones. Los tokens con otro
    propósito (subidas, segundo paso del login) no valen como sesión."""
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
        if payload.get("purpose"):
            return None
        sid = payload.get("sid")
        return int(payload["sub"]), int(sid) if sid is not None else None
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        return None


TWO_FACTOR_MINUTES = 5


def create_two_factor_token(user_id: int) -> str:
    """Tras una contraseña correcta con la verificación en dos pasos activa: permite SOLO enviar el código (5 min)."""
    expire = datetime.now(timezone.utc) + timedelta(minutes=TWO_FACTOR_MINUTES)
    return jwt.encode({"sub": str(user_id), "purpose": "2fa", "exp": expire}, settings.secret_key, algorithm=ALGORITHM)


def decode_two_factor_token(token: str) -> int | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
        return int(payload["sub"]) if payload.get("purpose") == "2fa" else None
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


# ---------- Secretos cifrados (verificación en dos pasos) ----------
def _fernet():
    import base64

    from cryptography.fernet import Fernet

    key = hashlib.sha256(f"rehomi-totp:{settings.secret_key}".encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt(value: str) -> str:
    """Cifra con una clave derivada de SECRET_KEY (si SECRET_KEY cambia, hay que volver a activar los dos pasos)."""
    return _fernet().encrypt(value.encode()).decode()


def decrypt(value: str) -> str | None:
    from cryptography.fernet import InvalidToken

    try:
        return _fernet().decrypt(value.encode()).decode()
    except (InvalidToken, ValueError):
        return None


def new_recovery_codes(n: int = 8) -> list[str]:
    """Códigos de recuperación de un solo uso: "K7QM-3XPA"."""
    return [f"{new_invite_code(4)}-{new_invite_code(4)}" for _ in range(n)]


def hash_recovery_code(code: str) -> str:
    clean = re.sub(r"[^A-Z0-9]", "", code.upper())
    return hmac.new(settings.secret_key.encode(), f"recovery:{clean}".encode(), hashlib.sha256).hexdigest()


def new_email_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_email_code(change_id: int, code: str) -> str:
    return hmac.new(settings.secret_key.encode(), f"email:{change_id}:{code.strip()}".encode(), hashlib.sha256).hexdigest()


def hash_recovery_login_code(recovery_id: int, code: str) -> str:
    """Código de "¿Olvidaste tu contraseña?"."""
    return hmac.new(settings.secret_key.encode(), f"reset:{recovery_id}:{code.strip()}".encode(), hashlib.sha256).hexdigest()


def new_invite_code(length: int = 8) -> str:
    return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(length))


def new_reset_token() -> tuple[str, str]:
    """Devuelve (token para el enlace, hash que se guarda en BD)."""
    token = secrets.token_urlsafe(32)
    return token, hashlib.sha256(token.encode()).hexdigest()


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
