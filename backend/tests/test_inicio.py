"""Bloque C (inicio y navegación): recuerdos autorizados, ideas sin cofre, zona horaria de las cápsulas y límites del plan."""
from datetime import datetime, timezone

import pytest
from sqlalchemy import create_engine, inspect, text

from test_flujo import ADULT, _upload, add_person, client, connect_users, register, save  # misma base de datos


def titles(h, query=""):
    r = client.get(f"/api/memories?limit=500{query}", headers=h)
    assert r.status_code == 200, r.text
    return {m["title"] for m in r.json()}


def pair(slug):
    """Dos cuentas conectadas. Devuelve (ana, leo, ficha de Leo en la lista de Ana, ficha de Ana en la de Leo)."""
    ana, leo = register("Ana Inicio", f"ana.{slug}@x.com"), register("Leo Inicio", f"leo.{slug}@x.com")
    leo_p = add_person(ana, "Leo", "hijo/a", birth_date=ADULT)
    connect_users(leo, ana, leo_p)
    return ana, leo, leo_p, client.get("/api/people", headers=leo).json()[0]


def test_tus_recuerdos_solo_trae_los_autorizados():
    ana, leo, leo_p, ana_p = pair("recuerdos")
    eva_p = add_person(ana, "Eva", "amistad")
    extra = register("Extra", "extra.recuerdos@x.com")
    save(ana, "Con Leo", [leo_p])
    save(ana, "Con Leo y Eva", [leo_p, eva_p], kind="photo")
    save(ana, "Con Eva", [eva_p])
    save(ana, "Solo Ana")
    save(leo, "De Leo para Ana", [ana_p])
    save(leo, "Solo Leo")
    save(extra, "De otra cuenta")

    # Cada cuenta: lo suyo y lo que le etiquetaron estando conectada. Nada más.
    assert titles(ana) == {"Con Leo", "Con Leo y Eva", "Con Eva", "Solo Ana", "De Leo para Ana"}
    assert titles(leo) == {"Con Leo", "Con Leo y Eva", "De Leo para Ana", "Solo Leo"}
    assert titles(extra) == {"De otra cuenta"}

    # "Tus conexiones" no mezcla lo privado; "Solo para mí" es solo lo privado de quien mira
    assert titles(ana, "&tagged=true") == {"Con Leo", "Con Leo y Eva", "Con Eva", "De Leo para Ana"}
    assert titles(leo, "&tagged=true") == {"Con Leo", "Con Leo y Eva", "De Leo para Ana"}
    assert titles(ana, "&untagged=true") == {"Solo Ana"} and titles(leo, "&untagged=true") == {"Solo Leo"}

    # Por persona y por tipo, combinados
    assert titles(ana, f"&person_id={leo_p['id']}") == {"Con Leo", "Con Leo y Eva", "De Leo para Ana"}
    assert titles(ana, f"&person_id={leo_p['id']}&kind=photo") == {"Con Leo y Eva"}
    assert titles(leo, "&tagged=true&kind=photo") == {"Con Leo y Eva"}
    # La ficha de otra cuenta no sirve para mirar en su cofre
    for h in (leo, extra):
        assert client.get(f"/api/memories?person_id={eva_p['id']}", headers=h).status_code == 404

    # El contador de "Tus personas" cuenta lo mismo que enseña el cofre
    count = {p["name"]: p["memory_count"] for p in client.get("/api/people", headers=ana).json()}
    assert count == {"Leo": 3, "Eva": 2}
    assert client.get(f"/api/people/{ana_p['id']}", headers=leo).json()["memory_count"] == 3

    # Al desconectar, deja de verse al momento en los dos sentidos
    assert client.post(f"/api/people/{leo_p['id']}/unlink", headers=ana).status_code == 200
    assert titles(leo) == {"De Leo para Ana", "Solo Leo"}
    assert "De Leo para Ana" not in titles(ana)
    assert client.get(f"/api/people/{leo_p['id']}", headers=ana).json()["memory_count"] == 2


