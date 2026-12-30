"""Subida directa de archivos desde el móvil.

1. POST /api/uploads {kind, content_type, size} → {key, upload_url, headers}
2. El móvil hace PUT del archivo a upload_url con esas cabeceras.
3. Envía la clave como `media_key` al crear el recuerdo, la foto, el avatar o la cápsula.

Con R2, upload_url es una URL PUT firmada de R2 (15 min) y el archivo no pasa por el servidor.
Sin R2 (en local, en los tests o en Vercel antes de configurar R2), upload_url es
PUT /api/uploads/local/{token}: un token firmado con SECRET_KEY que caduca en 15 min. Ese endpoint
guarda como siempre (Vercel Blob o disco) y responde con la clave definitiva.
"""
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import urlsplit

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .. import filecheck, r2
from ..config import settings
from ..deps import get_current_user
from ..i18n import tr
from ..models import User
from ..plan import check_feature
from ..storage import ALLOWED, EXT, check_content, normalize_type, store_bytes, too_big_message, upload_limit_mb

router = APIRouter(prefix="/api", tags=["subidas"])

TOKEN_MINUTES = 15
PURPOSE = "upload"


class UploadIn(BaseModel):
    kind: Literal["photo", "video", "audio"]
    content_type: str = Field(max_length=100)
    size: int = Field(gt=0)


class UploadOut(BaseModel):
    key: str | None          # None sin R2 ni disco (Vercel Blob): la da la respuesta del PUT
    upload_url: str
    headers: dict[str, str]


@router.post("/uploads", response_model=UploadOut)
def request_upload(data: UploadIn, user: User = Depends(get_current_user)):
    if data.kind == "audio":
        check_feature(user, "notas_de_voz")
    ct = normalize_type(data.content_type)
    if ct not in ALLOWED[data.kind]:
        raise HTTPException(422, tr("errores.formato", kind=tr("archivos.tipo-" + data.kind), type=ct or tr("errores.desconocido")))
    limit = upload_limit_mb(data.kind) * 1024 * 1024
    if data.size > limit:
        raise HTTPException(413, too_big_message(data.kind, data.size))

    now = datetime.now(timezone.utc)
    path = f"u{user.id}/{now:%Y/%m}/{secrets.token_hex(12)}{EXT.get(ct, '')}"
    headers = {"Content-Type": ct}
    if settings.uses_r2:
        return UploadOut(key=r2.PREFIX + path, upload_url=r2.signed_put(path, ct), headers=headers)

    token = jwt.encode({"purpose": PURPOSE, "sub": str(user.id), "path": path, "ct": ct, "kind": data.kind,
                        "max": limit, "exp": now + timedelta(minutes=TOKEN_MINUTES)},
                       settings.secret_key, algorithm="HS256")
    on_disk = not (settings.uses_blob or settings.cloudinary_url)
    return UploadOut(key=f"/uploads/{path}" if on_disk else None,
                     upload_url=f"/api/uploads/local/{token}", headers=headers)


class AudioIn(BaseModel):
    url: str = Field(max_length=4000)


AUDIO_MAX = 4 * 1024 * 1024   # lo que cabe en una respuesta de Vercel: una nota de voz de varios minutos


@router.post("/uploads/audio")
def read_audio(data: AudioIn, _: User = Depends(get_current_user)):
    """El contenido de un audio de R2, para que la app lo convierta cuando el móvil no sabe reproducir ese formato y
    R2 no deja leerlo desde la web (CORS). El permiso es el propio enlace firmado: R2 comprueba la firma."""
    import httpx

    u = urlsplit(data.url)
    if not (settings.uses_r2 and u.scheme == "https" and u.netloc == r2.host()
            and u.path.startswith(f"/{settings.r2_bucket}/") and "X-Amz-Signature=" in u.query):
        raise HTTPException(422, tr("errores.ese-enlace-no-es-de-un-audio-de-rehomi"))
    body = bytearray()
    try:
        with httpx.stream("GET", data.url, timeout=15) as r:
            r.raise_for_status()
            kind = r.headers.get("content-type", "")
            if not kind.startswith("audio/"):
                raise HTTPException(422, tr("errores.ese-archivo-no-es-un-audio"))
            for chunk in r.iter_bytes():
                body.extend(chunk)
                if len(body) > AUDIO_MAX:
                    raise HTTPException(413, tr("errores.el-audio-es-demasiado-largo-para-convertirlo"))
    except httpx.HTTPError:
        raise HTTPException(404, tr("errores.no-se-pudo-leer-el-audio"))
    return Response(bytes(body), media_type=kind, headers={"Cache-Control": "no-store"})


@router.put("/uploads/local/{token}")
async def local_upload(token: str, request: Request):
    """Recibe el archivo cuando no hay R2. El token autoriza: no hace falta la sesión."""
    try:
        t = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
        if t.get("purpose") != PURPOSE:
            raise jwt.InvalidTokenError()
    except jwt.PyJWTError:
        raise HTTPException(403, tr("errores.el-enlace-de-subida-no-es-valido-o-ha-caducado"))
    ct = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if ct != t["ct"]:
        raise HTTPException(422, tr("errores.el-tipo-del-archivo-no-coincide-con-el-que-se"))
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > t["max"]:
            raise HTTPException(413, too_big_message(t["kind"], len(data)))
    if not data:
        raise HTTPException(422, tr("errores.el-archivo-esta-vacio"))
    check_content(t["kind"], filecheck.from_bytes(bytes(data)))
    return {"key": await store_bytes(bytes(data), ct, t["kind"], t["path"])}
