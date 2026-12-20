"""Vista previa de los enlaces de la Colección (título, miniatura, fuente, duración) y reproductores oficiales.

- YouTube, Vimeo, Spotify y SoundCloud: su oEmbed oficial. Apple Music no tiene un oEmbed público: se leen sus
  etiquetas Open Graph, como en cualquier otra página.
- Cualquier otra página: Open Graph, descargada con `safe_get`, que protege contra SSRF (que alguien use el servidor
  para llegar a la red interna):
    · solo http/https, puertos 80 y 443, sin usuario ni contraseña en la URL;
    · el nombre se resuelve y se rechaza si alguna IP no es pública (privadas, locales, enlace local como
      169.254.169.254 de los metadatos de la nube, reservadas…). La conexión va a esa misma IP ya comprobada,
      así que un DNS que cambie de respuesta entre la comprobación y la conexión no sirve de nada;
    · las redirecciones se siguen a mano (como mucho 3) y cada salto se comprueba igual;
    · 3 s en total, como mucho 1 MB leído, sin cookies ni cabeceras del usuario.
- Si algo falla, el enlace se guarda igual con la URL como título.

`player(url)` da el reproductor oficial (iframe) de los servicios que lo tienen; el iframe nunca apunta a otro sitio.
"""
from __future__ import annotations

import http.client
import ipaddress
import json
import re
import socket
import ssl
import threading
import time
from html.parser import HTMLParser
from urllib.parse import parse_qs, quote, urlencode, urljoin, urlparse

MAX_BYTES = 1_000_000
TIMEOUT = 3.0
MAX_REDIRECTS = 3
ALLOWED_PORTS = {80, 443}
USER_AGENT = "Mozilla/5.0 (compatible; RehomiLinkPreview/1.0)"
CACHE_TTL = 600
CACHE_MAX = 256

SOURCES = {"youtube": "YouTube", "vimeo": "Vimeo", "spotify": "Spotify", "soundcloud": "SoundCloud", "apple": "Apple Music"}
CATEGORY_BY_PROVIDER = {"spotify": "musica", "soundcloud": "musica", "apple": "musica", "youtube": "videos", "vimeo": "videos"}
OEMBED = {
    "youtube": "https://www.youtube.com/oembed?format=json&url=",
    "vimeo": "https://vimeo.com/api/oembed.json?url=",
    "spotify": "https://open.spotify.com/oembed?url=",
    "soundcloud": "https://soundcloud.com/oembed?format=json&url=",
}

YT_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
SPOTIFY_TYPES = {"track", "album", "playlist", "episode", "show", "artist"}
SAFE_PART = re.compile(r"^[A-Za-z0-9._~-]+$")


class FetchError(Exception):
    """No se pudo descargar la página (la vista previa se queda vacía)."""


class Blocked(FetchError):
    """La URL apunta a algo que no es una dirección pública: no se descarga."""


# ---------- Servicio de un enlace y su reproductor oficial ----------
def _host(u) -> str:
    return (u.hostname or "").lower().removeprefix("www.").removeprefix("m.")


def provider_of(url: str) -> str:
    try:
        host = _host(urlparse(url))
    except ValueError:
        return "web"
    if host in ("youtube.com", "music.youtube.com", "youtu.be"):
        return "youtube"
    if host in ("vimeo.com", "player.vimeo.com"):
        return "vimeo"
    if host == "open.spotify.com":
        return "spotify"
    if host in ("soundcloud.com", "on.soundcloud.com"):
        return "soundcloud"
    if host == "music.apple.com":
        return "apple"
    return "web"


def youtube_id(url: str) -> str | None:
    try:
        u = urlparse(url.strip())
    except ValueError:
        return None
    host, parts = _host(u), [p for p in u.path.split("/") if p]
    vid = None
    if host == "youtu.be" and parts:
        vid = parts[0]
    elif host in ("youtube.com", "music.youtube.com"):
        if parts[:1] == ["watch"]:
            vid = (parse_qs(u.query).get("v") or [None])[0]
        elif len(parts) >= 2 and parts[0] in ("shorts", "embed", "live"):
            vid = parts[1]
    return vid if vid and YT_ID.match(vid) else None


