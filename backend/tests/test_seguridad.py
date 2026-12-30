"""Bloque D: acceso y reglas técnicas del Manual Maestro (página 45).
Aislamiento entre cofres, límites de intentos, recuperación con código, archivos, enlaces firmados, logs y Premium."""
import io
import logging
import struct
import time
import wave
from datetime import datetime, timedelta, timezone

import pyotp
import pytest

from test_flujo import PW, _upload, add_person, client, connect_users, future, open_now, path, register, save

from app import filecheck, localfiles, plan, ratelimit
from app.config import settings
from app.database import SessionLocal
from app.logsafe import redact
from app.models import AuthAttempt, MemoryMedia, PasswordReset, Person, RecoveryCode, User
from app.security import new_reset_token

JPG = b"\xff\xd8\xff foto"
M4A = b"\x00\x00\x00 ftypM4A voz"


@pytest.fixture(autouse=True)
def sin_intentos():
    """Todos los tests llaman desde la misma IP: cada uno empieza sin intentos apuntados."""
    with SessionLocal() as db:
        db.query(AuthAttempt).delete()
        db.commit()


def me(h):
    return client.get("/api/me", headers=h).json()


def login(email, password=PW, **kw):
    return client.post("/api/auth/login", json={"email": email, "password": password}, **kw)


# ---------- Aislamiento entre cofres ----------
@pytest.fixture(scope="module")
def cofres():
    """Ana y Beto conectados, con de todo en su cofre; Carla, fuera, con sus propias cosas."""
    a, b, c = register("Ana Cofre", "a@cofres.com"), register("Beto Cofre", "b@cofres.com"), register("Carla Fuera", "c@cofres.com")
    beto = add_person(a, "Beto", "pareja")
    connect_users(b, a, beto, "pareja", "pareja")
    ana = next(p for p in client.get("/api/people", headers=b).json() if p["is_linked"])
    nene = add_person(a, "Nene", "hijo/a")
    inv = client.post(f"/api/people/{nene['id']}/invite", headers=a).json()

    keys = [_upload(a, "photo", "image/jpeg", JPG + b"SECRETO")]
    foto = client.post("/api/memories", headers=a, data={
        "kind": "photo", "title": "SECRETO foto", "person_ids": str(beto["id"]), "media_key": keys[0]}).json()
    client.post(f"/api/memories/{foto['id']}/comments", headers=a, json={"body": "SECRETO comentario"})
    foto = client.get(f"/api/memories/{foto['id']}", headers=b).json()

    def capsula(title):
        cid = client.post("/api/capsules", headers=a, json={
            "title": title, "message": "SECRETO", "person_id": beto["id"], "timezone": "Europe/Madrid", "open_at": future()}).json()["id"]
        k = _upload(a, "audio", "audio/mp4", M4A)
        return client.post(f"/api/capsules/{cid}/items", headers=a, data={"kind": "audio", "media_key": k}).json()

    borrador, abierta = capsula("SECRETO borrador"), capsula("SECRETO abierta")
    assert client.post(f"/api/capsules/{abierta['id']}/seal", headers=a).status_code == 200
    open_now(abierta["id"])
    r = client.post(f"/api/capsules/{abierta['id']}/comments", headers=b, json={"body": "SECRETO en cápsula"})
    assert r.status_code < 300, r.text
    abierta = client.get(f"/api/capsules/{abierta['id']}", headers=b).json()

    chat = client.post(f"/api/people/{beto['id']}/chat", headers=a,
                       json={"kind": "photo", "media_key": _upload(a, "photo", "image/jpeg", JPG), "body": "SECRETO chat"}).json()
    idea = client.post("/api/ideas", headers=a, json={"text": "SECRETO idea", "person_id": beto["id"],
                                                      "audio_key": _upload(a, "audio", "audio/mp4", M4A)}).json()
    client.post(f"/api/ideas/{idea['id']}/share", headers=a)
    enlace = client.post(f"/api/people/{beto['id']}/collection", headers=a,
                         json={"url": "https://example.com/x", "category": "otros", "title": "SECRETO enlace"}).json()
    sesion = client.get("/api/me/sessions", headers=a).json()[0]["id"]
    pide = register("Dani Pide", "d@cofres.com")
    solicitud = client.post("/api/connect/requests", headers=pide, json={"to_user_id": me(a)["id"], "relation": "amistad"}).json()
    with SessionLocal() as db:
        abierta_req = client.get("/api/connect/requests", headers=b).json()["opened"][0]["id"]
        media_id = db.query(MemoryMedia).filter_by(memory_id=foto["id"]).one().id

    mio = add_person(c, "Mío", "amistad")
    mi_capsula = client.post("/api/capsules", headers=c, json={
        "title": "Mía", "person_id": mio["id"], "timezone": "Europe/Madrid", "open_at": future()}).json()["id"]
    return {"a": a, "b": b, "c": c, "beto": beto["id"], "ana": ana["id"], "nene": nene["id"], "invite": inv, "key": keys[0],
            "foto": foto, "borrador": borrador, "abierta": abierta, "chat": chat, "idea": idea, "enlace": enlace,
            "sesion": sesion, "solicitud": solicitud["id"], "abierta_req": abierta_req, "media_id": media_id,
            "mio": mio["id"], "mi_recuerdo": save(c, "Mío", kind="photo")["id"], "mi_capsula": mi_capsula,
            "mi_idea": client.post("/api/ideas", headers=c, json={"text": "Mía"}).json()["id"]}


