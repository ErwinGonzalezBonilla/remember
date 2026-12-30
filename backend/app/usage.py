"""Espacio usado por un usuario (Ajustes → Plan y almacenamiento).

- Al subir un archivo se apunta su tamaño en media_files (record()). Se hace al comprobar la clave
  (storage.resolve_media_key), que es cuando el servidor ya conoce el tamaño real.
- El espacio usado es la suma de los archivos que el usuario TIENE guardados hoy: los que aparecen en sus
  recuerdos, álbumes, cápsulas, chat, ideas, fotos de sus personas y su foto de perfil. Lo que se borró no cuenta.
- Los archivos anteriores a esta versión no tienen tamaño: se miden una vez en segundo plano
  (measure_missing()) y, mientras tanto, el total se muestra como aproximado.
- FREE_STORAGE_GB es solo el límite que se muestra: todavía no se bloquea ninguna subida.
"""
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import r2
from .config import settings
from .database import SessionLocal
from .models import (CapsuleItem, ChatMessage, Idea, MediaFile, Memory, MemoryMedia, Person, TimeCapsule, User)

log = logging.getLogger("rehomi.usage")
MEASURE_BATCH = 150          # archivos antiguos que se miden en cada pasada
_measuring: set[int] = set()  # usuarios que ya se están midiendo en este proceso
_lock = threading.Lock()


def record(key: str, user_id: int, size: int, source: str = "upload"):
    """Apunta el tamaño de un archivo. Nunca rompe la subida: si falla, se medirá más tarde."""
    if not key or size is None:
        return
    try:
        with SessionLocal() as db:
            if db.scalar(select(MediaFile.id).where(MediaFile.key == key)):
                return
            db.add(MediaFile(key=key[:500], user_id=user_id, size=int(size), source=source))
            db.commit()
    except IntegrityError:
        pass   # otra petición lo apuntó a la vez
    except Exception:  # noqa: BLE001
        log.exception("No se pudo apuntar el tamaño de un archivo")


def user_media_keys(db: Session, user_id: int) -> set[str]:
    """Todos los archivos que el usuario tiene guardados ahora mismo (sin enlaces externos como canciones)."""
    queries = [
        select(Memory.media_url).where(Memory.author_id == user_id),
        select(Memory.poster_url).where(Memory.author_id == user_id),
        select(MemoryMedia.url).join(Memory, Memory.id == MemoryMedia.memory_id).where(Memory.author_id == user_id),
        select(MemoryMedia.poster_url).join(Memory, Memory.id == MemoryMedia.memory_id).where(Memory.author_id == user_id),
        select(TimeCapsule.cover_url).where(TimeCapsule.author_id == user_id),
        select(CapsuleItem.media_url).join(TimeCapsule, TimeCapsule.id == CapsuleItem.capsule_id).where(TimeCapsule.author_id == user_id),
        select(CapsuleItem.poster_url).join(TimeCapsule, TimeCapsule.id == CapsuleItem.capsule_id).where(TimeCapsule.author_id == user_id),
        select(ChatMessage.media_url).where(ChatMessage.sender_id == user_id),
        select(Idea.audio_url).where(Idea.author_id == user_id),
        select(Person.photo_url).where(Person.owner_id == user_id),
        select(User.avatar_url).where(User.id == user_id),
    ]
    keys: set[str] = set()
    for q in queries:
        keys.update(k for k in db.scalars(q) if k and _is_file(k))
    return keys


def _is_file(key: str) -> bool:
    return key.startswith((r2.PREFIX, "/uploads/")) or key.startswith("https://")


def usage(db: Session, user: User) -> dict:
    keys = user_media_keys(db, user.id)
    known: dict[str, int] = {}
    key_list = list(keys)
    for i in range(0, len(key_list), 500):
        chunk = key_list[i:i + 500]
        known.update(db.execute(select(MediaFile.key, MediaFile.size).where(MediaFile.key.in_(chunk))).all())
    pending = [k for k in key_list if k not in known]
    limit = int(settings.free_storage_gb * 1024 ** 3)
    return {
        "used_bytes": sum(known.values()),
        "limit_bytes": limit,
        "files": len(keys),
        "pending_files": len(pending),     # archivos antiguos sin medir todavía
        "approximate": bool(pending),
        "_pending": pending,
    }


def measure_missing(user_id: int, keys: list[str]):
    """Mide en segundo plano los archivos antiguos sin tamaño (una vez: después quedan apuntados)."""
    with _lock:
        if user_id in _measuring:
            return
        _measuring.add(user_id)
    try:
        batch = keys[:MEASURE_BATCH]
        with ThreadPoolExecutor(max_workers=6) as pool:
            sizes = list(pool.map(lambda k: (k, _size_of(k)), batch))
        for key, size in sizes:
            record(key, user_id, size or 0, "measured" if size is not None else "missing")
    finally:
        with _lock:
            _measuring.discard(user_id)


def _size_of(key: str) -> int | None:
    """Tamaño real de un archivo guardado, o None si ya no existe o no se puede saber."""
    try:
        if key.startswith(r2.PREFIX):
            if not settings.uses_r2:
                return None
            info = r2.head(key[len(r2.PREFIX):])
            return info[0] if info else None
        if key.startswith("/uploads/"):
            root = Path(settings.upload_dir).resolve()
            f = (root / key[len("/uploads/"):]).resolve()
            return f.stat().st_size if root in f.parents and f.is_file() else None
        u = urlparse(key)
        if u.scheme == "https" and u.hostname and (
                u.hostname.endswith(".blob.vercel-storage.com") or u.hostname == "res.cloudinary.com"):
            import httpx

            r = httpx.head(key, timeout=10, follow_redirects=True)
            if r.status_code == 200 and r.headers.get("content-length"):
                return int(r.headers["content-length"])
        return None
    except Exception:  # noqa: BLE001 - un archivo que no se puede medir no rompe nada
        return None

