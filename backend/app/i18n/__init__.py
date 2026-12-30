"""Los textos que ve la gente (errores, correos, avisos y recomendaciones) en su idioma.

    tr("errores.idea-no-encontrada")                      → en el idioma de la petición (cabecera Accept-Language)
    tr("push.comento", lang_of(to), name="Ana", title="…") → en el de quien lo recibe (la columna users.language)
    msg("push.comento", name="Ana", title="…")            → para send_push: se escribe en el idioma de cada móvil

Los textos están en un archivo por idioma, con las mismas claves (lo comprueba tests/test_idiomas.py). Para añadir uno,
p. ej. francés: fr.json con las claves de es.json y "fr" en LANGUAGES y en Language (schemas.py). En la app: frontend/src/i18n/languages.js.

Una clave que cuenta algo tiene dos formas, "…_one" y "…_other", y se elige con `n`.
"""
import json
from contextvars import ContextVar
from functools import cache
from pathlib import Path

LANGUAGES = ("es", "en")
DEFAULT = "es"      # sin cabecera (scripts, clientes antiguos) y cuentas anteriores que aún no tienen idioma
FALLBACK = "en"     # quien pide un idioma que todavía no hay

_current: ContextVar[str] = ContextVar("rehomi_language", default=DEFAULT)


@cache
def catalog(lang: str) -> dict[str, str]:
    return json.loads((Path(__file__).parent / f"{lang}.json").read_text(encoding="utf-8"))


def match(header: str | None) -> str:
    """"es-MX,es;q=0.9" → "es"; "fr-FR" → "en"; sin cabecera, español."""
    if not header or header.strip() in ("", "*"):
        return DEFAULT
    code = header.split(",")[0].split(";")[0].strip().lower().split("-")[0]
    return code if code in LANGUAGES else FALLBACK


def current() -> str:
    """El idioma de la petición en curso."""
    return _current.get()


def lang_of(user) -> str:
    """El idioma en que se escribe a esta persona."""
    code = getattr(user, "language", None)
    return code if code in LANGUAGES else DEFAULT


def tr(key: str, lang: str | None = None, **values) -> str:
    lang = lang or current()
    texts = catalog(lang)
    if key not in texts and "n" in values:
        key += "_one" if values["n"] == 1 else "_other"
    text = texts[key]
    if not values:
        return text
    return text.format(**{k: v(lang) if callable(v) else v for k, v in values.items()})


def msg(key: str, **values):
    """Un texto que se escribirá más tarde, en el idioma de cada destinatario. Los valores pueden ser otros msg()."""
    return lambda lang: tr(key, lang, **values)


def say(text, lang: str) -> str:
    """Un msg() en ese idioma; un texto normal (lo que escribió alguien), tal cual."""
    return text(lang) if callable(text) else text


class LanguageMiddleware:
    """Guarda el idioma de la petición. ASGI puro: así llega también a los endpoints que van en otro hilo."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        header = next((v.decode("latin-1") for k, v in scope["headers"] if k == b"accept-language"), None)
        token = _current.set(match(header))
        try:
            await self.app(scope, receive, send)
        finally:
            _current.reset(token)
