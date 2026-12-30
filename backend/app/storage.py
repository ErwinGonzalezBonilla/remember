"""Guardado de multimedia con límites de tamaño y formato.

Con R2 configurado (settings.uses_r2), el móvil sube directamente a R2 con una URL firmada
(ver routers/uploads.py) y aquí solo se comprueba la clave ("r2:<clave>") con resolve_media_key().
Sin R2, se guarda como siempre: Vercel Blob (si el proyecto tiene un store conectado) →
Cloudinary (CLOUDINARY_URL) → disco local (/uploads).
"""
import secrets
from pathlib import Path
from urllib.parse import urlparse

from fastapi import HTTPException, UploadFile

from . import filecheck, r2
from .config import settings
from .i18n import tr
from .plan import MAX_MINUTES

ALLOWED = {
    "photo": {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif"},
    "video": {"video/mp4", "video/quicktime", "video/webm"},
    "audio": {"audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav",
              "audio/x-wav", "audio/webm", "audio/ogg"},
}
# Nombres alternativos que mandan algunos navegadores (sobre todo Safari en iPhone) → el tipo que guardamos.
# Las notas de voz de WhatsApp (.opus) son Ogg/Opus: se guardan como audio/ogg.
ALIAS = {
    "audio/m4a": "audio/mp4", "audio/x-m4a": "audio/mp4", "audio/x-mp3": "audio/mpeg", "audio/mpeg3": "audio/mpeg",
    "audio/x-mpeg": "audio/mpeg", "audio/mp3": "audio/mpeg", "audio/wave": "audio/wav", "audio/vnd.wave": "audio/wav",
    "audio/x-wav": "audio/wav", "audio/x-aac": "audio/aac", "audio/aacp": "audio/aac", "audio/opus": "audio/ogg",
}


def normalize_type(content_type: str | None) -> str:
    """"audio/x-m4a; codecs=…" → "audio/mp4". Así el mismo formato no se rechaza por cómo lo llama el navegador."""
    ct = (content_type or "").split(";")[0].strip().lower()
    return ALIAS.get(ct, ct)
EXT = {
    "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic", "image/heif": ".heif",
    "image/gif": ".gif", "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm",
    "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/aac": ".aac",
    "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/webm": ".weba", "audio/ogg": ".ogg",
}
# Máximo por archivo con la subida directa (R2, o disco en local)
LIMITS_MB = {"photo": 25, "audio": 50, "video": 300}
VERCEL_MAX_MB = 4  # sin R2, en Vercel cada petición admite como mucho 4,5 MB


def upload_limit_mb(kind: str) -> int:
    if not settings.uses_r2 and settings.on_vercel:
        return VERCEL_MAX_MB
    return LIMITS_MB[kind]


def too_big_message(kind: str, size: int) -> str:
    limit = upload_limit_mb(kind)
    mb = f"{size / 1024 / 1024:.1f}"
    if limit == VERCEL_MAX_MB and LIMITS_MB[kind] > VERCEL_MAX_MB:
        return tr("errores.archivo-pesa-por-ahora", size=mb, max=limit)
    return tr("errores.archivo-pesa", size=mb, what=tr("archivos.las-" + kind), max=limit)


async def store_bytes(data: bytes, content_type: str, kind: str, path: str) -> str:
    """Guarda sin R2. `path` es "u12/2026/11/abc.jpg". Devuelve la URL o la ruta /uploads/… a guardar."""
    if settings.uses_blob:
        from vercel import blob  # paquete vercel-blob

        result = await blob.put_blob(f"rehomi/{path}", data, access="public",
                                     content_type=content_type, add_random_suffix=True)
        return result.url

    if settings.cloudinary_url:
        import os
        os.environ.setdefault("CLOUDINARY_URL", settings.cloudinary_url)  # también si viene del archivo .env
        import cloudinary.uploader

        resource_type = "image" if kind == "photo" else "video"  # Cloudinary trata el audio como video
        folder = path.rsplit("/", 1)[0]
        result = cloudinary.uploader.upload(data, folder=f"rehomi/{folder}", resource_type=resource_type,
                                            public_id=secrets.token_hex(16))
        return result["secure_url"]

    target = Path(settings.upload_dir) / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return f"/uploads/{path}"


def check_content(kind: str, src: filecheck.Source):
    """El tipo real, por el contenido del archivo, y su duración si se puede leer. 422 si no es lo que dice ser."""
    head = src.read(0, filecheck.HEAD)
    if not filecheck.is_kind(head, kind):
        raise HTTPException(422, tr("errores.archivo-no-es", what=tr("archivos.una-" + kind)))
    limit = MAX_MINUTES.get(kind)
    seconds = filecheck.duration_of(src, head) if limit else None
    if seconds and seconds > limit * 60 + 1:
        raise HTTPException(422, tr("errores.dura-demasiado", what=tr("archivos.las-" + kind), max=limit))


async def save_media(file: UploadFile, kind: str, folder: str) -> str:
    """Subida antigua por FormData (pasa por el servidor). Se mantiene para no romper nada."""
    ct = normalize_type(file.content_type)
    if ct not in ALLOWED.get(kind, set()):
        raise HTTPException(422, tr("errores.formato", kind=tr("archivos.tipo-" + kind), type=file.content_type or tr("errores.desconocido")))

    data = await file.read()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise HTTPException(413, tr("errores.archivo-supera", max=settings.max_upload_mb))
    if not data:
        raise HTTPException(422, tr("errores.el-archivo-esta-vacio"))

    check_content(kind, filecheck.from_bytes(data))

    name = secrets.token_hex(12) + EXT.get(ct, "")
    key = await store_bytes(data, ct, kind, f"{folder}/{name}")
    user_id = folder.split("/")[0].removeprefix("u")
    if user_id.isdigit():
        from starlette.concurrency import run_in_threadpool

        from .usage import record
        await run_in_threadpool(record, key, int(user_id), len(data))
    return key


def _check(kind: str, size: int, content_type: str):
    if not size:
        raise HTTPException(422, tr("errores.el-archivo-subido-esta-vacio"))
    if size > LIMITS_MB[kind] * 1024 * 1024:
        raise HTTPException(413, too_big_message(kind, size))
    if content_type not in ALLOWED[kind]:
        raise HTTPException(422, tr("errores.formato", kind=tr("archivos.tipo-" + kind), type=content_type or tr("errores.desconocido")))


def _read_file(f: Path, at: int, n: int) -> bytes:
    with f.open("rb") as fh:
        fh.seek(at)
        return fh.read(n)


def _read_url(url: str, at: int, n: int) -> bytes:
    import httpx
    with httpx.stream("GET", url, headers={"Range": f"bytes={at}-{at + n - 1}"}, timeout=10) as r:
        r.raise_for_status()
        if r.status_code != 206 and at:      # sin soporte de trozos: no se descarga entero
            raise ValueError("sin Range")
        data = b""
        for chunk in r.iter_bytes():
            data += chunk
            if len(data) >= n:
                break
        return data[:n]


def _own_path(path: str, user_id: int) -> str:
    if ".." in path or "//" in path or "\\" in path:
        raise HTTPException(422, tr("errores.archivo-no-valido"))
    if not path.startswith(f"u{user_id}/"):
        raise HTTPException(403, tr("errores.ese-archivo-no-es-tuyo"))
    return path


async def media_from(file: UploadFile | None, media_key: str | None, user_id: int, kind: str, folder: str) -> str:
    """El archivo de un formulario: ya subido (media_key, lo normal) o enviado en el propio formulario."""
    if media_key:
        from starlette.concurrency import run_in_threadpool

        return await run_in_threadpool(resolve_media_key, media_key, user_id, kind)
    if file:
        return await save_media(file, kind, folder)
    raise HTTPException(422, tr("errores.adjunta-el-archivo"))


async def poster_from(poster_key: str | None, user_id: int) -> str | None:
    """Miniatura de un video (opcional): si no es válida, el video se guarda igual, sin miniatura."""
    if not poster_key:
        return None
    try:
        return await media_from(None, poster_key, user_id, "photo", "")
    except HTTPException:
        return None


def _record(key: str, user_id: int, size: int):
    """Apunta el tamaño del archivo para el espacio usado (Ajustes → Plan y almacenamiento)."""
    from .usage import record
    record(key, user_id, size)


def resolve_media_key(key: str, user_id: int, kind: str) -> str:
    """Comprueba un archivo ya subido (media_key) y devuelve lo que se guarda en la base de datos.
    Solo se aceptan archivos del propio usuario, que existan y con tamaño y tipo válidos."""
    key = (key or "").strip()
    if kind not in ALLOWED:
        raise HTTPException(422, tr("errores.tipo-de-archivo-no-valido"))

    if key.startswith(r2.PREFIX):
        path = _own_path(key[len(r2.PREFIX):], user_id)
        if not settings.uses_r2:
            raise HTTPException(422, tr("errores.el-almacen-de-archivos-no-esta-configurado"))
        info = r2.head(path)
        if not info:
            raise HTTPException(422, tr("errores.no-encontramos-el-archivo-subido-vuelve-a"))
        _check(kind, *info)
        check_content(kind, filecheck.Source(info[0], lambda at, n: r2.get_range(path, at, n)))
        _record(key, user_id, info[0])
        return key

    if key.startswith("/uploads/"):
        path = _own_path(key[len("/uploads/"):], user_id)
        root = Path(settings.upload_dir).resolve()
        f = (root / path).resolve()
        if root not in f.parents or not f.is_file():
            raise HTTPException(422, tr("errores.no-encontramos-el-archivo-subido-vuelve-a"))
        types = {ct for ct, ext in EXT.items() if ext == f.suffix.lower()}
        size = f.stat().st_size
        _check(kind, size, next(iter(types & ALLOWED[kind]), next(iter(types), "")))
        check_content(kind, filecheck.Source(size, lambda at, n: _read_file(f, at, n)))
        _record(key, user_id, size)
        return key

    u = urlparse(key)
    if u.scheme == "https" and u.hostname and u.hostname.endswith(".blob.vercel-storage.com"):
        _own_path(u.path.removeprefix("/rehomi/"), user_id)
        import httpx

        r = httpx.head(key, timeout=10)
        if r.status_code != 200:
            raise HTTPException(422, tr("errores.no-encontramos-el-archivo-subido-vuelve-a"))
        size = int(r.headers.get("content-length", 0))
        _check(kind, size, r.headers.get("content-type", "").split(";")[0].strip())
        check_content(kind, filecheck.Source(size, lambda at, n: _read_url(key, at, n)))
        _record(key, user_id, size)
        return key

    cloud = (settings.cloudinary_url or "").rpartition("@")[2]
    if (cloud and u.scheme == "https" and u.hostname == "res.cloudinary.com" and u.path.startswith(f"/{cloud}/")
            and f"/rehomi/u{user_id}/" in u.path):
        return key  # Cloudinary (sin R2 ni Blob): la URL la acaba de devolver nuestra subida

    raise HTTPException(403 if key else 422, tr("errores.ese-archivo-no-es-tuyo") if key else tr("errores.falta-el-archivo"))