def _ataques(x):
    """(método, ruta de la API, valores de la ruta, cuerpo): TODO lo que Carla puede intentar contra Ana y Beto."""
    persona = {"name": "Robado", "relation": "amistad"}
    recuerdo = {"title": "Robado"}
    capsula = {"title": "Robada", "person_id": x["mio"], "timezone": "Europe/Madrid", "open_at": future()}
    for pid in (x["beto"], x["ana"], x["nene"]):
        v = {"person_id": pid, "key": "algo"}
        yield "GET", "/api/people/{person_id}", v, {}
        yield "PUT", "/api/people/{person_id}", v, {"json": persona}
        yield "DELETE", "/api/people/{person_id}", v, {}
        yield "POST", "/api/people/{person_id}/photo", v, {"files": {"file": ("a.jpg", JPG, "image/jpeg")}}
        yield "POST", "/api/people/{person_id}/unlink", v, {}
        yield "GET", "/api/people/{person_id}/invite", v, {}
        yield "POST", "/api/people/{person_id}/invite", v, {}
        yield "DELETE", "/api/people/{person_id}/invite", v, {}
        yield "GET", "/api/people/{person_id}/chat", v, {}
        yield "POST", "/api/people/{person_id}/chat", v, {"json": {"kind": "text", "body": "hola"}}
        yield "GET", "/api/people/{person_id}/collection", v, {}
        yield "POST", "/api/people/{person_id}/collection", v, {"json": {"url": "https://example.com/y", "category": "otros", "title": "y"}}
        yield "GET", "/api/people/{person_id}/recommendations", v, {}
        yield "POST", "/api/people/{person_id}/recommendations/{key}/dismiss", v, {"json": {}}
        yield "GET", "/api/people/{person_id}/ideas", v, {}
    v = {"memory_id": x["foto"]["id"], "media_id": x["media_id"]}
    yield "GET", "/api/memories/{memory_id}", v, {}
    yield "PUT", "/api/memories/{memory_id}", v, {"json": recuerdo}
    yield "DELETE", "/api/memories/{memory_id}", v, {}
    yield "POST", "/api/memories/{memory_id}/media", v, {"json": {"items": [{"key": x["key"], "kind": "photo"}]}}
    yield "DELETE", "/api/memories/{memory_id}/media/{media_id}", v, {}
    yield "DELETE", "/api/memories/{memory_id}/media/{media_id}", {**v, "memory_id": x["mi_recuerdo"]}, {}
    yield "PUT", "/api/memories/{memory_id}/media/order", v, {"json": {"ids": [x["media_id"]]}}
    yield "PUT", "/api/memories/{memory_id}/star", v, {"json": {"starred": True}}
    yield "PUT", "/api/memories/{memory_id}/reaction", v, {"json": {"emoji": "❤️"}}
    yield "DELETE", "/api/memories/{memory_id}/reaction", v, {}
    yield "POST", "/api/memories/{memory_id}/comments", v, {"json": {"body": "hola"}}
    yield "DELETE", "/api/comments/{comment_id}", {"comment_id": x["foto"]["comments"][0]["id"]}, {}
    for cap in (x["borrador"], x["abierta"]):
        v = {"capsule_id": cap["id"], "item_id": cap["items"][0]["id"], "comment_id": x["abierta"]["comments"][0]["id"]}
        yield "GET", "/api/capsules/{capsule_id}", v, {}
        yield "PUT", "/api/capsules/{capsule_id}", v, {"json": capsula}
        yield "DELETE", "/api/capsules/{capsule_id}", v, {}
        yield "POST", "/api/capsules/{capsule_id}/seen", v, {}
        yield "POST", "/api/capsules/{capsule_id}/items", v, {"data": {"kind": "photo", "media_key": x["key"]}}
        yield "DELETE", "/api/capsules/{capsule_id}/items/{item_id}", v, {}
        yield "DELETE", "/api/capsules/{capsule_id}/items/{item_id}", {**v, "capsule_id": x["mi_capsula"]}, {}
        yield "POST", "/api/capsules/{capsule_id}/cover", v, {"files": {"file": ("a.jpg", JPG, "image/jpeg")}}
        yield "DELETE", "/api/capsules/{capsule_id}/cover", v, {}
        yield "POST", "/api/capsules/{capsule_id}/seal", v, {}
        yield "PUT", "/api/capsules/{capsule_id}/reaction", v, {"json": {"emoji": "❤️"}}
        yield "DELETE", "/api/capsules/{capsule_id}/reaction", v, {}
        yield "POST", "/api/capsules/{capsule_id}/comments", v, {"json": {"body": "hola"}}
        yield "DELETE", "/api/capsules/{capsule_id}/comments/{comment_id}", v, {}
    yield "DELETE", "/api/chat/{message_id}", {"message_id": x["chat"]["id"]}, {}
    v = {"idea_id": x["idea"]["id"]}
    yield "GET", "/api/ideas/{idea_id}", v, {}
    yield "PATCH", "/api/ideas/{idea_id}", v, {"json": {"text": "Robada"}}
    yield "DELETE", "/api/ideas/{idea_id}", v, {}
    yield "POST", "/api/ideas/{idea_id}/share", v, {}
    yield "POST", "/api/ideas/{idea_id}/unshare", v, {}
    yield "POST", "/api/ideas/{idea_id}/converted", v, {"json": {"kind": "memory", "id": x["mi_recuerdo"]}}
    yield "PATCH", "/api/collection/{item_id}", {"item_id": x["enlace"]["id"]}, {"json": {"title": "Robado"}}
    yield "DELETE", "/api/collection/{item_id}", {"item_id": x["enlace"]["id"]}, {}
    for rid in (x["solicitud"], x["abierta_req"]):
        yield "GET", "/api/connect/requests/{request_id}", {"request_id": rid}, {}
        yield "DELETE", "/api/connect/requests/{request_id}", {"request_id": rid}, {}
        yield "POST", "/api/connect/requests/{request_id}/accept", {"request_id": rid}, {"json": {"relation": "amistad"}}
        yield "POST", "/api/connect/requests/{request_id}/reject", {"request_id": rid}, {}
        yield "GET", "/api/connect/opened/{request_id}", {"request_id": rid}, {}
    yield "DELETE", "/api/me/sessions/{session_id}", {"session_id": x["sesion"]}, {}


