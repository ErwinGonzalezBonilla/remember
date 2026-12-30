"""Nada secreto en los logs: ni tokens, ni contraseñas, ni códigos, ni enlaces firmados.

install() cambia la fábrica de registros de `logging`, así que se aplica a TODO lo que se escribe en el log (la app,
uvicorn, las librerías), venga de donde venga. Es una red de seguridad: además, el código no debe registrar secretos.
"""
import logging
import re

HIDDEN = "[oculto]"

_RULES = [
    (re.compile(r"eyJ[\w-]+\.[\w-]+\.[\w-]+"), HIDDEN),                                    # tokens de sesión, de subida… (JWT)
    (re.compile(r"(?i)\b(bearer|basic)\s+[\w.~+/=-]{8,}"), rf"\1 {HIDDEN}"),               # cabeceras Authorization
    (re.compile(r"(?i)(/uploads/local/|/invites/|/invitacion/|/restablecer/)[^\s/?#\"']+"), rf"\1{HIDDEN}"),
    (re.compile(r"(?i)([?&](?:sig|token|code|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^&\s\"']+"),
     rf"\1{HIDDEN}"),
    (re.compile(r"(?i)(\b(?:password|contraseña|new_password|current_password|secret|secret_key|api_key|token|challenge)"
                r"[\"']?\s*[:=]\s*[\"']?)[^\s\"',}&]+"), rf"\1{HIDDEN}"),
    (re.compile(r"(?i)(\b(?:c[oó]digo|code)[\"']?\s*[:=]\s*[\"']?)[\w-]{6,}"), rf"\1{HIDDEN}"),
    (re.compile(r"(\w+://[^\s:/@]+:)[^\s@/]+@"), rf"\1{HIDDEN}@"),                          # postgresql://usuario:clave@…
    (re.compile(r"(?<![\w.:-])\d{6}(?![\w.:-])"), HIDDEN),                                 # un código de 6 cifras suelto
]


def redact(text: str) -> str:
    for pattern, by in _RULES:
        text = pattern.sub(by, text)
    return text


def mask_email(email: str) -> str:
    """"ana.garcia@x.com" → "an***@x.com"."""
    local, _, domain = email.partition("@")
    return f"{local[:2]}***@{domain}" if domain else "***"


def _clean(value):
    if isinstance(value, str):
        return redact(value)
    if value is None or isinstance(value, (int, float)):
        return value
    try:   # excepciones, URLs de httpx…: solo se cambian si llevaban algo que ocultar
        text = str(value)
    except Exception:  # noqa: BLE001
        return value
    safe = redact(text)
    return safe if safe != text else value


class _SafeRecord(logging.LogRecord):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Los datos se limpian aquí (uvicorn los usa por separado) y el mensaje ya montado, en getMessage
        if isinstance(self.args, tuple):
            self.args = tuple(_clean(a) for a in self.args)
        elif isinstance(self.args, dict):
            self.args = {k: _clean(v) for k, v in self.args.items()}
        if self.exc_info and self.exc_info[0]:   # el texto de la excepción, también limpio
            self.exc_text = redact(logging.Formatter().formatException(self.exc_info))

    def getMessage(self):
        return redact(super().getMessage())


def install():
    logging.setLogRecordFactory(_SafeRecord)