def player(url: str) -> tuple[str, str] | None:
    """(servicio, url del reproductor oficial) o None si el enlace no tiene reproductor que se pueda incrustar."""
    try:
        u = urlparse(url.strip())
    except ValueError:
        return None
    if u.scheme not in ("http", "https") or not u.hostname:
        return None
    host, parts = _host(u), [p for p in u.path.split("/") if p]

    if host == "open.spotify.com":
        if parts and parts[0].startswith("intl-"):
            parts = parts[1:]
        if len(parts) >= 2 and parts[0] in SPOTIFY_TYPES and re.fullmatch(r"[A-Za-z0-9]{10,40}", parts[1]):
            return "spotify", f"https://open.spotify.com/embed/{parts[0]}/{parts[1]}"
    elif host in ("youtube.com", "music.youtube.com", "youtu.be"):
        if vid := youtube_id(url):
            return "youtube", f"https://www.youtube-nocookie.com/embed/{vid}"
    elif host == "music.apple.com":
        if len(parts) >= 3 and re.fullmatch(r"[a-z]{2}", parts[0]) and parts[1] in ("album", "playlist", "song", "music-video"):
            safe = "/".join(re.sub(r"[^A-Za-z0-9._~-]", "", p) for p in parts)
            query = f"?i={q[0]}" if (q := parse_qs(u.query).get("i")) and q[0].isdigit() else ""
            return "apple", f"https://embed.music.apple.com/{safe}{query}"
    elif host == "vimeo.com":
        vid = next((p for p in parts if p.isdigit()), None)
        if vid and len(vid) <= 12:
            return "vimeo", f"https://player.vimeo.com/video/{vid}"
    elif host == "soundcloud.com":
        if 2 <= len(parts) <= 3 and all(SAFE_PART.match(p) for p in parts):
            track = "https://soundcloud.com/" + "/".join(parts)
            return "soundcloud", "https://w.soundcloud.com/player/?" + urlencode({"url": track, "visual": "false"})
    return None


# ---------- Descarga protegida ----------
def ip_allowed(ip: str) -> bool:
    """Solo direcciones públicas de internet."""
    try:
        addr = ipaddress.ip_address(ip.split("%")[0])
    except ValueError:
        return False
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return addr.is_global and not addr.is_multicast


def resolve(host: str, port: int) -> list[str]:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as e:
        raise FetchError(f"No se encontró {host}") from e
    return list(dict.fromkeys(i[4][0] for i in infos))


def check_url(url: str):
    """(url analizada, IP comprobada a la que conectar). Blocked si no es una dirección pública."""
    try:
        u = urlparse(url)
        port = u.port or (443 if u.scheme == "https" else 80)
    except ValueError as e:
        raise Blocked("URL no válida") from e
    if u.scheme not in ("http", "https") or not u.hostname or u.username or u.password:
        raise Blocked("Solo enlaces http o https")
    if port not in ALLOWED_PORTS:
        raise Blocked("Puerto no permitido")
    ips = resolve(u.hostname, port)
    if not ips or not all(ip_allowed(ip) for ip in ips):
        raise Blocked("La dirección no es pública")
    return u, ips[0]


class _PinnedHTTP(http.client.HTTPConnection):
    """Conecta a la IP ya comprobada (no vuelve a preguntar al DNS)."""

    def __init__(self, host, port, ip, **kw):
        super().__init__(host, port, **kw)
        self._ip = ip

    def connect(self):
        self.sock = socket.create_connection((self._ip, self.port), self.timeout)


class _PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self, host, port, ip, **kw):
        super().__init__(host, port, **kw)
        self._ip = ip

    def connect(self):
        sock = socket.create_connection((self._ip, self.port), self.timeout)
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