def _foto_de(x):
    """Todo lo que ven Ana y Beto, para comprobar que Carla no ha cambiado nada."""
    urls = [f"/api/memories/{x['foto']['id']}", f"/api/capsules/{x['abierta']['id']}", f"/api/capsules/{x['borrador']['id']}",
            f"/api/people/{x['beto']}/chat", f"/api/people/{x['beto']}/collection", f"/api/ideas/{x['idea']['id']}",
            "/api/people", f"/api/people/{x['nene']}/invite", "/api/connect/requests"]
    return [client.get(u, headers=x["a"]).json() for u in urls]


def test_nadie_de_fuera_entra_en_un_cofre(cofres):
    x = cofres
    antes = _foto_de(x)
    assert "SECRETO" in str(antes[0]) and "SECRETO" in str(antes[3])
    probadas = set()
    for method, route, values, body in _ataques(x):
        r = client.request(method, route.format(**values), headers=x["c"], **body)
        assert r.status_code in (403, 404), (method, route, values, r.status_code, r.text)
        assert "SECRETO" not in r.text
        # y sin sesión, 401
        assert client.request(method, route.format(**values), **body).status_code == 401, (method, route)
        probadas.add((method, route))
    assert _foto_de(x) == antes

    # Un endpoint nuevo con un id en la ruta tiene que añadirse a _ataques
    from app.main import app
    con_id = {(m.upper(), p) for p, ops in app.openapi()["paths"].items() for m in ops if "{" in p}
    por_codigo = {("GET", "/api/invites/{code}"), ("POST", "/api/invites/{code}/accept"), ("PUT", "/api/uploads/local/{token}")}
    assert con_id - probadas - por_codigo == set()


def test_las_listas_de_fuera_no_traen_nada_ajeno(cofres):
    x = cofres
    fuera = x["c"]
    for url in ("/api/people", "/api/memories", "/api/memories?untagged=true", "/api/memories/on-this-day", "/api/capsules",
                "/api/ideas", "/api/ideas?q=SECRETO", "/api/notifications", "/api/connect/requests", "/api/me/storage",
                "/api/chat/unread"):
        r = client.get(url, headers=fuera)
        assert r.status_code == 200 and "SECRETO" not in r.text and "Cofre" not in r.text, (url, r.text)
        assert client.get(url).status_code == 401
    # Los filtros por persona (galería, mapa, calendario, cápsulas, chat) con un cofre ajeno: vacío o 404
    for pid in (x["beto"], x["ana"], x["nene"]):
        for url in ("/api/memories", "/api/memories/media", "/api/memories/map", "/api/capsules", "/api/ideas", "/api/chat/unread"):
            r = client.get(url, headers=fuera, params={"person_id": pid})
            assert r.status_code in (200, 403, 404) and "SECRETO" not in r.text, (url, r.text)
            if r.status_code == 200 and url != "/api/chat/unread":
                assert not any(r.json().values() if isinstance(r.json(), dict) else r.json()), (url, r.text)