def test_idea_sin_cofre_es_siempre_privada_hasta_asignarle_uno():
    ana, leo, leo_p, ana_p = pair("idea.sin.cofre")
    eva_p = add_person(ana, "Eva", "amistad")
    r = client.post("/api/ideas", headers=ana, json={"text": "Aún no sé para quién", "question": "¿Qué deseas?"})
    assert r.status_code == 201, r.text
    idea = r.json()
    url = f"/api/ideas/{idea['id']}"
    assert idea["person"] is None and idea["shared"] is False and idea["mine"]
    otra = client.post("/api/ideas", headers=ana, json={"text": "Para Leo", "person_id": leo_p["id"]}).json()

    def nobody_else_sees_it():
        assert client.get(url, headers=leo).status_code == 404
        for method, path, body in (("patch", url, {"text": "x"}), ("patch", url, {"person_id": ana_p["id"]}),
                                   ("post", f"{url}/share", None), ("post", f"{url}/unshare", None),
                                   ("post", f"{url}/converted", {"kind": "memory", "id": 1}), ("delete", url, None)):
            assert client.request(method, path, headers=leo, json=body).status_code == 404, (method, path)
        assert client.get("/api/ideas", headers=leo).json() == []
        assert client.get("/api/ideas?no_person=true", headers=leo).json() == []
        assert client.get(f"/api/people/{ana_p['id']}/ideas", headers=leo).json() == []
        assert client.get("/api/notifications", headers=leo).json()["items"] == []

    nobody_else_sees_it()
    assert client.get(url).status_code == 401
    # En mi lista sí, con su filtro; en los cofres no
    ids = lambda q: [i["id"] for i in client.get(f"/api/ideas{q}", headers=ana).json()]  # noqa: E731
    assert ids("") == [otra["id"], idea["id"]]
    assert ids("?no_person=true") == [idea["id"]] and ids(f"?person_id={leo_p['id']}") == [otra["id"]]
    assert client.get(f"/api/people/{leo_p['id']}/ideas", headers=ana).json() == []

    # No se puede compartir, y el intento no deja rastro
    r = client.post(f"{url}/share", headers=ana)
    assert r.status_code == 409 and "cofre" in r.json()["detail"]
    assert client.get(url, headers=ana).json()["shared"] is False
    nobody_else_sees_it()

    # Editarla sin mandar el cofre no se lo pone ni se lo quita. En un cofre ajeno, 404
    assert client.patch(url, headers=ana, json={"text": "Ya casi lo sé"}).json()["person"] is None
    assert client.patch(url, headers=ana, json={"person_id": ana_p["id"]}).status_code == 404

    # Asignarle el cofre de Leo no la comparte: sigue siendo privada hasta que Ana quiera
    r = client.patch(url, headers=ana, json={"person_id": leo_p["id"]})
    assert r.status_code == 200 and r.json()["person"]["name"] == "Leo" and r.json()["shared"] is False
    assert r.json()["text"] == "Ya casi lo sé"
    nobody_else_sees_it()

    r = client.post(f"{url}/share", headers=ana)
    assert r.status_code == 200 and r.json()["shared"] is True
    assert client.get(url, headers=leo).json()["text"] == "Ya casi lo sé"
    assert [i["id"] for i in client.get(f"/api/people/{ana_p['id']}/ideas", headers=leo).json()] == [idea["id"]]
    assert client.get("/api/notifications", headers=leo).json()["unread"] == 0   # leída al abrirla

    # Compartida no cambia de cofre (ni se queda sin él): primero hay que dejar de compartirla
    for other in (eva_p["id"], None):
        assert client.patch(url, headers=ana, json={"person_id": other}).status_code == 409
    assert client.patch(url, headers=ana, json={"person_id": leo_p["id"], "text": "Igual"}).status_code == 200
    assert client.post(f"{url}/unshare", headers=ana).status_code == 200
    assert client.patch(url, headers=ana, json={"person_id": None}).json()["person"] is None
    nobody_else_sees_it()


def test_idea_sin_cofre_convertida_y_cuenta_borrada():
    ana = register("Ana Convierte", "ana.sin.cofre@x.com")
    leo_p = add_person(ana, "Leo", "hijo/a")
    key = _upload(ana, "audio", "audio/mp4", b"\x00\x00\x00 ftypM4A voz")
    idea = client.post("/api/ideas", headers=ana, json={"audio_key": key, "audio_duration": 5}).json()
    r = client.post("/api/memories", headers=ana, data={
        "kind": "audio", "title": "Voz", "person_ids": str(leo_p["id"]), "idea_audio": str(idea["id"])})
    assert r.status_code == 201 and r.json()["media_url"].startswith(key + "?")
    r = client.post(f"/api/ideas/{idea['id']}/converted", headers=ana, json={"kind": "memory", "id": r.json()["id"]})
    assert r.status_code == 200 and r.json()["person"] is None and r.json()["shared"] is False
    # Borrar a una persona no toca las ideas sin cofre; borrar la cuenta sí
    assert client.delete(f"/api/people/{leo_p['id']}", headers=ana).status_code == 204
    assert client.get(f"/api/ideas/{idea['id']}", headers=ana).status_code == 200
    assert client.delete("/api/me", headers=ana).status_code == 204
    from app.database import SessionLocal
    from app.models import Idea
    with SessionLocal() as db:
        assert db.get(Idea, idea["id"]) is None


