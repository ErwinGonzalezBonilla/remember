"""Qué es de verdad un archivo subido: se mira su contenido, no la extensión ni el tipo que dice el navegador.

- family_of(): la firma del principio del archivo ("jpeg", "mp4", "ogg"…), o None si no es nada que aceptemos.
- duration_of(): segundos de un audio o video leyendo solo sus cabeceras, sin ffmpeg. Se puede en MP4/MOV/M4A, WAV, Ogg
  (Opus y Vorbis), MP3 y WebM con la duración escrita. NO se puede (devuelve None, y el archivo se acepta) en AAC suelto
  ni en los WebM que graba el propio navegador, que no la llevan: para eso haría falta ffmpeg.

`Source` lee trozos sueltos, así que un video de 300 MB en R2 se comprueba con unas pocas lecturas pequeñas.
"""
import struct
from collections.abc import Callable
from typing import NamedTuple

HEAD = 64 * 1024


class Source(NamedTuple):
    size: int
    read: Callable[[int, int], bytes]    # (posición, cuántos bytes) → bytes


def from_bytes(data: bytes) -> Source:
    return Source(len(data), lambda at, n: bytes(data[at:at + n]))


# Familias que valen para cada tipo de archivo de la app
FAMILIES = {
    "photo": {"jpeg", "png", "webp", "gif", "heif"},
    "video": {"mp4", "webm"},
    "audio": {"mp4", "webm", "mp3", "aac", "wav", "ogg"},
}
HEIF_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1", b"heif"}
OTHER_IMAGES = {b"avif", b"avis", b"crx "}     # usan la misma caja "ftyp" pero no son video ni HEIC


def family_of(head: bytes) -> str | None:
    if head.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head[:4] in (b"RIFF", b"RF64") and head[8:12] == b"WAVE":
        return "wav"
    if head.startswith(b"OggS"):
        return "ogg"
    if head.startswith(b"\x1aE\xdf\xa3"):
        return "webm"
    if head[4:8] == b"ftyp":
        brand = head[8:12]
        return "heif" if brand in HEIF_BRANDS else None if brand in OTHER_IMAGES else "mp4"
    if head[4:8] in (b"moov", b"mdat", b"wide"):      # .mov antiguos, sin "ftyp"
        return "mp4"
    if head.startswith(b"ID3"):
        return "mp3"
    if len(head) > 1 and head[0] == 0xFF and head[1] & 0xF6 == 0xF0:      # ADTS
        return "aac"
    if _mp3_start(head) is not None:
        return "mp3"
    return None


def is_kind(head: bytes, kind: str) -> bool:
    return family_of(head) in FAMILIES[kind]


def duration_of(src: Source, head: bytes) -> float | None:
    """Segundos, o None si no se puede saber. Nunca falla: un archivo raro no debe romper la subida."""
    reader = {"mp4": _mp4, "wav": _wav, "ogg": _ogg, "mp3": _mp3, "webm": _webm}.get(family_of(head) or "")
    try:
        seconds = reader(src, head) if reader else None
    except Exception:  # noqa: BLE001 - cabeceras cortadas o corruptas, o una lectura que falló
        return None
    return seconds if seconds and 0 < seconds < 10 ** 7 else None


# ---------- MP4, MOV, M4A ----------
def _mp4(src: Source, head: bytes) -> float | None:
    at = 0
    for _ in range(12):                 # ftyp, free, mdat, moov…: se salta de caja en caja sin leer el contenido
        box = head[at:at + 16] if at + 16 <= len(head) else src.read(at, 16)
        if len(box) < 8:
            return None
        size, name = struct.unpack(">I4s", box[:8])
        start = 8
        if size == 1:
            size, start = struct.unpack(">Q", box[8:16])[0], 16
        elif size == 0:
            size = src.size - at
        if name == b"moov":
            return _mvhd(src.read(at + start, min(size, 4096)))
        if size < 8:
            return None
        at += size
        if at >= src.size:
            return None
    return None