def test_no_se_cuela_en_un_cofre_desde_lo_suyo(cofres):
    """Con sus propias cosas, Carla tampoco puede apuntar a personas, ideas o archivos de Ana y Beto."""
    x, h = cofres, cofres["c"]
    antes = _foto_de(x)
    ajeno, malo = x["beto"], (400, 403, 404, 422)
    nota = {"kind": "text", "title": "T", "description": "d"}
    capsula = {"title": "T", "timezone": "Europe/Madrid", "open_at": future(), "person_id": ajeno}
    intentos = [
        client.post("/api/memories", headers=h, data={**nota, "person_ids": str(ajeno)}),
        client.put(f"/api/memories/{x['mi_recuerdo']}", headers=h, json={"title": "T", "description": "d", "person_ids": [ajeno]}),
        client.post("/api/memories", headers=h, data={"kind": "photo", "title": "T", "media_key": x["key"]}),
        client.post("/api/memories", headers=h, data={"kind": "audio", "title": "T", "idea_audio": x["idea"]["id"]}),
        client.post("/api/capsules", headers=h, json=capsula),
        client.put(f"/api/capsules/{x['mi_capsula']}", headers=h, json=capsula),
        client.post(f"/api/capsules/{x['mi_capsula']}/items", headers=h, data={"kind": "audio", "idea_id": x["idea"]["id"]}),
        client.post(f"/api/capsules/{x['mi_capsula']}/cover", headers=h, data={"media_key": x["key"]}),
        client.post("/api/ideas", headers=h, json={"text": "T", "person_id": ajeno}),
        client.patch(f"/api/ideas/{x['mi_idea']}", headers=h, json={"person_id": ajeno}),
        client.post("/api/me/avatar", headers=h, data={"media_key": x["key"]}),
        client.post(f"/api/people/{x['mio']}/photo", headers=h, data={"media_key": x["key"]}),
        client.post("/api/connect/requests", headers=h, json={"to_user_id": me(x["a"])["id"], "relation": "amistad", "person_id": ajeno}),
        client.post(f"/api/memories/{x['mi_recuerdo']}/comments", headers=h, json={"body": "x", "parent_id": x["foto"]["comments"][0]["id"]}),
    ]
    for i, r in enumerate(intentos):
        assert r.status_code in malo, (i, r.status_code, r.text)
    assert _foto_de(x) == antes


# ---------- Archivos: enlaces firmados y con caducidad ----------
def test_los_archivos_solo_se_abren_con_un_enlace_firmado_y_sin_caducar(cofres, monkeypatch):
    url = client.get(f"/api/memories/{cofres['foto']['id']}", headers=cofres["b"]).json()["media_url"]
    r = client.get(url)
    assert r.status_code == 200 and b"SECRETO" in r.content
    assert r.headers["x-content-type-options"] == "nosniff" and "private" in r.headers["cache-control"]
    assert client.get(url, headers={"Range": "bytes=0-2"}).content == JPG[:3]    # los videos se piden a trozos
    ruta = path(url)
    exp, sig = url.split("exp=")[1].split("&sig=")
    otra = path(cofres["abierta"]["items"][0]["media_url"])
    for mala in (ruta, f"{ruta}?exp={exp}", f"{ruta}?exp={int(exp) + 9999}&sig={sig}", f"{ruta}?exp={exp}&sig={'0' * 64}",
                 f"{ruta}?exp={exp}&sig=ñ", f"{otra}?exp={exp}&sig={sig}", localfiles.sign("/uploads/../test.db")):
        assert client.get(mala).status_code == 404, mala
    # dura al menos 6 horas y, como mucho, 7
    vida = int(exp) - time.time()
    assert settings.r2_url_ttl <= vida <= settings.r2_url_ttl + 3600
    monkeypatch.setattr(time, "time", lambda now=time.time(): now + 8 * 3600)
    assert client.get(url).status_code == 404


# ---------- Archivos: tipo real y duración ----------
def _wav(seconds):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1), w.setsampwidth(1), w.setframerate(100)
        w.writeframes(b"\x80" * int(100 * seconds))
    return out.getvalue()


def _mp4(seconds, moov_last=True):
    ftyp = struct.pack(">I", 16) + b"ftypisom\x00\x00\x00\x00"
    mvhd = b"mvhd" + bytes(12) + struct.pack(">II", 1000, int(seconds * 1000)) + bytes(80)
    moov = struct.pack(">I4s", 12 + len(mvhd), b"moov") + struct.pack(">I", 4 + len(mvhd)) + mvhd
    mdat = struct.pack(">I4s", 8 + 200_000, b"mdat") + bytes(200_000)
    return ftyp + (mdat + moov if moov_last else moov + mdat)


def _ogg(seconds):
    page = lambda granule, body: b"OggS\x00\x00" + struct.pack("<q", granule) + bytes(13) + body  # noqa: E731
    return page(0, b"OpusHead" + bytes(11)) + page(int(48000 * seconds), b"x" * 50)


def _mp3(seconds):
    frame = b"\xff\xfb\x90\x00" + bytes(413)      # MPEG 1 capa III, 128 kbps, 44,1 kHz: 417 bytes, 26 ms
    return frame * round(seconds * 44100 / 1152)


