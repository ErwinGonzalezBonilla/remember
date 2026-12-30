"""Repetir una petición con la misma Idempotency-Key no crea nada dos veces."""
import json
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select

from test_flujo import _upload, add_person, client, connect_users, future, register, save

from app import idempotency
from app.database import SessionLocal
from app.main import app
from app.models import (CapsuleItem, ChatMessage, CollectionItem, Comment, Idea, IdempotencyKey, Memory, Notification, Person,
                        Reaction, TimeCapsule)

M4A = b"\x00\x00\x00 ftypM4A voz"
TABLES = (CapsuleItem, ChatMessage, CollectionItem, Comment, Idea, Memory, Notification, Person, Reaction, TimeCapsule)


def counts():
    with SessionLocal() as db:
        return {t.__tablename__: db.scalar(select(func.count()).select_from(t)) for t in TABLES}


def twice(method, url, h, key=None, **kw):
    """La misma petición dos veces: la segunda devuelve lo mismo y no cambia nada en la base de datos."""
    h = {**h, "Idempotency-Key": key or str(uuid.uuid4())}
    before = counts()
    first = client.request(method, url, headers=h, **kw)
    assert first.status_code < 300, first.text
    middle = counts()
    again = client.request(method, url, headers=h, **kw)
    assert (again.status_code, again.content) == (first.status_code, first.content)
    assert again.headers["idempotent-replayed"] == "true" and "idempotent-replayed" not in first.headers
    assert counts() == middle
    return first.json(), before, middle


@pytest.fixture(scope="module")
def pareja():
    a, b = register("Ana Repite", "a@repite.com"), register("Beto Repite", "b@repite.com")
    beto = add_person(a, "Beto", "pareja")
    connect_users(b, a, beto, "pareja", "pareja")
    return a, b, beto["id"]


def test_todo_lo_que_crea_algo_se_puede_repetir(pareja):
    a, b, beto = pareja
    base = f"/api/people/{beto}"
    recuerdo = save(a, "Con Beto", people=[{"id": beto}])["id"]
    actions = [
        ("POST", f"{base}/chat", {"json": {"kind": "text", "body": "hola"}}, "chat_messages"),
        ("POST", "/api/memories", {"data": {"kind": "text", "title": "Carta", "description": "x", "person_ids": str(beto)}}, "memories"),
        ("POST", f"/api/memories/{recuerdo}/comments", {"json": {"body": "qué bonito"}}, "comments"),
        ("PUT", f"/api/memories/{recuerdo}/reaction", {"json": {"emoji": "❤️"}}, "reactions"),
        ("POST", "/api/ideas", {"json": {"text": "una idea"}}, "ideas"),
        ("POST", f"{base}/collection", {"json": {"url": "https://ejemplo.com/x", "category": "otros", "title": "Web"}}, "collection_items"),
        ("POST", "/api/people", {"json": {"name": "Lía", "relation": "hijo/a"}}, "people"),
        ("POST", "/api/capsules", {"json": {"title": "Futuro", "message": "hola", "person_id": beto, "timezone": "Europe/Madrid",
                                            "open_at": future()}}, "time_capsules"),
    ]
    for method, url, kw, table in actions:
        _, before, after = twice(method, url, a, **kw)
        assert after[table] == before[table] + 1, url


def test_capsula_archivo_y_sellado(pareja, mails):
    a, _, beto = pareja
    cid = client.post("/api/capsules", headers=a, json={"title": "C", "message": "x", "person_id": beto, "timezone": "Europe/Madrid",
                                                        "open_at": future()}).json()["id"]
    k = _upload(a, "audio", "audio/mp4", M4A)
    out, before, after = twice("POST", f"/api/capsules/{cid}/items", a, data={"kind": "audio", "media_key": k})
    assert after["capsule_items"] == before["capsule_items"] + 1 and len(out["items"]) == 1
    mails.clear()
    out, *_ = twice("POST", f"/api/capsules/{cid}/seal", a)      # sin la clave, repetirlo daría error: ya está sellada
    assert out["status"] == "sealed" and len(mails) == 1         # y el correo sale una sola vez
    assert client.post(f"/api/capsules/{cid}/seal", headers=a).status_code >= 400


def test_subidas_del_registro(pareja):
    a, *_ = pareja
    body = {"kind": "audio", "content_type": "audio/mp4", "size": len(M4A)}
    key = str(uuid.uuid4())
    twice("POST", "/api/uploads", a, key=key, json=body)
    # El permiso guardado caduca antes que la clave: entonces se da otro
    with SessionLocal() as db:
        row = db.scalar(select(IdempotencyKey).where(IdempotencyKey.key == key))
        row.created_at = datetime.now(timezone.utc) - timedelta(minutes=11)
        old = json.loads(row.body)
        db.commit()
    new = client.post("/api/uploads", headers={**a, "Idempotency-Key": key}, json=body)
    assert new.status_code == 200 and new.json()["upload_url"] != old["upload_url"]


def test_la_clave_es_de_cada_usuario_y_de_cada_accion(pareja):
    a, b, _ = pareja
    key = {"Idempotency-Key": str(uuid.uuid4())}
    one = client.post("/api/ideas", headers={**a, **key}, json={"text": "de Ana"}).json()
    two = client.post("/api/ideas", headers={**b, **key}, json={"text": "de Beto"}).json()
    assert one["id"] != two["id"] and two["text"] == "de Beto"
    assert client.post("/api/people", headers={**a, **key}, json={"name": "X", "relation": "otro"}).status_code == 422
    assert client.post("/api/ideas", headers={**key}, json={"text": "nadie"}).status_code == 401
    assert client.post("/api/ideas", headers={**a, "Idempotency-Key": "ñ".encode()}, json={"text": "x"}).status_code == 422


