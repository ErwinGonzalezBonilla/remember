"""Archivos guardados en el disco del servidor (/uploads, sin R2): solo se sirven con un enlace firmado y con caducidad,
igual que los de R2. Sin la firma, 404: conocer la ruta de un archivo no sirve para verlo."""
import hashlib
import hmac
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from .config import settings
from .i18n import tr

PREFIX = "/uploads/"
WINDOW = 3600   # el enlace es el mismo durante una hora: el navegador puede guardar la foto en su caché

router = APIRouter()


def _signature(path: str, exp: int) -> str:
    return hmac.new(settings.secret_key.encode(), f"file:{path}:{exp}".encode(), hashlib.sha256).hexdigest()


def sign(url: str, now: float | None = None) -> str:
    """"/uploads/u1/a.jpg" → "/uploads/u1/a.jpg?exp=…&sig=…". Válido, como mínimo, R2_URL_TTL segundos."""
    path = url.removeprefix(PREFIX)
    exp = int(now or time.time()) // WINDOW * WINDOW + WINDOW + settings.r2_url_ttl
    return f"{url}?exp={exp}&sig={_signature(path, exp)}"


@router.api_route(PREFIX + "{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
def serve(path: str, exp: int = Query(0), sig: str = Query("")):
    if not hmac.compare_digest(sig.encode(), _signature(path, exp).encode()) or exp < time.time():
        raise HTTPException(404, tr("errores.archivo-no-encontrado"))
    root = Path(settings.upload_dir).resolve()
    f = (root / path).resolve()
    if root not in f.parents or not f.is_file():
        raise HTTPException(404, tr("errores.archivo-no-encontrado"))
    from .storage import EXT
    media_type = next((ct for ct, ext in EXT.items() if ext == f.suffix.lower()), "application/octet-stream")
    return FileResponse(f, media_type=media_type, headers={
        "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox"})