def _webm(seconds):
    return b"\x1aE\xdf\xa3\x80" + b"\x2a\xd7\xb1\x83\x0f\x42\x40" + b"\x44\x89\x88" + struct.pack(">d", seconds * 1000)


@pytest.mark.parametrize("hacer", [_wav, _mp4, lambda s: _mp4(s, False), _ogg, _mp3, _webm])
def test_duracion_sin_programas_externos(hacer):
    data = hacer(90)
    assert filecheck.duration_of(filecheck.from_bytes(data), data[:filecheck.HEAD]) == pytest.approx(90, rel=0.01)
    corto = data[:40]      # un archivo cortado no rompe nada
    filecheck.duration_of(filecheck.from_bytes(corto), corto)


def test_tipo_real_por_el_contenido():
    h = register("Tipos", "tipos@x.com")
    html = b"<html><script>alert(1)</script></html>"
    for kind, ct, data in (("photo", "image/jpeg", html), ("photo", "image/png", b"\x89PNG falso"), ("video", "video/mp4", JPG),
                           ("audio", "audio/mpeg", b"MZ\x90 programa"), ("photo", "image/jpeg", M4A), ("audio", "audio/mpeg", b"hola"),
                           ("photo", "image/webp", b"RIFF\x00\x00\x00\x00WAVE")):
        up = client.post("/api/uploads", headers=h, json={"kind": kind, "content_type": ct, "size": len(data)}).json()
        r = client.put(up["upload_url"], content=data, headers=up["headers"])
        assert r.status_code == 422 and "no es" in r.json()["detail"], (ct, data, r.text)
        r = client.post("/api/memories", headers=h, data={"kind": kind, "title": "x"}, files={"file": ("a", data, ct)})
        assert r.status_code == 422, (ct, data)
    assert me(h)["avatar_url"] is None
    r = client.post("/api/me/avatar", headers=h, files={"file": ("foto.jpg", html, "image/jpeg")})
    assert r.status_code == 422


def test_duracion_maxima(monkeypatch):
    h = register("Larga", "larga@x.com")
    monkeypatch.setitem(plan.MAX_MINUTES, "audio", 1)
    up = client.post("/api/uploads", headers=h, json={"kind": "audio", "content_type": "audio/wav", "size": 7000}).json()
    r = client.put(up["upload_url"], content=_wav(65), headers=up["headers"])
    assert r.status_code == 422 and "1 minuto" in r.json()["detail"]
    assert client.put(up["upload_url"], content=_wav(59), headers=up["headers"]).status_code == 200


# ---------- Inicio de sesión ----------
def test_login_no_dice_si_el_correo_existe():
    register("Existe", "existe.login@x.com")
    a, b = login("existe.login@x.com", "Mala1234"), login("no.existe@x.com", "Mala1234")
    assert a.status_code == b.status_code == 401 and a.json() == b.json() == {"detail": "Correo o contraseña incorrectos."}


@pytest.mark.parametrize("existe", [True, False])
def test_login_se_bloquea_tras_cinco_fallos_por_correo(existe):
    email = f"bloqueo{existe}@x.com".lower()
    if existe:
        register("Bloqueo", email)
    for _ in range(5):
        assert login(email, "Mala1234").status_code == 401
    r = login(email.upper(), PW)      # ni con la contraseña buena, ni cambiando mayúsculas
    assert r.status_code == 429 and "Espera 15 minutos" in r.json()["detail"] and 0 < int(r.headers["retry-after"]) <= 900
    assert login("otra.persona@x.com", "Mala1234").status_code == 401     # a los demás no les afecta
    with SessionLocal() as db:      # pasa el tiempo
        for row in db.query(AuthAttempt):
            row.created_at = datetime.now(timezone.utc) - timedelta(minutes=16)
        db.commit()
    assert login(email, PW).status_code == (200 if existe else 401)


def test_entrar_bien_pone_los_fallos_a_cero():
    register("Despistada", "despiste@x.com")
    for _ in range(3):
        for _ in range(4):
            assert login("despiste@x.com", "Mala1234").status_code == 401
        assert login("despiste@x.com").status_code == 200


def test_login_se_bloquea_por_ip():
    register("Vecina", "vecina@x.com")
    for i in range(ratelimit.LOGIN_IP.max):
        assert login(f"prueba{i}@x.com", "Mala1234").status_code == 401
    assert login("vecina@x.com").status_code == 429
    with SessionLocal() as db:
        assert not db.query(AuthAttempt).filter(AuthAttempt.key_hash == ratelimit._hash("login", "vecina@x.com")).count()


def test_la_ip_no_se_puede_inventar(monkeypatch):
    class Req:
        headers = {"x-forwarded-for": "6.6.6.6", "x-real-ip": "7.7.7.7"}

        class client:
            host = "1.2.3.4"
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("RAILWAY_ENVIRONMENT", raising=False)
    assert ratelimit.client_ip(Req) == "1.2.3.4"            # sin Vercel ni Railway delante, las cabeceras no valen
    monkeypatch.setenv("VERCEL", "1")
    assert ratelimit.client_ip(Req) == "7.7.7.7"
    Req.headers = {"x-real-ip": "2001:db8:1:2:3:4:5:6"}
    assert ratelimit.client_ip(Req) == "2001:db8:1:2::/64"