def _request(u, ip: str, deadline: float) -> tuple[int, dict[str, str], bytes]:
    """Una petición GET a esa IP. Devuelve (estado, cabeceras en minúscula, como mucho MAX_BYTES del cuerpo)."""
    left = deadline - time.monotonic()
    if left <= 0:
        raise FetchError("Tiempo agotado")
    port = u.port or (443 if u.scheme == "https" else 80)
    if u.scheme == "https":
        conn = _PinnedHTTPS(u.hostname, port, ip, timeout=left, context=ssl.create_default_context())
    else:
        conn = _PinnedHTTP(u.hostname, port, ip, timeout=left)
    path = (u.path or "/") + (f"?{u.query}" if u.query else "")
    try:
        conn.request("GET", path, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/json;q=0.9,*/*;q=0.5",
                                           "Accept-Encoding": "identity", "Accept-Language": "es,en;q=0.8"})
        r = conn.getresponse()
        headers = {k.lower(): v for k, v in r.getheaders()}
        body = b""
        if r.status == 200:
            chunks, total = [], 0
            while total < MAX_BYTES and time.monotonic() < deadline:
                chunk = r.read(min(65536, MAX_BYTES - total))
                if not chunk:
                    break
                chunks.append(chunk)
                total += len(chunk)
            body = b"".join(chunks)
        return r.status, headers, body
    except (OSError, http.client.HTTPException, ssl.SSLError) as e:
        raise FetchError(str(e)) from e
    finally:
        conn.close()


def safe_get(url: str, timeout: float = TIMEOUT) -> tuple[str, str, bytes]:
    """(url final, content-type, cuerpo). Comprueba cada salto de redirección. FetchError / Blocked si no se puede."""
    deadline = time.monotonic() + timeout
    for _ in range(MAX_REDIRECTS + 1):
        u, ip = check_url(url)
        status, headers, body = _request(u, ip, deadline)
        if status in (301, 302, 303, 307, 308) and headers.get("location"):
            url = urljoin(url, headers["location"])
            continue
        if status != 200:
            raise FetchError(f"Respuesta {status}")
        return url, headers.get("content-type", ""), body
    raise FetchError("Demasiadas redirecciones")


# ---------- Open Graph ----------
class _MetaParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.title = ""
        self._in_title = False
        self.done = False

    def handle_starttag(self, tag, attrs):
        if self.done:
            return
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower().strip()
            if key and "content" in a and key not in self.meta:
                self.meta[key] = a["content"].strip()
        elif tag == "title":
            self._in_title = True
        elif tag == "body":
            self.done = True   # lo que interesa está en <head>

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title and len(self.title) < 300:
            self.title += data


def _duration(value: str | None) -> int | None:
    """Segundos a partir de "252" o de una duración ISO 8601 ("PT4M12S")."""
    if not value:
        return None
    value = value.strip()
    if value.isdigit():
        return int(value) or None
    m = re.fullmatch(r"P(?:T)?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", value, re.I)
    if m and any(m.groups()):
        h, mi, s = (int(x or 0) for x in m.groups())
        return h * 3600 + mi * 60 + s or None
    return None


def _decode(body: bytes, content_type: str) -> str:
    m = re.search(r"charset=([\w-]+)", content_type, re.I)
    try:
        return body.decode(m.group(1) if m else "utf-8", errors="replace")
    except LookupError:
        return body.decode("utf-8", errors="replace")


def parse_open_graph(html: str, base_url: str) -> dict:
    p = _MetaParser()
    try:
        p.feed(html)
    except Exception:  # noqa: BLE001 - HTML roto: nos quedamos con lo leído
        pass
    m = p.meta
    image = m.get("og:image:secure_url") or m.get("og:image") or m.get("twitter:image") or m.get("twitter:image:src")
    return {
        "title": m.get("og:title") or m.get("twitter:title") or p.title.strip(),
        "description": m.get("og:description") or m.get("twitter:description") or m.get("description"),
        "thumbnail_url": urljoin(base_url, image) if image else None,
        "source": m.get("og:site_name"),
        "artist": m.get("music:musician:name") or m.get("author") or None,
        "duration": _duration(m.get("og:video:duration") or m.get("video:duration") or m.get("music:duration")
                              or m.get("duration")),
    }


# ---------- Vista previa ----------
_cache: dict[str, tuple[float, dict]] = {}
_lock = threading.Lock()


def _clean(text: str | None, limit: int) -> str | None:
    text = re.sub(r"\s+", " ", text or "").strip()
    if not text:
        return None
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _https(url: str | None) -> str | None:
    """Solo miniaturas https (sin contenido mixto) y de un tamaño razonable."""
    if not url or len(url) > 500:
        return None
    try:
        u = urlparse(url)
    except ValueError:
        return None
    return url if u.scheme == "https" and u.hostname else None


def _host_label(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").removeprefix("www.")
    except ValueError:
        return ""


def _fetch(url: str, provider: str) -> dict:
    """Lo que dicen el oEmbed del servicio o las etiquetas Open Graph de la página. FetchError si no hay nada."""
    if provider in OEMBED:
        _, ctype, body = safe_get(OEMBED[provider] + quote(url, safe=""))
        try:
            data = json.loads(body.decode("utf-8", errors="replace"))
        except ValueError as e:
            raise FetchError("oEmbed no válido") from e
        if not isinstance(data, dict):
            raise FetchError("oEmbed no válido")
        return {"title": data.get("title"), "description": data.get("description"),
                "thumbnail_url": data.get("thumbnail_url"), "artist": data.get("author_name"),
                "duration": data.get("duration") if isinstance(data.get("duration"), int) else None}
    final, ctype, body = safe_get(url)
    if "html" not in ctype.lower():
        raise FetchError("No es una página")
    return parse_open_graph(_decode(body, ctype), final)


def cached(url: str) -> bool:
    """True si la vista previa de esta URL ya está en la caché (no hace falta descargar nada)."""
    hit = _cache.get(url.strip())
    return bool(hit and time.monotonic() - hit[0] < CACHE_TTL)


def preview(url: str) -> dict:
    """Vista previa de un enlace. Nunca falla: si no se puede leer, el título es la URL."""
    url = url.strip()
    now = time.monotonic()
    with _lock:
        hit = _cache.get(url)
        if hit and now - hit[0] < CACHE_TTL:
            return dict(hit[1])
    provider = provider_of(url)
    try:
        found = _fetch(url, provider)
        ok = True
    except FetchError:
        found, ok = {}, False
    if provider == "youtube" and not found.get("thumbnail_url") and (vid := youtube_id(url)):
        found["thumbnail_url"] = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    embed = player(url)
    result = {
        "url": url,
        "title": _clean(found.get("title"), 160) or _clean(url, 160),
        "description": _clean(found.get("description"), 300),
        "thumbnail_url": _https(found.get("thumbnail_url")),
        "artist": _clean(found.get("artist"), 120),
        "duration": found.get("duration") if isinstance(found.get("duration"), int) and 0 < found["duration"] < 86400 else None,
        "provider": provider,
        "source": SOURCES.get(provider) or _clean(found.get("source"), 80) or _host_label(url) or None,
        "category": CATEGORY_BY_PROVIDER.get(provider, "otros"),
        "embed_url": embed[1] if embed else None,
        "found": ok,
    }
    if ok:
        with _lock:
            if len(_cache) >= CACHE_MAX:
                _cache.pop(next(iter(_cache)))
            _cache[url] = (now, result)
    return dict(result)