def test_la_base_de_datos_anterior_admite_ideas_sin_cofre(tmp_path, monkeypatch):
    """Una base de datos de antes (ideas.person_id obligatorio) se actualiza sola al arrancar, sin perder ideas."""
    from app import database
    engine = create_engine(f"sqlite:///{tmp_path}/vieja.db")
    monkeypatch.setattr(database, "engine", engine)
    column = database.Base.metadata.tables["ideas"].c.person_id
    monkeypatch.setattr(column, "nullable", False)
    database.ensure_schema()
    before = database._fingerprint()
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO ideas (id, author_id, person_id, text, created_at, updated_at)"
                          " VALUES (7, 1, 3, 'De antes', '2026-01-01', '2026-01-01')"))
    monkeypatch.undo()
    monkeypatch.setattr(database, "engine", engine)

    assert database._fingerprint() != before   # si no, el despliegue no se enteraría del cambio
    database.ensure_schema()
    with engine.begin() as conn:
        assert {c["name"]: c["nullable"] for c in inspect(conn).get_columns("ideas")}["person_id"] is True
        assert conn.execute(text("SELECT person_id, text FROM ideas WHERE id = 7")).one() == (3, "De antes")
        conn.execute(text("INSERT INTO ideas (id, author_id, text, created_at, updated_at)"
                          " VALUES (8, 1, 'Sin cofre', '2026-01-01', '2026-01-01')"))
        assert "ideas__old" not in inspect(conn).get_table_names()
        # Los avisos siguen apuntando a "ideas", no a la tabla vieja
        assert "ideas" in {fk["referred_table"] for fk in inspect(conn).get_foreign_keys("notifications")}
        assert {"ix_ideas_person_id", "ix_ideas_author_id"} <= {i["name"] for i in inspect(conn).get_indexes("ideas")}
    engine.dispose()


def test_zona_horaria_de_la_capsula(monkeypatch):
    from app.models import TimeCapsule
    from app.routers import capsules as cap
    mails = []
    monkeypatch.setattr(cap, "send_email", lambda to, subject, title, lines, **k: mails.append(" ".join(lines)) or True)
    ana, leo, leo_p, _ = pair("zona")
    base = {"title": "Para Leo", "message": "Hola", "person_id": leo_p["id"]}

    # Sin zona, o con una que no existe, no se guarda (antes se suponía Madrid)
    assert client.post("/api/capsules", headers=ana, json={**base, "open_at": "2099-12-10T09:00:00+01:00"}).status_code == 422
    for tz in ("", "Marte/Base", "../etc/passwd"):
        assert client.post("/api/capsules", headers=ana,
                           json={**base, "open_at": "2099-12-10T09:00:00+01:00", "timezone": tz}).status_code == 422, tz

    # Las 9:00 de Madrid (invierno, +01:00) son las 8:00 UTC: se guarda el instante, no la hora escrita
    r = client.post("/api/capsules", headers=ana, json={
        **base, "open_at": "2099-12-10T09:00:00+01:00", "timezone": "Europe/Madrid"})
    assert r.status_code == 201, r.text
    c = r.json()
    assert datetime.fromisoformat(c["open_at"]) == datetime(2099, 12, 10, 8, tzinfo=timezone.utc)
    assert c["timezone"] == "Europe/Madrid"
    # Al editar el borrador se puede cambiar de zona
    r = client.put(f"/api/capsules/{c['id']}", headers=ana, json={
        **base, "open_at": "2099-07-10T09:00:00-04:00", "timezone": "America/New_York"})
    assert datetime.fromisoformat(r.json()["open_at"]) == datetime(2099, 7, 10, 13, tzinfo=timezone.utc)
    assert r.json()["timezone"] == "America/New_York"

    assert client.post(f"/api/capsules/{c['id']}/seal", headers=ana).status_code == 200
    assert "10 de julio de 2099 a las 09:00, hora de Nueva York" in mails[-1]
    got = client.get(f"/api/capsules/{c['id']}", headers=leo).json()   # la destinataria recibe el mismo instante y la zona
    assert got["locked"] and got["timezone"] == "America/New_York"
    assert datetime.fromisoformat(got["open_at"]) == datetime(2099, 7, 10, 13, tzinfo=timezone.utc)
    # Sellada: ni la fecha ni la zona se pueden tocar
    assert client.put(f"/api/capsules/{c['id']}", headers=ana, json={
        **base, "open_at": "2099-07-10T09:00:00Z", "timezone": "Europe/Madrid"}).status_code == 409

    # Se abre en ese instante exacto: un segundo antes sigue cerrada
    sealed = TimeCapsule(open_at=datetime(2099, 7, 10, 13), sealed_at=datetime(2026, 1, 1))
    for second, status in ((datetime(2099, 7, 10, 12, 59, 59), "sealed"), (datetime(2099, 7, 10, 13), "open")):
        monkeypatch.setattr(cap, "utcnow", lambda s=second: s.replace(tzinfo=timezone.utc))
        assert cap.status_of(sealed) == status


@pytest.mark.parametrize("tz, name", [
    ("Europe/Madrid", "hora de Madrid"), ("America/Mexico_City", "hora de Ciudad de México"),
    ("America/Argentina/Buenos_Aires", "hora de Buenos Aires"), ("UTC", "hora UTC"), ("Etc/UTC", "hora UTC")])
def test_nombre_de_la_zona(tz, name):
    from app.routers.capsules import zone_name
    assert zone_name(tz) == name


def test_limite_de_personas_preparado(monkeypatch):
    from app import plan
    h = register("Plan", "plan.personas@x.com")
    for i in range(3):   # hoy no hay límite
        add_person(h, f"Persona {i}", "amistad")
    monkeypatch.setattr(plan, "PEOPLE_LIMIT", 3)
    r = client.post("/api/people", headers=h, json={"name": "Una más", "relation": "amistad"})
    assert r.status_code == 403 and "3 personas" in r.json()["detail"]