def test_adivinar_la_contrasena_desde_ajustes_tambien_tiene_limite():
    h = register("Ajustes", "limite.ajustes@x.com")
    for _ in range(10):
        assert client.post("/api/me/password", headers=h, json={"current_password": "Mala1234", "new_password": "Nueva1234"}).status_code == 400
    for url, body in (("password", {"current_password": PW, "new_password": "Nueva1234"}), ("2fa/disable", {"password": PW}),
                      ("email", {"password": PW, "new_email": "otro.limite@x.com"})):
        assert client.post(f"/api/me/{url}", headers=h, json=body).status_code == 429


def test_invitaciones_y_busquedas_al_azar_tienen_limite():
    h = register("Curiosa", "curiosa@x.com")
    for i in range(30):
        assert client.get("/api/connect/lookup", headers=h, params={"q": f"nadie{i}@x.com"}).status_code == 404
        assert client.get(f"/api/invites/AAAA{i:04d}").status_code == 404
    assert client.get("/api/connect/lookup", headers=h, params={"q": "nadie@x.com"}).status_code == 429
    assert client.get("/api/invites/AAAABBBB").status_code == 429


# ---------- ¿Olvidaste tu contraseña? ----------
def forgot(email):
    return client.post("/api/auth/forgot-password", json={"email": email})


def try_code(email, code):
    return client.post("/api/auth/recovery-code", json={"email": email, "code": code})


def new_password(token, password="NuevaClave9"):
    return client.post("/api/auth/reset-password", json={"token": token, "password": password})


def codes(mails, email):
    return [subject[:6] for to, subject, _ in mails if to == email and "es tu código" in subject]


def otro(code):
    return "000000" if code != "000000" else "111111"


def test_recuperar_con_codigo(mails):
    h = register("Rosa", "rosa@x.com")
    r = forgot("Rosa@x.com")
    assert r.status_code == 200
    (code,) = codes(mails, "rosa@x.com")
    assert len(code) == 6 and code.isdigit() and "/restablecer/" not in str(mails)
    with SessionLocal() as db:      # en la base de datos, solo la huella
        assert code not in db.query(RecoveryCode).join(User, User.id == RecoveryCode.user_id).filter(User.email == "rosa@x.com").one().code_hash
    assert try_code("rosa@x.com", otro(code)).status_code == 400
    r = try_code("rosa@x.com", f"{code[:3]} {code[3:]}")
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert try_code("rosa@x.com", code).status_code == 400                 # un solo uso
    assert client.get("/api/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401    # no es una sesión
    assert new_password(token, "corta").status_code == 422                  # y el permiso no se gasta
    r = new_password(token)
    assert r.status_code == 200 and r.json()["access_token"]
    assert new_password(token, "OtraClave9").status_code == 400
    assert client.get("/api/me", headers=h).status_code == 401              # cierra las sesiones abiertas
    assert login("rosa@x.com").status_code == 401 and login("rosa@x.com", "NuevaClave9").status_code == 200


def test_recuperar_responde_igual_exista_o_no_el_correo(mails):
    register("Real", "real@x.com")
    a, b = forgot("real@x.com"), forgot("inventado@x.com")
    assert (a.status_code, a.json()) == (b.status_code, b.json()) and a.status_code == 200
    assert codes(mails, "real@x.com") and not codes(mails, "inventado@x.com")
    malo = otro(codes(mails, "real@x.com")[0])
    a, b = try_code("real@x.com", malo), try_code("inventado@x.com", malo)
    assert (a.status_code, a.json()) == (b.status_code, b.json()) and a.status_code == 400
    # el límite de 5 códigos por hora, también igual para los dos
    for email in ("real@x.com", "inventado@x.com"):
        for _ in range(4):
            assert forgot(email).status_code == 200
        r = forgot(email)
        assert r.status_code == 429 and "Espera 60 minutos" in r.json()["detail"]
    assert len(codes(mails, "real@x.com")) == 5


def test_en_vercel_la_respuesta_tarda_lo_mismo_exista_o_no(monkeypatch, mails):
    from app import later
    register("Tiempo", "tiempo@x.com")
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setattr(later, "AFTER_BUDGET", 0.5)
    for email in ("tiempo@x.com", "nadie.tiempo@x.com"):
        t = time.perf_counter()
        assert forgot(email).status_code == 200
        assert time.perf_counter() - t >= 0.45
    assert codes(mails, "tiempo@x.com")


def test_codigo_caduca_tiene_cinco_intentos_y_solo_vale_el_ultimo(mails):
    email = "caduca@x.com"
    register("Caduca", email)
    # 5 intentos: ni siquiera el bueno vale después
    forgot(email)
    bueno = codes(mails, email)[-1]
    for _ in range(5):
        assert try_code(email, otro(bueno)).status_code == 400
    assert try_code(email, bueno).status_code == 400
    # solo el último código
    forgot(email), forgot(email)
    viejo, nuevo = codes(mails, email)[-2:]
    if viejo != nuevo:
        assert try_code(email, viejo).status_code == 400
    # 15 minutos
    with SessionLocal() as db:
        row = db.query(RecoveryCode).filter_by(done=False).join(User, User.id == RecoveryCode.user_id).filter(User.email == email).one()
        queda = row.expires_at.replace(tzinfo=timezone.utc) - datetime.now(timezone.utc)
        assert timedelta(minutes=14) < queda <= timedelta(minutes=15)
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert try_code(email, nuevo).status_code == 400
    # el permiso para la contraseña nueva también caduca
    forgot(email)
    token = try_code(email, codes(mails, email)[-1]).json()["token"]
    with SessionLocal() as db:
        db.query(RecoveryCode).filter(RecoveryCode.ticket_hash.is_not(None)).update(
            {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)})
        db.commit()
    assert new_password(token).status_code == 400


