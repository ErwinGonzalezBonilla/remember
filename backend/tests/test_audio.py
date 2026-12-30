"""Lo que un móvil necesita del servidor para reproducir una nota de voz las veces que haga falta."""
import httpx
import pytest

from test_flujo import _upload, client, register

from app import localfiles, r2
from app.config import settings

VOICE = {"audio/mp4": b"\x00\x00\x00\x20ftypM4A " + bytes(range(256)) * 20,
         "audio/webm": b"\x1aE\xdf\xa3" + bytes(range(256)) * 20,
         "audio/ogg": b"OggS" + bytes(range(256)) * 20}


@pytest.fixture(scope="module")
def ana():
    return register("Ana Escucha", "a@escucha.com")


@pytest.mark.parametrize("kind", VOICE)
def test_archivos_locales_tipo_y_trozos(ana, kind):
    data = VOICE[kind]
    url = localfiles.sign(_upload(ana, "audio", kind, data))
    full = client.get(url)
    assert full.status_code == 200 and full.content == data
    assert full.headers["content-type"] == kind and full.headers["accept-ranges"] == "bytes"
    # Safari pide primero 2 bytes y luego trozos; al volver a escuchar, otra vez desde el principio
    for asked, a, b in (("bytes=0-1", 0, 2), ("bytes=100-", 100, len(data)), ("bytes=-10", len(data) - 10, len(data)), ("bytes=0-", 0, len(data))):
        r = client.get(url, headers={"Range": asked})
        assert r.status_code == 206 and r.content == data[a:b], asked
        assert r.headers["content-range"] == f"bytes {a}-{b - 1}/{len(data)}"
        assert r.headers["content-type"] == kind and r.headers["content-length"] == str(b - a)
    assert client.get(url, headers={"Range": f"bytes={len(data)}-"}).status_code == 416


def test_al_volver_a_pedirlo_llega_un_enlace_que_funciona(ana, monkeypatch):
    """La app guarda lo que recibe: si el enlace caducó, vuelve a pedir el recuerdo y sale uno nuevo del mismo archivo."""
    k = _upload(ana, "audio", "audio/mp4", VOICE["audio/mp4"])
    m = client.post("/api/memories", headers=ana, data={"kind": "audio", "title": "Voz", "media_key": k}).json()
    old = localfiles.sign(k, now=1_000_000)
    assert client.get(old, headers={"Range": "bytes=0-1"}).status_code == 404
    new = client.get(f"/api/memories/{m['id']}", headers=ana).json()["media_url"]
    assert new.split("?")[0] == old.split("?")[0]
    assert client.get(new, headers={"Range": "bytes=0-1"}).status_code == 206


@pytest.fixture
def en_r2(monkeypatch):
    for k, v in {"r2_account_id": "cuenta", "r2_access_key_id": "id", "r2_secret_access_key": "secreto", "r2_bucket": "rehomi"}.items():
        monkeypatch.setattr(settings, k, v)


def test_r2_se_sube_con_su_tipo(ana, en_r2):
    """R2 sirve el archivo con el Content-Type con el que se subió (y responde a Range por su cuenta)."""
    up = client.post("/api/uploads", headers=ana, json={"kind": "audio", "content_type": "audio/mp4;codecs=mp4a.40.2", "size": 100}).json()
    assert up["headers"] == {"Content-Type": "audio/mp4"} and up["key"].endswith(".m4a")
    assert "content-type" in up["upload_url"].lower()          # va en la firma: no se puede subir con otro


def test_leer_un_audio_de_r2_para_convertirlo(ana, en_r2, monkeypatch):
    calls = []
    reply = {"type": "audio/webm", "body": VOICE["audio/webm"], "status": 200}

    class Stream:
        def __init__(self, method, url, **kw):
            calls.append(url)
        def __enter__(self):
            req = httpx.Request("GET", "https://x")
            return httpx.Response(reply["status"], headers={"content-type": reply["type"]}, content=reply["body"], request=req)
        def __exit__(self, *a):
            return False
    monkeypatch.setattr(httpx, "stream", Stream)
    ask = lambda url, h=ana: client.post("/api/uploads/audio", headers=h, json={"url": url})   # noqa: E731

    good = r2.signed_get("u1/voz.weba")
    r = ask(good)
    assert r.status_code == 200 and r.content == VOICE["audio/webm"] and r.headers["content-type"] == "audio/webm"
    # Solo enlaces firmados de nuestro almacén: nada de pedir otras direcciones desde el servidor
    n = len(calls)
    for bad in ("http://169.254.169.254/latest/", good.replace("https://", "http://"), good.replace(r2.host(), "otra.com"),
                good.replace(r2.host(), f"{r2.host()}@otra.com"), good.replace("/rehomi/", "/otro/"), good.split("?")[0]):
        assert ask(bad).status_code == 422, bad
    assert ask(good, {}).status_code == 401 and len(calls) == n
    reply["type"] = "image/jpeg"
    assert ask(good).status_code == 422
    reply.update(type="audio/webm", status=403)
    assert ask(good).status_code == 404
    reply.update(status=200, body=b"x" * (4 * 1024 * 1024 + 1))
    assert ask(good).status_code == 413