def _mvhd(moov: bytes) -> float | None:
    i = moov.find(b"mvhd")
    if i < 0:
        return None
    b = moov[i + 4:]
    scale, length = struct.unpack(">IQ", b[20:32]) if b[0] == 1 else struct.unpack(">II", b[12:20])
    return length / scale if scale else None


# ---------- WAV ----------
def _wav(src: Source, head: bytes) -> float | None:
    i = head.find(b"fmt ")
    rate = struct.unpack("<I", head[i + 16:i + 20])[0] if i >= 0 else 0      # bytes por segundo
    return (src.size - 44) / rate if rate else None


# ---------- Ogg (Opus, Vorbis) ----------
def _ogg(src: Source, head: bytes) -> float | None:
    if b"OpusHead" in head[:200]:
        rate = 48000
    elif (i := head.find(b"\x01vorbis", 0, 200)) >= 0:
        rate = struct.unpack("<I", head[i + 12:i + 16])[0]
    else:
        return None
    tail = src.read(max(0, src.size - HEAD), HEAD)
    i = tail.rfind(b"OggS")
    return struct.unpack("<q", tail[i + 6:i + 14])[0] / rate if i >= 0 and rate else None


# ---------- MP3 ----------
_KBPS = {3: (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320),      # MPEG 1, capa III
         2: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)}          # MPEG 2 y 2.5
_HZ = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000), 0: (11025, 12000, 8000)}


def _mp3_frame(b: bytes, at: int) -> tuple[int, int, int, int] | None:
    """(bytes del bloque, kbps, Hz, muestras) si en `at` empieza un bloque MP3 válido."""
    if at + 4 > len(b) or b[at] != 0xFF or b[at + 1] & 0xE0 != 0xE0:
        return None
    version, layer = b[at + 1] >> 3 & 3, b[at + 1] >> 1 & 3
    rate, freq = b[at + 2] >> 4, b[at + 2] >> 2 & 3
    if version == 1 or layer != 1 or rate in (0, 15) or freq == 3:
        return None
    kbps, hz = _KBPS[3 if version == 3 else 2][rate], _HZ[version][freq]
    samples = 1152 if version == 3 else 576
    return samples // 8 * kbps * 1000 // hz + (b[at + 2] >> 1 & 1), kbps, hz, samples


def _mp3_start(b: bytes) -> int | None:
    """Dónde empieza el sonido: dos bloques válidos seguidos (uno solo puede ser casualidad)."""
    for at in range(min(len(b), 4096)):
        frame = _mp3_frame(b, at)
        if frame and _mp3_frame(b, at + frame[0]):
            return at
    return None


def _mp3(src: Source, head: bytes) -> float | None:
    skip = 0
    if head.startswith(b"ID3"):          # etiquetas (título, portada…): pueden ocupar varios MB
        skip = 10 + (head[6] << 21 | head[7] << 14 | head[8] << 7 | head[9])
        head = src.read(skip, 8192)
    at = _mp3_start(head)
    if at is None:
        return None
    _, kbps, hz, samples = _mp3_frame(head, at)
    for tag in (b"Xing", b"Info"):       # cuántos bloques hay, si el programa que lo creó lo apuntó
        i = head.find(tag, at, at + 200)
        if i >= 0 and head[i + 7] & 1:
            return struct.unpack(">I", head[i + 8:i + 12])[0] * samples / hz
    return (src.size - skip - at) * 8 / (kbps * 1000)


# ---------- WebM ----------
def _webm(src: Source, head: bytes) -> float | None:
    i = head.find(b"\x44\x89")           # Info → Duration
    if i < 0 or head[i + 2] not in (0x84, 0x88):
        return None
    value = struct.unpack(">f", head[i + 3:i + 7])[0] if head[i + 2] == 0x84 else struct.unpack(">d", head[i + 3:i + 11])[0]
    scale = 1_000_000                    # nanosegundos por unidad, si no dice otra cosa
    if (j := head.find(b"\x2a\xd7\xb1")) >= 0:
        n = head[j + 3] & 0x7F
        scale = int.from_bytes(head[j + 4:j + 4 + n], "big") or scale
    return value * scale / 1e9