def test_cambiar_la_contrasena_anula_los_codigos_pedidos(mails):
    h = register("Anula", "anula@x.com")
    forgot("anula@x.com")
    client.post("/api/me/password", headers=h, json={"current_password": PW, "new_password": "NuevaClave9"})
    assert try_code("anula@x.com", codes(mails, "anula@x.com")[-1]).status_code == 400


def test_recuperar_con_dos_pasos_pide_el_segundo(mails):
    h = register("Dos", "dos.recupera@x.com")
    secret = client.post("/api/me/2fa/setup", headers=h).json()["secret"]
    client.post("/api/me/2fa/enable", headers=h, json={"code": pyotp.TOTP(secret).now()})
    forgot("dos.recupera@x.com")
    r = new_password(try_code("dos.recupera@x.com", codes(mails, "dos.recupera@x.com")[-1]).json()["token"])
    assert r.status_code == 200 and r.json()["two_factor_required"] is True and "access_token" not in r.json()
    r = client.post("/api/auth/login/2fa", json={"challenge": r.json()["challenge"], "code": pyotp.TOTP(secret).at(time.time() + 30)})
    assert r.status_code == 200 and r.json()["access_token"]


def test_los_enlaces_antiguos_valen_hasta_que_caducan():
    uid = me(register("Enlace", "enlace@x.com"))["id"]

    def enlace(minutes):
        token, token_hash = new_reset_token()
        with SessionLocal() as db:
            db.add(PasswordReset(user_id=uid, token_hash=token_hash, expires_at=datetime.now(timezone.utc) + timedelta(minutes=minutes)))
            db.commit()
        return token
    bueno = enlace(30)
    assert new_password(bueno).status_code == 200 and new_password(bueno).status_code == 400
    assert new_password(enlace(-1)).status_code == 400
    assert login("enlace@x.com", "NuevaClave9").status_code == 200


def test_eliminar_la_cuenta_borra_sus_codigos(mails):
    h = register("Adiós", "adios.codigo@x.com")
    uid = me(h)["id"]
    forgot("adios.codigo@x.com")
    assert client.delete("/api/me", headers=h).status_code == 204
    with SessionLocal() as db:
        assert db.query(RecoveryCode).filter_by(user_id=uid).count() == 0


# ---------- Logs sin secretos ----------
def test_los_logs_no_llevan_secretos(caplog, monkeypatch, mails):
    from app import mailer, timing
    jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2VjcmV0by1maXJtYQ"
    log = logging.getLogger("cualquiera")
    with caplog.at_level("INFO"):
        log.info("PUT %s", f"/api/uploads/local/{jwt}")
        log.info(f"Authorization: Bearer {jwt}")
        log.info("token=%s y contraseña: %s", "abc123secreto", "MiClave99")
        log.info('{"password": "MiClave99", "code": "482913"}')
        log.info("El código es 482913")
        log.info("GET /uploads/u1/a.jpg?exp=1&sig=firmasecreta /invitacion/ABCD2345 /restablecer/tokensecreto")
        log.info("postgresql://rehomi:MiClave99@host/db")
        try:
            raise ValueError("falló con password=MiClave99")
        except ValueError:
            log.exception("Error")
        monkeypatch.setattr(timing, "SLOW_MS", -1)      # todas las peticiones cuentan como lentas
        client.get("/api/invites/ABCD2345")
        # en producción, un correo que falla no deja ni el código ni la dirección completa
        monkeypatch.setattr(settings, "resend_api_key", "re_clave")
        monkeypatch.setattr(mailer.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(OSError("482913")))
        mailer.send_email("persona@x.com", "482913 es tu código de Rehomi", "t", ["482913"])
    text = "\n".join(logging.Formatter().format(r) for r in caplog.records)
    for secreto in (jwt, "c2VjcmV0by", "abc123secreto", "MiClave99", "482913", "firmasecreta", "ABCD2345", "tokensecreto", "persona@x.com"):
        assert secreto not in text, secreto
    assert "Petición lenta: GET /api/invites/" in text and "No se pudo enviar el correo a pe***@x.com" in text