def test_caduca_a_las_24_horas(pareja):
    a, *_ = pareja
    h = {**a, "Idempotency-Key": str(uuid.uuid4())}
    ids = [client.post("/api/ideas", headers=h, json={"text": "x"}).json()["id"] for _ in range(2)]
    assert ids[0] == ids[1]
    for hours, same in ((23, True), (25, False)):
        with SessionLocal() as db:
            row = db.scalar(select(IdempotencyKey).where(IdempotencyKey.key == h["Idempotency-Key"]))
            row.created_at = datetime.now(timezone.utc) - timedelta(hours=hours)
            db.commit()
        assert (client.post("/api/ideas", headers=h, json={"text": "x"}).json()["id"] == ids[0]) is same


def test_un_error_no_gasta_la_clave(pareja):
    a, *_ = pareja
    h = {**a, "Idempotency-Key": str(uuid.uuid4())}
    assert client.post("/api/ideas", headers=h, json={"text": " "}).status_code == 422
    assert client.post("/api/ideas", headers=h, json={"text": "ahora sí"}).status_code == 201


def test_a_la_vez_solo_se_crea_una(pareja, monkeypatch):
    """Dos toques o un reintento mientras la primera sigue en marcha: la segunda espera y recibe la misma respuesta."""
    a, _, beto = pareja
    from app.routers import chat
    real, running = chat.media_from, threading.Event()

    async def slow(*args):
        running.set()
        time.sleep(0.6)
        return await real(*args)
    monkeypatch.setattr(chat, "media_from", slow)
    h = {**a, "Idempotency-Key": str(uuid.uuid4())}
    body = {"kind": "audio", "media_key": _upload(a, "audio", "audio/mp4", M4A)}
    before = counts()["chat_messages"]
    with ThreadPoolExecutor(3) as pool:
        out = list(pool.map(lambda _: client.post(f"/api/people/{beto}/chat", headers=h, json=body), range(3)))
    assert running.is_set() and {r.status_code for r in out} == {201} and len({r.json()["id"] for r in out}) == 1
    assert counts()["chat_messages"] == before + 1


def test_si_se_cae_despues_de_guardar_no_se_repite(pareja, monkeypatch):
    from fastapi.testclient import TestClient
    a, _, beto = pareja
    from app.routers import chat
    quiet = TestClient(app, raise_server_exceptions=False)
    url, body = f"/api/people/{beto}/chat", {"kind": "text", "body": "¿llegó?"}
    before = counts()["chat_messages"]

    # Falla al avisar, con el mensaje ya guardado
    h = {**a, "Idempotency-Key": str(uuid.uuid4())}
    with monkeypatch.context() as m:
        m.setattr(chat, "send_push", lambda *a, **k: 1 / 0)
        assert quiet.post(url, headers=h, json=body).status_code == 500
    assert quiet.post(url, headers=h, json=body).status_code == 409
    assert counts()["chat_messages"] == before + 1

    # Falla antes de guardar nada: el reintento sí lo guarda
    h = {**a, "Idempotency-Key": str(uuid.uuid4())}
    with monkeypatch.context() as m:
        m.setattr(chat, "_connected", lambda *a: 1 / 0)
        assert quiet.post(url, headers=h, json=body).status_code == 500
    assert quiet.post(url, headers=h, json=body).status_code == 201
    assert counts()["chat_messages"] == before + 2


def test_si_el_servidor_desaparece_a_medias(pareja, monkeypatch):
    """La función se cortó sin responder: la clave quedó reservada. Pasado un rato se sabe si llegó a guardar algo."""
    a, *_ = pareja
    monkeypatch.setattr(idempotency, "WAIT", 0.1)
    uid = client.get("/api/me", headers=a).json()["id"]
    for committed, age, status in ((False, 1, 503), (True, 10, 409), (False, 10, 201)):
        h = {**a, "Idempotency-Key": str(uuid.uuid4())}
        with SessionLocal() as db:
            db.add(IdempotencyKey(user_id=uid, key=h["Idempotency-Key"], route="POST /api/ideas", committed=committed,
                                  created_at=datetime.now(timezone.utc) - timedelta(minutes=age)))
            db.commit()
        assert client.post("/api/ideas", headers=h, json={"text": "x"}).status_code == status


def test_se_borran_con_la_cuenta():
    h = register("Carla Repite", "c@repite.com")
    uid = client.get("/api/me", headers=h).json()["id"]
    client.post("/api/ideas", headers={**h, "Idempotency-Key": str(uuid.uuid4())}, json={"text": "x"})
    assert client.delete("/api/me", headers=h).status_code == 204
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(IdempotencyKey).where(IdempotencyKey.user_id == uid)) == 0


def test_la_app_y_el_servidor_cubren_las_mismas_rutas():
    from pathlib import Path
    js = (Path(__file__).parents[2] / "frontend/src/api/idempotency.js").read_text("utf-8").replace("\\/", "/")
    for method, rule in idempotency.CREATES.items():
        assert f"{method}: /^{rule.pattern}$/" in js