def test_ocultar_no_estropea_los_mensajes_normales():
    for msg in ("Petición lenta: GET /api/people/12 · 1234 ms · 200", '127.0.0.1:54321 - "GET /api/memories?person_id=3 HTTP/1.1" 200',
                "Application startup complete.", "status code: 404"):
        assert redact(msg) == msg


# ---------- El adulto que administra un cofre nunca es el menor ----------
def test_el_adulto_no_se_confunde_con_el_menor():
    adulto = register("Papá Dos", "papa.dos@x.com")
    yo = me(adulto)
    nena = add_person(adulto, "Nena", "hijo/a", birth_date="2022-05-01")
    carta = save(adulto, "Para Nena", [nena])
    # El cofre es suyo pero no es él: sin cuenta vinculada, con los datos del menor y no los del adulto
    p = client.get(f"/api/people/{nena['id']}", headers=adulto).json()
    assert p["is_minor"] is True and p["is_linked"] is False and p["birth_date"] == "2022-05-01"
    assert yo["birth_date"] != p["birth_date"] and carta["author_name"] == "Papá Dos"
    # No puede ocupar el lugar del menor de ninguna forma
    inv = client.post(f"/api/people/{nena['id']}/invite", headers=adulto).json()
    assert client.post(f"/api/invites/{inv['code']}/accept", headers=adulto).status_code == 400
    assert client.post("/api/connect/requests", headers=adulto,
                       json={"to_user_id": yo["id"], "relation": "hijo/a", "person_id": nena["id"]}).status_code in (400, 403)
    # En el chat y las cápsulas del cofre de un menor, el adulto es siempre quien escribe
    cap = client.post("/api/capsules", headers=adulto, json={"title": "Dieciocho", "message": "Hola", "person_id": nena["id"],
                                                             "timezone": "Europe/Madrid", "open_at": future()}).json()
    assert client.get(f"/api/capsules/{cap['id']}", headers=adulto).json()["is_author"] is True
    with SessionLocal() as db:
        assert db.get(Person, nena["id"]).linked_user_id is None
        assert db.query(Person).filter(Person.owner_id == Person.linked_user_id).count() == 0
    # Un menor no puede tener cuenta con su propia edad
    r = client.post("/api/auth/register", json={"email": "nena@x.com", "password": PW, "birth_date": "2022-05-01", "accept_terms": True})
    assert r.status_code == 422


# ---------- Free y Premium ----------
def test_premium_no_se_puede_comprar_y_todo_esta_en_free():
    from app.main import app
    h = register("Free", "free@x.com")
    rutas = " ".join(app.openapi()["paths"])
    for palabra in ("premium", "compra", "checkout", "purchase", "subscription", "billing", "pago", "payment", "upgrade"):
        assert palabra not in rutas, palabra
    assert not any(plan.PREMIUM_ONLY.values())
    client.patch("/api/me/preferences", headers=h, json={"plan": "premium", "daily_questions": True})
    client.patch("/api/me", headers=h, json={"full_name": "Free", "plan": "premium"})
    assert client.get("/api/me/storage", headers=h).json()["plan"] == "free"


def test_un_interruptor_por_funcion(monkeypatch):
    h = register("Interruptor", "interruptor@x.com")
    p = add_person(h, "Uno", "amistad")
    pide = {
        "varias_conexiones": lambda: client.post("/api/people", headers=h, json={"name": "Dos", "relation": "amistad"}),
        "coleccion": lambda: client.post(f"/api/people/{p['id']}/collection", headers=h,
                                         json={"url": "https://example.com/z", "category": "otros", "title": "z"}),
        "diario": lambda: client.post("/api/ideas", headers=h, json={"text": "una idea"}),
        "notas_de_voz": lambda: client.post("/api/uploads", headers=h, json={"kind": "audio", "content_type": "audio/mp4", "size": 9}),
    }
    for funcion, llamada in pide.items():
        monkeypatch.setitem(plan.PREMIUM_ONLY, funcion, True)
        assert llamada().status_code == 403, funcion
        monkeypatch.setitem(plan.PREMIUM_ONLY, funcion, False)
        assert llamada().status_code < 300, funcion
    save(h, "Hace un año", happened_on=(datetime.now(timezone.utc) - timedelta(days=365.25)).date().replace(
        month=datetime.now(timezone.utc).month, day=min(datetime.now(timezone.utc).day, 28)).isoformat())
    for funcion, url in (("recomendaciones", f"/api/people/{p['id']}/recommendations"), ("recuerdos_anteriores", "/api/memories/on-this-day")):
        monkeypatch.setitem(plan.PREMIUM_ONLY, funcion, True)
        assert client.get(url, headers=h).json() == [], funcion
    assert set(pide) | {"recomendaciones", "recuerdos_anteriores"} == set(plan.PREMIUM_ONLY)
