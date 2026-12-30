"""Flujo del MVP: registro → perfil → personas → recuerdos etiquetados → cofre → reacciones/comentarios → privacidad."""
import json
import os
import tempfile

_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["UPLOAD_DIR"] = f"{_tmp}/uploads"
os.environ["GEOCODING"] = "false"   # sin red en los tests: el mapa se prueba con un geocode falso

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.i18n import say  # noqa: E402

client = TestClient(app)
PW = "Secreta123"
ADULT = "1990-05-17"


def register(name, email):
    r = client.post("/api/auth/register", json={
        "full_name": name, "email": email, "password": PW, "birth_date": ADULT, "accept_terms": True})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_validaciones_de_registro_y_login():
    r = client.post("/api/auth/register", json={
        "full_name": "Ana", "email": "no-es-correo", "password": PW, "birth_date": ADULT, "accept_terms": True})
    assert r.status_code == 422 and r.json()["detail"] == "Ingresa un correo electrónico válido."

    r = client.post("/api/auth/register", json={
        "full_name": "Ana", "email": "ana@x.com", "password": "corta", "birth_date": ADULT, "accept_terms": True})
    assert r.status_code == 422 and "un número" in r.json()["detail"]

    r = client.post("/api/auth/register", json={
        "full_name": "Ana", "email": "ana@x.com", "password": PW, "birth_date": ADULT, "accept_terms": False})
    assert r.json()["detail"] == "Debes aceptar los términos y condiciones."

    register("Ana", "ana@x.com")
    assert client.post("/api/auth/register", json={
        "full_name": "Ana", "email": "ANA@x.com", "password": PW, "birth_date": ADULT, "accept_terms": True}).status_code == 409
    assert client.post("/api/auth/login", json={"email": "ana@x.com", "password": "Mala1234"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "Ana@X.com", "password": PW}).status_code == 200


def path(url):
    """La ruta de un archivo sin la firma: "/uploads/u1/a.jpg?exp=…&sig=…" → "/uploads/u1/a.jpg"."""
    return url and url.split("?")[0]


def add_person(h, name, relation, **extra):
    r = client.post("/api/people", headers=h, json={"name": name, "relation": relation, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def save(h, title, people=(), kind="text", **extra):
    data = {"kind": kind, "title": title, **extra}
    if kind == "text":
        data.setdefault("description", "Una nota")
    if people:
        data["person_ids"] = ",".join(str(p["id"]) for p in people)
    files = {"file": ("a.jpg", b"\xff\xd8\xff fake", "image/jpeg")} if kind == "photo" else None
    r = client.post("/api/memories", headers=h, data=data, files=files)
    assert r.status_code == 201, r.text
    return r.json()


def test_personas_recuerdos_y_cofre():
    felix = register("Felix", "felix@x.com")
    allison = add_person(felix, "Allison", "hijo/a", birth_date="2025-03-14")
    sofia = add_person(felix, "Sofía", "pareja", special_date="2016-10-14", special_label="Aniversario")
    assert allison["is_linked"] is False and allison["memory_count"] == 0

    # Recuerdo rápido sin etiquetar, y otros etiquetados
    solo = save(felix, "Solo para mí")
    assert solo["people"] == []
    pasos = save(felix, "Sus primeros pasos", [allison], kind="photo", happened_on="2026-10-18")
    assert pasos["media_url"].startswith("/uploads/u") and pasos["people"][0]["name"] == "Allison"
    cena = save(felix, "Cena los tres", [allison, sofia])

    # El cofre de Allison: solo lo etiquetado con ella
    cofre = client.get(f"/api/memories?person_id={allison['id']}", headers=felix).json()
    assert {m["title"] for m in cofre} == {"Sus primeros pasos", "Cena los tres"}
    assert client.get(f"/api/people/{allison['id']}", headers=felix).json()["memory_count"] == 2
    assert [m["title"] for m in client.get("/api/memories?untagged=true", headers=felix).json()] == ["Solo para mí"]
    assert len(client.get("/api/memories?kind=photo", headers=felix).json()) == 1

    # Re-etiquetar al editar
    r = client.put(f"/api/memories/{solo['id']}", headers=felix,
                   json={"title": "Ahora con Sofía", "description": "nota", "person_ids": [sofia["id"]]})
    assert r.status_code == 200 and [p["name"] for p in r.json()["people"]] == ["Sofía"]

    # Reacciones y comentarios
    r = client.put(f"/api/memories/{pasos['id']}/reaction", headers=felix, json={"emoji": "❤️"})
    assert r.json()["reactions"] == {"❤️": 1} and r.json()["my_reaction"] == "❤️"
    r = client.post(f"/api/memories/{pasos['id']}/comments", headers=felix, json={"body": "¡Qué momento!"})
    assert r.status_code == 201 and r.json()["comments"][0]["author_name"] == "Felix"

    # Borrar una persona no borra sus recuerdos: solo la etiqueta
    assert client.delete(f"/api/people/{sofia['id']}", headers=felix).status_code == 204
    r = client.get(f"/api/memories/{cena['id']}", headers=felix).json()
    assert [p["name"] for p in r["people"]] == ["Allison"]


def test_relacion_personalizada():
    h = register("Rosa", "rosa@example.com")
    p = add_person(h, "Dani", "otro", relation_label="  mejor amigo ")
    assert p["relation"] == "otro" and p["relation_label"] == "mejor amigo"
    # Si deja de ser "otro", el texto libre se borra
    r = client.put(f"/api/people/{p['id']}", headers=h, json={"name": "Dani", "relation": "amistad", "relation_label": "primo"})
    assert r.status_code == 200, r.text
    assert r.json()["relation_label"] is None
    m = save(h, "Cumple", people=[add_person(h, "Leo", "otro", relation_label="primo")])
    assert m["people"][0]["relation_label"] == "primo"


def test_privacidad():
    felix = register("Félix P", "felixp@x.com")
    otro = register("Otro", "otro@x.com")
    allison = add_person(felix, "Allison", "hijo/a")
    m = save(felix, "Privado", [allison], kind="photo")

    # Otro usuario no ve nada (404: ni siquiera sabe que existe)
    assert client.get(f"/api/memories/{m['id']}", headers=otro).status_code == 404
    assert client.get(f"/api/people/{allison['id']}", headers=otro).status_code == 404
    assert client.get("/api/memories", headers=otro).json() == []
    assert client.put(f"/api/memories/{m['id']}/reaction", headers=otro, json={"emoji": "😀"}).status_code == 404
    # No puede etiquetar a personas de otra lista
    r = client.post("/api/memories", headers=otro,
                    data={"kind": "text", "title": "x", "description": "y", "person_ids": str(allison["id"])})
    assert r.status_code == 422
    # Formato de archivo no permitido
    r = client.post("/api/memories", headers=felix, data={"kind": "photo", "title": "x"},
                    files={"file": ("a.exe", b"MZ", "application/x-msdownload")})
    assert r.status_code == 422


def test_eliminar_cuenta():
    a = register("Ana", "a@x.com")
    p = add_person(a, "Beto", "amistad")
    save(a, "hola", [p])
    assert client.delete("/api/me", headers=a).status_code == 204
    assert client.get("/api/me", headers=a).status_code == 401


def test_perfil_y_foto():
    h = register("Erwin", "erwin@x.com")
    r = client.patch("/api/me", headers=h, json={
        "full_name": "Erwin González", "bio": "Me encanta guardar momentos", "birth_date": "1990-05-20"})
    assert r.status_code == 200 and r.json()["bio"] == "Me encanta guardar momentos"
    assert r.json()["birth_date"] == "1990-05-20"

    r = client.post("/api/me/avatar", headers=h, files={"file": ("yo.png", b"\x89PNG\r\n\x1a\n fake", "image/png")})
    assert r.status_code == 200 and r.json()["avatar_url"].startswith("/uploads/u")
    assert client.delete("/api/me/avatar", headers=h).json()["avatar_url"] is None
    r = client.patch("/api/me", headers=h, json={"full_name": "Erwin", "bio": "x" * 200})
    assert r.status_code == 422


def test_conectar_y_abrir_cofre():
    """Félix guarda recuerdos para su hija Allison; años después Allison crea su cuenta,
    busca a su padre, le envía la solicitud y, al aceptarla Félix, se abre su cofre."""
    felix = register("Félix Flores", "felix.flores@x.com")
    r = client.patch("/api/me", headers=felix, json={"full_name": "Félix Flores", "username": "@FelixFlores"})
    assert r.status_code == 200 and r.json()["username"] == "felixflores"

    allison_p = add_person(felix, "Allison", "hijo/a", birth_date=ADULT)
    sofia_p = add_person(felix, "Sofía", "pareja")
    pasos = save(felix, "Sus primeros pasos", [allison_p])
    save(felix, "Cena con Sofía", [sofia_p])
    save(felix, "Solo mío")

    allison = register("Allison Flores", "allison@x.com")
    otro = register("Otra Persona", "otra@x.com")

    # @usuario duplicado
    assert client.patch("/api/me", headers=otro, json={"full_name": "Otra", "username": "felixflores"}).status_code == 409
    assert client.patch("/api/me", headers=otro, json={"full_name": "Otra", "username": "a b"}).status_code == 422

    # Búsqueda exacta por @usuario o correo
    found = client.get("/api/connect/lookup?q=@felixflores", headers=allison).json()
    assert found["full_name"] == "Félix Flores"
    assert client.get("/api/connect/lookup?q=felix.flores@x.com", headers=allison).json()["id"] == found["id"]
    assert client.get("/api/connect/lookup?q=flores", headers=allison).status_code == 404   # sin búsquedas parciales

    # Antes de conectar, Allison no ve nada
    assert client.get("/api/memories", headers=allison).json() == []

    req = client.post("/api/connect/requests", headers=allison,
                      json={"to_user_id": found["id"], "relation": "padre/madre"})
    assert req.status_code == 201
    req = req.json()
    # Duplicada
    assert client.post("/api/connect/requests", headers=allison,
                       json={"to_user_id": found["id"], "relation": "padre/madre"}).status_code == 409

    inbox = client.get("/api/connect/requests", headers=felix).json()
    assert [r["from_user"]["full_name"] for r in inbox["incoming"]] == ["Allison Flores"]
    # Otro no puede aceptarla
    assert client.post(f"/api/connect/requests/{req['id']}/accept", headers=otro,
                       json={"relation": "hijo/a"}).status_code == 404

    # Félix acepta y la vincula con la Allison que ya tenía guardada
    r = client.post(f"/api/connect/requests/{req['id']}/accept", headers=felix,
                    json={"relation": "hijo/a", "person_id": allison_p["id"]})
    assert r.status_code == 200 and r.json()["shared_count"] == 1
    assert client.get(f"/api/people/{allison_p['id']}", headers=felix).json()["is_linked"] is True

    # El cofre se abre: Allison ve SOLO lo etiquetado con ella
    titles = [m["title"] for m in client.get("/api/memories", headers=allison).json()]
    assert titles == ["Sus primeros pasos"]
    assert client.get(f"/api/memories/{pasos['id']}", headers=allison).json()["can_edit"] is False

    pending_reveal = client.get("/api/connect/requests", headers=allison).json()["opened"]
    assert len(pending_reveal) == 1
    reveal = client.get(f"/api/connect/opened/{req['id']}", headers=allison).json()
    assert reveal["shared_count"] == 1
    assert client.get("/api/connect/requests", headers=allison).json()["opened"] == []

    # Allison tiene a Félix en su lista, ya conectado, y su cofre muestra lo compartido
    her_people = client.get("/api/people", headers=allison).json()
    assert her_people[0]["name"] == "Félix Flores" and her_people[0]["relation"] == "padre/madre"
    assert her_people[0]["is_linked"] is True
    chest = client.get(f"/api/memories?person_id={reveal['person_id']}", headers=allison).json()
    assert [m["title"] for m in chest] == ["Sus primeros pasos"]

    # Puede reaccionar y comentar lo que le compartieron
    assert client.put(f"/api/memories/{pasos['id']}/reaction", headers=allison, json={"emoji": "❤️"}).status_code == 200
    assert client.post(f"/api/memories/{pasos['id']}/comments", headers=allison, json={"body": "Gracias papá"}).status_code == 201
    # Pero no editarlo ni borrarlo
    assert client.delete(f"/api/memories/{pasos['id']}", headers=allison).status_code == 403

    # Lo que Allison guarda con su padre también lo ve Félix
    save(allison, "Mi graduación", [her_people[0]])
    felix_chest = client.get(f"/api/memories?person_id={allison_p['id']}", headers=felix).json()
    assert {m["title"] for m in felix_chest} == {"Sus primeros pasos", "Mi graduación"}

    # Ya conectados: no se puede volver a pedir
    assert client.post("/api/connect/requests", headers=allison,
                       json={"to_user_id": found["id"], "relation": "padre/madre"}).status_code == 409

    # Desconectar revoca el acceso en los dos sentidos
    assert client.post(f"/api/people/{allison_p['id']}/unlink", headers=felix).json()["is_linked"] is False
    assert client.get(f"/api/memories/{pasos['id']}", headers=allison).status_code == 404
    assert [m["title"] for m in client.get("/api/memories", headers=allison).json()] == ["Mi graduación"]


def test_apodo_visible_al_conectar():
    erwin = register("Erwin González", "erwin@example.com")
    client.patch("/api/me", headers=erwin, json={"full_name": "Erwin González", "username": "erwin_g"})
    primo = register("Luis Pérez", "luis@example.com")
    client.patch("/api/me", headers=primo, json={"full_name": "Luis Pérez", "username": "luis_p"})
    luis = add_person(erwin, "Luis", "otro", relation_label="primo", nickname=" el Orejón ", nickname_emoji="😂")
    assert luis["nickname"] == "el Orejón" and luis["nickname_emoji"] == "😂"
    # Sin apodo no se guarda el emoji
    otro = add_person(erwin, "Ana", "amistad", nickname_emoji="😂")
    assert otro["nickname_emoji"] is None
    # Antes de conectar, Luis no ve nada
    erwin_id = client.get("/api/connect/lookup", headers=primo, params={"q": "@erwin_g"}).json()["id"]
    req = client.post("/api/connect/requests", headers=primo, json={"to_user_id": erwin_id, "relation": "familia"}).json()
    r = client.post(f"/api/connect/requests/{req['id']}/accept", headers=erwin,
                    json={"relation": "otro", "person_id": luis["id"]})
    assert r.status_code == 200, r.text
    seen = client.get(f"/api/connect/opened/{req['id']}", headers=primo).json()["seen_as"]
    assert seen["name"] == "Erwin González" and seen["nickname"] == "el Orejón" and seen["relation_label"] == "primo"
    erwin_for_luis = [p for p in client.get("/api/people", headers=primo).json() if p["is_linked"]][0]
    detail = client.get(f"/api/people/{erwin_for_luis['id']}", headers=primo).json()
    assert detail["seen_as"]["nickname_emoji"] == "😂"
    # El apodo que Erwin puso no aparece en la lista de Luis como si fuera suyo
    assert erwin_for_luis["nickname"] is None


def test_familia_en_el_perfil():
    a = register("Erwin Familia", "erwinfam@example.com")
    r = client.patch("/api/me", headers=a, json={
        "full_name": "Erwin Familia", "username": "erwin_fam", "relationship_status": "relacion",
        "partner_name": " Anabel ", "family": {"parents": ["Rosa", " José "], "siblings": [], "children": []}})
    assert r.status_code == 200, r.text
    me = r.json()
    assert me["partner_name"] == "Anabel"
    assert me["family"]["parents"] == [{"name": "Rosa", "person_id": None}, {"name": "José", "person_id": None}]
    # La bienvenida no envía la familia: no se borra
    r = client.patch("/api/me", headers=a, json={"full_name": "Erwin Familia", "username": "erwin_fam"})
    assert r.json()["partner_name"] == "Anabel"
    # Soltero/a no guarda pareja
    r = client.patch("/api/me", headers=a, json={"full_name": "Erwin Familia", "relationship_status": "soltero", "partner_name": "X"})
    assert r.json()["partner_name"] is None
    client.patch("/api/me", headers=a, json={"full_name": "Erwin Familia", "relationship_status": "casado", "partner_name": "Anabel"})
    assert client.patch("/api/me", headers=a, json={"full_name": "E F", "relationship_status": "otro"}).status_code == 422
    # Solo lo ve quien está conectado
    b = register("Ana Familia", "anafam@example.com")
    p = add_person(b, "Erwin", "amistad")
    assert client.get(f"/api/people/{p['id']}", headers=b).json()["about"] is None
    eid = client.get("/api/connect/lookup", headers=b, params={"q": "@erwin_fam"}).json()["id"]
    req = client.post("/api/connect/requests", headers=b, json={"to_user_id": eid, "relation": "amistad", "person_id": p["id"]}).json()
    client.post(f"/api/connect/requests/{req['id']}/accept", headers=a, json={"relation": "amistad"})
    about = client.get(f"/api/people/{p['id']}", headers=b).json()["about"]
    assert about["relationship_status"] == "casado" and about["partner"]["name"] == "Anabel"
    assert [m["name"] for m in about["family"]["parents"]] == ["Rosa", "José"]
    assert "email" not in about
    assert about["username"] == "erwin_fam" and about["full_name"] == "Erwin Familia"


def _connect(a, a_user, b, relation="familia"):
    """b envía la solicitud a a (por @usuario) y a la acepta."""
    aid = client.get("/api/connect/lookup", headers=b, params={"q": f"@{a_user}"}).json()["id"]
    req = client.post("/api/connect/requests", headers=b, json={"to_user_id": aid, "relation": relation}).json()
    assert client.post(f"/api/connect/requests/{req['id']}/accept", headers=a, json={"relation": relation}).status_code == 200


def test_familia_enlazada_a_cofres():
    erwin = register("Erwin Enlace", "erwinenl@example.com")
    client.patch("/api/me", headers=erwin, json={"full_name": "Erwin Enlace", "username": "erwin_enl"})
    anabel = register("Anabel Enlace", "anabelenl@example.com")
    client.patch("/api/me", headers=anabel, json={"full_name": "Anabel Enlace", "username": "anabel_enl"})
    luis = register("Luis Enlace", "luisenl@example.com")
    client.patch("/api/me", headers=luis, json={"full_name": "Luis Enlace", "username": "luis_enl"})
    ajena = add_person(luis, "Otra", "amistad")
    # Erwin conecta con Anabel y con Luis; Luis también conecta con Anabel
    _connect(erwin, "erwin_enl", anabel, "pareja")
    _connect(erwin, "erwin_enl", luis)
    _connect(anabel, "anabel_enl", luis, "amistad")
    ana_in_erwin = [p for p in client.get("/api/people", headers=erwin).json() if p["name"] == "Anabel Enlace"][0]
    rosa = add_person(erwin, "Rosa", "padre/madre")
    r = client.patch("/api/me", headers=erwin, json={
        "full_name": "Erwin Enlace", "relationship_status": "relacion",
        "partner_name": "Anabel", "partner_person_id": ana_in_erwin["id"],
        "family": {"parents": [{"name": "Rosa", "person_id": rosa["id"]}, "José"],
                   "siblings": [{"name": "Truco", "person_id": ajena["id"]}]}})
    assert r.status_code == 200, r.text
    me = r.json()
    assert me["partner_person_id"] == ana_in_erwin["id"]
    assert me["family"]["siblings"][0]["person_id"] is None   # no se puede enlazar un cofre ajeno
    # Luis ve a Erwin: Anabel enlaza a SU cofre de Anabel; Rosa (sin cuenta) no enlaza
    erwin_in_luis = [p for p in client.get("/api/people", headers=luis).json() if p["name"] == "Erwin Enlace"][0]
    about = client.get(f"/api/people/{erwin_in_luis['id']}", headers=luis).json()["about"]
    ana_in_luis = [p for p in client.get("/api/people", headers=luis).json() if p["name"] == "Anabel Enlace"][0]
    assert about["partner"] == {"name": "Anabel", "person_id": ana_in_luis["id"], "is_you": False}
    assert about["family"]["parents"][0] == {"name": "Rosa", "person_id": None, "is_you": False}
    # Anabel ve a Erwin: la pareja es ella
    erwin_in_ana = [p for p in client.get("/api/people", headers=anabel).json() if p["name"] == "Erwin Enlace"][0]
    assert client.get(f"/api/people/{erwin_in_ana['id']}", headers=anabel).json()["about"]["partner"]["is_you"] is True


def test_avisos_al_etiquetar_y_comentar(monkeypatch):
    sent = []
    monkeypatch.setattr("app.routers.notifications.send_email", lambda to, subject, *a, **k: sent.append((to, subject)) or True)
    felix = register("Félix Aviso", "felixav@example.com")
    client.patch("/api/me", headers=felix, json={"full_name": "Félix Aviso", "username": "felix_av"})
    erwin = register("Erwin Aviso", "erwinav@example.com")
    client.patch("/api/me", headers=erwin, json={"full_name": "Erwin Aviso", "username": "erwin_av"})
    _connect(felix, "felix_av", erwin, "amistad")
    erwin_in_felix = [p for p in client.get("/api/people", headers=felix).json() if p["name"] == "Erwin Aviso"][0]
    sin_cuenta = add_person(felix, "Bebé", "hijo/a")
    m = save(felix, "Asado del domingo", people=[erwin_in_felix, sin_cuenta])
    # Erwin recibe aviso y correo; nadie más
    n = client.get("/api/notifications", headers=erwin).json()
    assert n["unread"] == 1 and n["items"][0]["kind"] == "memory_tag"
    assert n["items"][0]["actor_name"] == "Félix Aviso" and n["items"][0]["memory_title"] == "Asado del domingo"
    assert sent == [("erwinav@example.com", "Félix Aviso guardó un recuerdo contigo")]
    assert client.get("/api/notifications", headers=felix).json()["unread"] == 0
    # Volver a guardar el recuerdo sin etiquetas nuevas no repite el aviso
    client.put(f"/api/memories/{m['id']}", headers=felix, json={"title": "Asado", "person_ids": [erwin_in_felix["id"]]})
    assert client.get("/api/notifications", headers=erwin).json()["unread"] == 1 and len(sent) == 1
    # Abrir el recuerdo lo marca como leído
    client.get(f"/api/memories/{m['id']}", headers=erwin)
    assert client.get("/api/notifications", headers=erwin).json()["unread"] == 0
    # Erwin comenta: Félix recibe aviso (sin correo)
    client.post(f"/api/memories/{m['id']}/comments", headers=erwin, json={"body": "¡Qué día!"})
    nf = client.get("/api/notifications", headers=felix).json()
    assert nf["unread"] == 1 and nf["items"][0]["kind"] == "comment" and len(sent) == 1
    client.post("/api/notifications/read", headers=felix)
    assert client.get("/api/notifications", headers=felix).json()["unread"] == 0
    # Si Félix borra el recuerdo, el aviso desaparece
    client.delete(f"/api/memories/{m['id']}", headers=felix)
    assert client.get("/api/notifications", headers=erwin).json()["items"] == []


def test_avisos_en_el_movil(monkeypatch):
    import app.push as push
    from pywebpush import WebPushException

    sent = []
    gone = set()

    class Resp:
        status_code = 410

    def fake_webpush(info, data, **kw):
        if info["endpoint"] in gone:
            raise WebPushException("Gone", response=Resp())
        sent.append((info["endpoint"], __import__("json").loads(data)))

    monkeypatch.setattr(push, "webpush", fake_webpush)
    monkeypatch.setattr("app.routers.notifications.send_email", lambda *a, **k: True)
    ana = register("Ana Push", "anapush@example.com")
    client.patch("/api/me", headers=ana, json={"full_name": "Ana Push", "username": "ana_push"})
    leo = register("Leo Push", "leopush@example.com")
    client.patch("/api/me", headers=leo, json={"full_name": "Leo Push", "username": "leo_push"})
    key = client.get("/api/push/key", headers=leo).json()["public_key"]
    assert len(key) > 80 and client.get("/api/push/key", headers=ana).json()["public_key"] == key
    sub = {"endpoint": "https://push.example/leo-movil", "keys": {"p256dh": "BPk", "auth": "xyz"}}
    assert client.post("/api/push/subscribe", headers=leo, json=sub).status_code == 204
    _connect(ana, "ana_push", leo, "amistad")     # Leo envía la solicitud; al aceptarla Ana, Leo recibe aviso
    assert sent[-1][1]["title"].startswith("¡Ana aceptó tu solicitud")
    leo_in_ana = [p for p in client.get("/api/people", headers=ana).json() if p["name"] == "Leo Push"][0]
    m = save(ana, "Playa", people=[leo_in_ana], kind="photo")
    assert sent[-1] == ("https://push.example/leo-movil",
                        {"title": "Ana guardó una foto contigo", "body": "«Playa»", "url": f"/recuerdo/{m['id']}",
                         "tag": f"memory-{m['id']}"})
    # Un móvil que ya no existe se borra solo
    gone.add(sub["endpoint"])
    client.post(f"/api/memories/{m['id']}/comments", headers=ana, json={"body": "¡Qué día!"})
    from app.database import SessionLocal
    from app.models import PushSubscription
    with SessionLocal() as db:
        assert db.query(PushSubscription).filter_by(endpoint=sub["endpoint"]).count() == 0
    # Darse de baja
    client.post("/api/push/subscribe", headers=leo, json=sub)
    assert client.post("/api/push/unsubscribe", headers=leo, json={"endpoint": sub["endpoint"]}).status_code == 204



def test_edad_en_los_recuerdos():
    """birth_date viaja en `people` para calcular la edad, pero solo al autor o a la propia persona."""
    ana = register("Ana Edad", "anaedad@example.com")
    client.patch("/api/me", headers=ana, json={"full_name": "Ana Edad", "username": "ana_edad"})
    leo = register("Leo Edad", "leoedad@example.com")
    _connect(ana, "ana_edad", leo, "amistad")
    leo_in_ana = [p for p in client.get("/api/people", headers=ana).json() if p["name"] == "Leo Edad"][0]
    client.put(f"/api/people/{leo_in_ana['id']}", headers=ana,
               json={"name": "Leo Edad", "relation": "amistad", "birth_date": "1990-05-04"})
    sobri = add_person(ana, "Allison", "familia", birth_date="2023-02-10")
    m = save(ana, "Primer día de playa", people=[leo_in_ana, sobri], happened_on="2024-05-10")
    mine = next(x for x in client.get("/api/memories", headers=ana).json() if x["id"] == m["id"])
    assert {p["name"]: p["birth_date"] for p in mine["people"]} == {"Leo Edad": "1990-05-04", "Allison": "2023-02-10"}
    # Leo ve su propio cumpleaños, pero no el de Allison
    theirs = next(x for x in client.get("/api/memories", headers=leo).json() if x["id"] == m["id"])
    assert {p["name"]: p["birth_date"] for p in theirs["people"]} == {"Leo Edad": "1990-05-04", "Allison": None}

def test_rechazar_y_cancelar_solicitud():
    a = register("Ana Uno", "ana1@x.com")
    b = register("Beto Dos", "beto2@x.com")
    client.patch("/api/me", headers=b, json={"full_name": "Beto Dos", "username": "beto2"})
    bid = client.get("/api/connect/lookup?q=@beto2", headers=a).json()["id"]
    assert client.post("/api/connect/requests", headers=a, json={"to_user_id": bid, "relation": "yo"}).status_code == 422
    r1 = client.post("/api/connect/requests", headers=a, json={"to_user_id": bid, "relation": "amistad"}).json()
    assert client.delete(f"/api/connect/requests/{r1['id']}", headers=a).status_code == 204
    r2 = client.post("/api/connect/requests", headers=a, json={"to_user_id": bid, "relation": "amistad"}).json()
    assert client.post(f"/api/connect/requests/{r2['id']}/reject", headers=b).status_code == 204
    assert client.get("/api/connect/requests", headers=b).json()["incoming"] == []
    assert client.get("/api/people", headers=a).json() == []



def test_solicitud_con_mensaje():
    a = register("Mara Mensaje", "mara@x.com")
    b = register("Nico Nota", "nico@x.com")
    client.patch("/api/me", headers=b, json={"full_name": "Nico Nota", "username": "niconota"})
    bid = client.get("/api/connect/lookup?q=@niconota", headers=a).json()["id"]
    largo = {"to_user_id": bid, "relation": "amistad", "message": "x" * 121}
    assert client.post("/api/connect/requests", headers=a, json=largo).status_code == 422
    r = client.post("/api/connect/requests", headers=a, json={
        "to_user_id": bid, "relation": "amistad", "message": "   ¡Por fin te encuentro! 💛  "})
    assert r.status_code == 201, r.text
    assert r.json()["message"] == "¡Por fin te encuentro! 💛"
    visto = client.get(f"/api/connect/requests/{r.json()['id']}", headers=b).json()
    assert visto["message"] == "¡Por fin te encuentro! 💛"
    assert client.get("/api/connect/requests", headers=b).json()["incoming"][0]["message"] == "¡Por fin te encuentro! 💛"
    # Solo espacios = sin mensaje
    client.delete(f"/api/connect/requests/{r.json()['id']}", headers=a)
    r2 = client.post("/api/connect/requests", headers=a, json={"to_user_id": bid, "relation": "amistad", "message": "   "})
    assert r2.json()["message"] is None

# ---------- Cápsula del tiempo ----------
def connect_users(a, b, b_person_for_a, relation_a_says="padre/madre", relation_b_says="hijo/a"):
    """`b` (que creó b_person_for_a en su lista) acepta la solicitud de `a`."""
    b_id = client.get("/api/me", headers=b).json()["id"]
    req = client.post("/api/connect/requests", headers=a, json={"to_user_id": b_id, "relation": relation_a_says}).json()
    r = client.post(f"/api/connect/requests/{req['id']}/accept", headers=b,
                    json={"relation": relation_b_says, "person_id": b_person_for_a["id"]})
    assert r.status_code == 200, r.text


def open_now(capsule_id):
    from datetime import datetime, timedelta, timezone

    from app.database import SessionLocal
    from app.models import TimeCapsule
    with SessionLocal() as db:
        db.get(TimeCapsule, capsule_id).open_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()


def future(days=30):
    from datetime import datetime, timedelta, timezone
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def test_capsula_del_tiempo(monkeypatch):
    from app.routers import capsules as cap_router
    mails = []
    monkeypatch.setattr(cap_router, "send_email", lambda to, subject, *a, **k: mails.append((to, subject)) or True)

    mama = register("Marta Ruiz", "marta@x.com")
    hijo_p = add_person(mama, "Leo", "hijo/a", birth_date=ADULT)
    otra_p = add_person(mama, "Vecina", "amistad")
    leo = register("Leo Ruiz", "leo@x.com")
    extra = register("Extraño", "extrano@x.com")

    # Validaciones al crear
    base = {"title": "Para tus 18", "person_id": hijo_p["id"], "timezone": "Europe/Madrid"}
    assert client.post("/api/capsules", headers=mama, json={**base, "open_at": "2020-01-01T10:00:00+01:00"}).status_code == 422
    assert client.post("/api/capsules", headers=mama, json={**base, "open_at": "2099-01-01T10:00:00"}).status_code == 422
    assert client.post("/api/capsules", headers=mama, json={**base, "open_at": future(), "timezone": "Marte/Base"}).status_code == 422
    assert client.post("/api/capsules", headers=leo, json={**base, "open_at": future()}).status_code == 404  # persona ajena

    r = client.post("/api/capsules", headers=mama, json={**base, "open_at": future()})
    assert r.status_code == 201 and r.json()["status"] == "draft"
    cid = r.json()["id"]

    # Vacía no se puede sellar
    assert client.post(f"/api/capsules/{cid}/seal", headers=mama).status_code == 422

    # Archivos (uno por petición)
    r = client.post(f"/api/capsules/{cid}/items", headers=mama, data={"kind": "photo"},
                    files={"file": ("a.jpg", b"\xff\xd8\xff fake", "image/jpeg")})
    assert r.status_code == 201, r.text
    item_id = r.json()["items"][0]["id"]
    r = client.post(f"/api/capsules/{cid}/items", headers=mama, data={"kind": "audio"},
                    files={"file": ("b.mp3", b"ID3 fake", "audio/mpeg")})
    assert r.json()["item_counts"] == {"photo": 1, "audio": 1}
    assert client.delete(f"/api/capsules/{cid}/items/{item_id}", headers=mama).json()["item_counts"] == {"audio": 1}

    r = client.put(f"/api/capsules/{cid}", headers=mama, json={**base, "message": "Te quiero mucho", "open_at": future()})
    assert r.status_code == 200 and r.json()["message"] == "Te quiero mucho"

    # Sellar sin destinataria conectada: no hay correo
    r = client.post(f"/api/capsules/{cid}/seal", headers=mama)
    assert r.status_code == 200 and r.json()["status"] == "sealed" and mails == []
    # Sellada: ya no se puede editar
    assert client.put(f"/api/capsules/{cid}", headers=mama, json={**base, "open_at": future()}).status_code == 409
    assert client.post(f"/api/capsules/{cid}/items", headers=mama, data={"kind": "photo"},
                       files={"file": ("c.jpg", b"x", "image/jpeg")}).status_code == 409

    # Antes de conectar, Leo no la ve; un extraño nunca
    assert client.get(f"/api/capsules/{cid}", headers=leo).status_code == 404
    assert client.get("/api/capsules", headers=leo).json()["received"] == []

    connect_users(leo, mama, hijo_p)

    # Conectado pero aún cerrada: ve que existe, no el contenido
    r = client.get(f"/api/capsules/{cid}", headers=leo).json()
    assert r["locked"] is True and r["message"] is None and r["items"] == [] and r["person"] is None
    assert r["item_counts"] == {"audio": 1} and r["author_name"] == "Marta Ruiz"
    assert client.get(f"/api/capsules/{cid}", headers=extra).status_code == 404
    assert client.put(f"/api/capsules/{cid}/reaction", headers=leo, json={"emoji": "❤️"}).status_code == 409
    assert client.post(f"/api/capsules/{cid}/comments", headers=leo, json={"body": "hola"}).status_code == 409
    assert client.delete(f"/api/capsules/{cid}", headers=leo).status_code == 403

    # Una segunda cápsula ya conectada: al sellar, correo a Leo
    c2 = client.post("/api/capsules", headers=mama, json={**base, "title": "Navidad", "message": "🎄", "open_at": future(60)}).json()
    client.post(f"/api/capsules/{c2['id']}/seal", headers=mama)
    assert mails == [("leo@x.com", "Marta Ruiz te dejó una cápsula del tiempo")]
    # Un borrador no aparece a Leo
    client.post("/api/capsules", headers=mama, json={**base, "title": "Borrador", "open_at": future()})
    assert [c["title"] for c in client.get("/api/capsules", headers=leo).json()["received"]] == ["Para tus 18", "Navidad"]
    assert len(client.get("/api/capsules", headers=mama).json()["sent"]) == 3

    # Llega el día
    open_now(cid)
    r = client.get(f"/api/capsules/{cid}", headers=leo).json()
    assert r["status"] == "open" and r["locked"] is False and r["message"] == "Te quiero mucho" and len(r["items"]) == 1
    r = client.put(f"/api/capsules/{cid}/reaction", headers=leo, json={"emoji": "😢"})
    assert r.status_code == 200 and r.json()["my_reaction"] == "😢"
    r = client.post(f"/api/capsules/{cid}/comments", headers=leo, json={"body": "Gracias, mamá"})
    assert r.status_code == 201 and r.json()["comments"][0]["author_name"] == "Leo Ruiz"
    assert client.get(f"/api/capsules/{cid}", headers=mama).json()["reactions"] == {"😢": 1}

    # Aviso diario: solo una vez por cápsula
    mails.clear()
    r = client.get("/api/cron/capsules").json()
    assert (r["pending"], r["sent"]) == (1, 1) and "on_this_day" in r
    assert mails == [("leo@x.com", "¡Tu cápsula del tiempo ya se puede abrir! 🎉")]
    r = client.get("/api/cron/capsules").json()
    assert (r["pending"], r["sent"]) == (0, 0)

    # Borrar a la persona: la cápsula queda sin destinataria (Leo deja de verla), no se borra
    tmp = client.post("/api/capsules", headers=mama, json={**base, "person_id": otra_p["id"], "open_at": future()}).json()
    assert client.delete(f"/api/people/{otra_p['id']}", headers=mama).status_code == 204
    r = client.get(f"/api/capsules/{tmp['id']}", headers=mama).json()
    assert r["person"] is None
    assert client.post(f"/api/capsules/{tmp['id']}/seal", headers=mama).status_code == 422

    # Borrar la cápsula
    assert client.delete(f"/api/capsules/{c2['id']}", headers=mama).status_code == 204
    assert client.get(f"/api/capsules/{c2['id']}", headers=leo).status_code == 404

    # Eliminar la cuenta de Marta borra sus cápsulas
    assert client.delete("/api/me", headers=mama).status_code == 204
    assert client.get("/api/capsules", headers=leo).json()["received"] == []


def test_reacciones_nuevas_en_capsulas(monkeypatch):
    """La vista de la cápsula usa las seis reacciones de la app (😍, 👏…); las antiguas se siguen aceptando."""
    from app.routers import capsules as cap_router
    monkeypatch.setattr(cap_router, "send_email", lambda *a, **k: True)
    ana = register("Ana Gil", "ana.reacciones@x.com")
    hija_p = add_person(ana, "Sol", "hijo/a", birth_date=ADULT)
    sol = register("Sol Gil", "sol.reacciones@x.com")
    connect_users(sol, ana, hija_p)
    cap = client.post("/api/capsules", headers=ana, json={
        "title": "Para Sol", "message": "Hola", "person_id": hija_p["id"], "open_at": future(), "timezone": "Europe/Madrid"}).json()
    assert client.post(f"/api/capsules/{cap['id']}/seal", headers=ana).status_code == 200
    open_now(cap["id"])
    url = f"/api/capsules/{cap['id']}/reaction"

    r = client.put(url, headers=sol, json={"emoji": "😍"})
    assert r.status_code == 200 and r.json()["my_reaction"] == "😍" and r.json()["reactions"] == {"😍": 1}
    r = client.put(url, headers=ana, json={"emoji": "👏"})
    assert r.status_code == 200 and r.json()["reactions"] == {"😍": 1, "👏": 1}
    # Cambiar de reacción sustituye la anterior
    r = client.put(url, headers=sol, json={"emoji": "👏"})
    assert r.json()["reactions"] == {"👏": 2}
    # Las seis de la app y las dos antiguas valen; cualquier otra no
    for e in ["❤️", "😍", "😂", "🥰", "😮", "👏", "😀", "😢"]:
        assert client.put(url, headers=sol, json={"emoji": e}).status_code == 200, e
    assert client.put(url, headers=sol, json={"emoji": "🔥"}).status_code == 422
    assert client.get(f"/api/capsules/{cap['id']}", headers=ana).json()["reactions"] == {"😢": 1, "👏": 1}


def test_cron_con_secreto(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "cron_secret", "s3creto")
    assert client.get("/api/cron/capsules").status_code == 401
    assert client.get("/api/cron/capsules", headers={"Authorization": "Bearer s3creto"}).status_code == 200


# ---------- Un día como hoy ----------
def _years_back(d, n):
    """El mismo día y mes de hace n años (el 29 de febrero pasa al 28 si ese año no es bisiesto)."""
    try:
        return d.replace(year=d.year - n)
    except ValueError:
        return d.replace(year=d.year - n, day=28)


def test_un_dia_como_hoy():
    from datetime import timedelta
    from app.on_this_day import utc_today
    from app.database import SessionLocal
    from app.models import Memory

    hoy = utc_today()
    eva = register("Eva Hoy", "evahoy@example.com")
    otro = register("Otro Hoy", "otrohoy@example.com")
    hace2 = save(eva, "Primer día de playa", happened_on=_years_back(hoy, 2).isoformat())
    save(eva, "Hoy mismo", happened_on=hoy.isoformat())
    save(eva, "Otro día", happened_on=_years_back(hoy - timedelta(days=3), 2).isoformat())
    save(otro, "No es mío", happened_on=_years_back(hoy, 2).isoformat())
    sin_fecha = save(eva, "Sin fecha")  # cuenta el día en que se guardó: lo movemos a hace 3 años
    with SessionLocal() as db:
        m = db.get(Memory, sin_fecha["id"])
        m.created_at = m.created_at.replace(year=_years_back(hoy, 3).year, month=_years_back(hoy, 3).month,
                                            day=_years_back(hoy, 3).day)
        db.commit()

    r = client.get("/api/memories/on-this-day", headers=eva)
    assert r.status_code == 200, r.text
    assert [m["title"] for m in r.json()] == ["Sin fecha", "Primer día de playa"]  # del más antiguo al más reciente
    assert r.json()[1]["id"] == hace2["id"] and r.json()[1]["people"] == []
    # La fecha local del móvil se acepta con ±1 día; si no, se usa la del servidor
    assert [m["title"] for m in client.get(f"/api/memories/on-this-day?today={hoy.isoformat()}", headers=eva).json()]         == ["Sin fecha", "Primer día de playa"]
    lejos = (hoy + timedelta(days=10)).isoformat()
    assert len(client.get(f"/api/memories/on-this-day?today={lejos}", headers=eva).json()) == 2
    manana = (hoy + timedelta(days=1)).isoformat()
    assert client.get(f"/api/memories/on-this-day?today={manana}", headers=eva).json() == []
    assert client.get("/api/memories/on-this-day", headers=otro).json()[0]["title"] == "No es mío"


def test_aviso_un_dia_como_hoy(monkeypatch):
    from datetime import date
    import app.push as push
    from app.database import SessionLocal
    from app.on_this_day import notify_on_this_day

    sent = []
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: sent.append((info["endpoint"], __import__("json").loads(data))))
    flo = register("Flo Hitos", "flohoy@example.com")
    sub = {"endpoint": "https://push.example/flo-movil", "keys": {"p256dh": "BPk", "auth": "xyz"}}
    assert client.post("/api/push/subscribe", headers=flo, json=sub).status_code == 204
    save(flo, "Bisiesto", happened_on="2024-02-29")
    save(flo, "Nieve", happened_on="2025-02-28")
    save(flo, "Marzo", happened_on="2025-03-01")
    # 28 de febrero de 2027 (no bisiesto): también salen los del 29 de febrero
    with SessionLocal() as db:
        assert notify_on_this_day(db, today=date(2027, 2, 28)) == 1
    assert sent == [("https://push.example/flo-movil", {
        "title": "Un día como hoy 💛", "body": "Hace 3 años: «Bisiesto» y 1 recuerdo más", "url": "/calendario",
        "tag": "on-this-day-2027-02-28"})]
    # Un solo recuerdo, sin "y N más"; nada si no hay ninguno
    sent.clear()
    with SessionLocal() as db:
        assert notify_on_this_day(db, today=date(2026, 3, 1)) == 1
        assert notify_on_this_day(db, today=date(2026, 7, 15)) == 0
    assert [s[1]["body"] for s in sent] == ["Hace 1 año: «Marzo»"]
    # En un año bisiesto, el 28 de febrero no incluye los del 29
    sent.clear()
    with SessionLocal() as db:
        notify_on_this_day(db, today=date(2028, 2, 28))
    assert sent[0][1]["body"] == "Hace 3 años: «Nieve»"
    # Va dentro de la tarea diaria, y un fallo ahí no rompe lo de las cápsulas
    def boom(db):
        raise RuntimeError("fallo")
    monkeypatch.setattr("app.routers.capsules.notify_on_this_day", boom)
    r = client.get("/api/cron/capsules")
    assert r.status_code == 200 and r.json()["on_this_day"] == 0
    client.post("/api/push/unsubscribe", headers=flo, json={"endpoint": sub["endpoint"]})


# ---------- Hitos ----------
def test_hitos():
    gus = register("Gus Hitos", "gushitos@example.com")
    m = save(gus, "Sus primeros pasos", milestone="  Primeros pasos  ")
    assert m["milestone"] == "Primeros pasos"
    assert client.get("/api/memories", headers=gus).json()[0]["milestone"] == "Primeros pasos"
    base = {"title": "Sus primeros pasos", "description": "Una nota", "person_ids": []}
    # Editar sin enviar el hito no lo toca
    r = client.put(f"/api/memories/{m['id']}", headers=gus, json=base)
    assert r.status_code == 200 and r.json()["milestone"] == "Primeros pasos"
    r = client.put(f"/api/memories/{m['id']}", headers=gus, json={**base, "milestone": "Primera palabra"})
    assert r.json()["milestone"] == "Primera palabra"
    r = client.put(f"/api/memories/{m['id']}", headers=gus, json={**base, "milestone": None})
    assert r.json()["milestone"] is None
    r = client.put(f"/api/memories/{m['id']}", headers=gus, json={**base, "milestone": "   "})
    assert r.json()["milestone"] is None
    assert client.put(f"/api/memories/{m['id']}", headers=gus, json={**base, "milestone": "x" * 41}).status_code == 422
    r = client.post("/api/memories", headers=gus, data={"kind": "text", "title": "Largo", "description": "a", "milestone": "x" * 41})
    assert r.status_code == 422
    assert save(gus, "Sin hito", milestone="")["milestone"] is None
    assert save(gus, "Justo 40", milestone="y" * 40)["milestone"] == "y" * 40


# ---------- Archivos privados (R2) ----------
R2_FAKE = {"r2_account_id": "cuentaprueba", "r2_access_key_id": "AKIAPRUEBA", "r2_secret_access_key": "secreto/prueba+123",
           "r2_bucket": "rehomi-prueba"}


def _r2_on(monkeypatch):
    from app.config import settings
    for k, v in R2_FAKE.items():
        monkeypatch.setattr(settings, k, v)
    assert settings.uses_r2


def test_sign_media_sin_r2_deja_las_urls():
    from app.r2 import sign_media
    for v in (None, "", "https://x.public.blob.vercel-storage.com/rehomi/u1/a.jpg"):
        assert sign_media(v) == v


def test_sign_media_con_r2(monkeypatch):
    from datetime import datetime, timezone
    from urllib.parse import parse_qs, urlparse
    from app import r2
    _r2_on(monkeypatch)
    a = r2.signed_get("u1/2026/11/foto.jpg", now=datetime(2026, 11, 12, 10, 5, tzinfo=timezone.utc))
    b = r2.signed_get("u1/2026/11/foto.jpg", now=datetime(2026, 11, 12, 10, 55, tzinfo=timezone.utc))
    c = r2.signed_get("u1/2026/11/foto.jpg", now=datetime(2026, 11, 12, 11, 1, tzinfo=timezone.utc))
    assert a == b != c                      # la misma URL durante toda la hora (caché del navegador)
    q = parse_qs(urlparse(a).query)
    assert urlparse(a).netloc == "cuentaprueba.r2.cloudflarestorage.com" and urlparse(a).path == "/rehomi-prueba/u1/2026/11/foto.jpg"
    assert q["X-Amz-Date"] == ["20261112T100000Z"] and int(q["X-Amz-Expires"][0]) >= 21600 + 3600 - 1
    assert len(q["X-Amz-Signature"][0]) == 64
    assert r2.sign_media("r2:u1/2026/11/foto.jpg").startswith("https://cuentaprueba.r2.cloudflarestorage.com/")
    assert r2.sign_media("/uploads/u1/a.jpg").startswith("/uploads/u1/a.jpg?exp=")


def test_firma_identica_a_botocore(monkeypatch):
    """Nuestra firma SigV4 da exactamente la misma URL que botocore (solo en desarrollo) para la misma hora."""
    import pytest
    botocore = pytest.importorskip("botocore", reason="pip install -r requirements-dev.txt")
    import botocore.auth
    from botocore.config import Config
    from botocore.session import Session
    from datetime import datetime, timezone
    from urllib.parse import parse_qsl, urlparse
    from app import r2
    _r2_on(monkeypatch)
    frozen = datetime(2026, 11, 12, 9, 30, 15)
    monkeypatch.setattr(botocore.auth, "get_current_datetime", lambda: frozen)
    client = Session().create_client(
        "s3", region_name="auto", endpoint_url="https://cuentaprueba.r2.cloudflarestorage.com",
        aws_access_key_id=R2_FAKE["r2_access_key_id"], aws_secret_access_key=R2_FAKE["r2_secret_access_key"],
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))

    def parts(url):
        u = urlparse(url)
        return u.netloc, u.path, sorted(parse_qsl(u.query))

    now = frozen.replace(tzinfo=timezone.utc)
    for key in ("u12/2026/11/ab12cd34.jpg", "u3/2026/01/nombre con espacios+ñ~(1).mov"):
        for method, op, extra, headers in [
                ("GET", "get_object", {}, None),
                ("HEAD", "head_object", {}, None),
                ("PUT", "put_object", {"ContentType": "video/mp4"}, {"content-type": "video/mp4"})]:
            theirs = client.generate_presigned_url(op, Params={"Bucket": "rehomi-prueba", "Key": key, **extra}, ExpiresIn=900)
            mine = r2.presign(method, key, 900, now=now, headers=headers)
            assert parts(mine) == parts(theirs), (method, key)


# ---------- Subida directa ----------
def _upload(h, kind, content_type, data):
    """Flujo del móvil: pedir la subida, hacer PUT y devolver la clave."""
    r = client.post("/api/uploads", headers=h, json={"kind": kind, "content_type": content_type, "size": len(data)})
    assert r.status_code == 200, r.text
    up = r.json()
    assert up["upload_url"].startswith("/api/uploads/local/") and up["headers"] == {"Content-Type": content_type}
    put = client.put(up["upload_url"], content=data, headers=up["headers"])
    assert put.status_code == 200, put.text
    assert put.json()["key"] == up["key"]
    return up["key"]


def test_subida_directa_sin_r2():
    from pathlib import Path
    from app.config import settings
    ana = register("Ana Sube", "anasube@example.com")
    me = client.get("/api/me", headers=ana).json()
    key = _upload(ana, "photo", "image/jpeg", b"\xff\xd8\xff foto")
    assert key.startswith(f"/uploads/u{me['id']}/") and key.endswith(".jpg")
    assert (Path(settings.upload_dir) / key.removeprefix("/uploads/")).read_bytes() == b"\xff\xd8\xff foto"
    r = client.post("/api/memories", headers=ana, data={"kind": "photo", "title": "Subida directa", "media_key": key})
    assert r.status_code == 201, r.text
    assert path(r.json()["media_url"]) == key
    assert client.get(r.json()["media_url"]).content == b"\xff\xd8\xff foto"  # se sirve desde /uploads en local
    assert client.get(key).status_code == 404                                 # y solo con el enlace firmado

    # Video y audio
    vkey = _upload(ana, "video", "video/mp4", b"\x00\x00\x00\x18ftypmp42")
    assert client.post("/api/memories", headers=ana, data={"kind": "video", "title": "V", "media_key": vkey}).status_code == 201
    akey = _upload(ana, "audio", "audio/webm", b"\x1aE\xdf\xa3")
    assert client.post("/api/memories", headers=ana, data={"kind": "audio", "title": "A", "media_key": akey}).status_code == 201
    # Un audio no vale como foto
    assert client.post("/api/memories", headers=ana, data={"kind": "photo", "title": "X", "media_key": akey}).status_code == 422

    # Avatar, foto de persona, archivo y portada de cápsula
    k = _upload(ana, "photo", "image/png", b"\x89PNG\r\n\x1a\n avatar")
    assert client.post("/api/me/avatar", headers=ana, data={"media_key": k}).json()["avatar_url"].startswith(k + "?")
    p = add_person(ana, "Bea", "amistad")
    k = _upload(ana, "photo", "image/png", b"\x89PNG\r\n\x1a\n bea")
    assert client.post(f"/api/people/{p['id']}/photo", headers=ana, data={"media_key": k}).json()["photo_url"].startswith(k + "?")
    cid = client.post("/api/capsules", headers=ana, json={"title": "Cápsula", "person_id": p["id"],
                                                         "timezone": "Europe/Madrid", "open_at": future()}).json()["id"]
    k = _upload(ana, "audio", "audio/ogg", b"OggS audio")
    r = client.post(f"/api/capsules/{cid}/items", headers=ana, data={"kind": "audio", "media_key": k})
    assert r.status_code == 201 and path(r.json()["items"][0]["media_url"]) == k
    k = _upload(ana, "photo", "image/webp", b"RIFF\x00\x00\x00\x00WEBP portada")
    assert client.post(f"/api/capsules/{cid}/cover", headers=ana, data={"media_key": k}).json()["cover_url"].startswith(k + "?")

    # El camino antiguo (archivo en el formulario) sigue funcionando
    old = save(ana, "Por formulario", kind="photo")
    assert old["media_url"].startswith(f"/uploads/u{me['id']}/")


def test_subida_directa_errores():
    ana = register("Ana Errores", "anaerr@example.com")
    leo = register("Leo Errores", "leoerr@example.com")
    key = _upload(ana, "photo", "image/jpeg", b"\xff\xd8\xff de ana")
    # Una clave de otra persona: 403
    r = client.post("/api/memories", headers=leo, data={"kind": "photo", "title": "Ajena", "media_key": key})
    assert r.status_code == 403
    assert client.post("/api/me/avatar", headers=leo, data={"media_key": key}).status_code == 403
    me_leo = client.get("/api/me", headers=leo).json()["id"]
    for bad in (f"/uploads/u{me_leo}/../u1/x.jpg", f"/uploads/u{me_leo}/2026/11/no-existe.jpg"):
        assert client.post("/api/memories", headers=leo, data={"kind": "photo", "title": "X", "media_key": bad}).status_code == 422
    # Video de más de 300 MB: se rechaza al pedir la subida
    r = client.post("/api/uploads", headers=ana, json={"kind": "video", "content_type": "video/mp4", "size": 300 * 1024 * 1024 + 1})
    assert r.status_code == 413 and "300 MB" in r.json()["detail"]
    assert client.post("/api/uploads", headers=ana, json={"kind": "video", "content_type": "video/mp4",
                                                          "size": 300 * 1024 * 1024}).status_code == 200
    # Formato no permitido y sin sesión
    assert client.post("/api/uploads", headers=ana, json={"kind": "photo", "content_type": "application/pdf", "size": 10}).status_code == 422
    assert client.post("/api/uploads", json={"kind": "photo", "content_type": "image/jpeg", "size": 10}).status_code == 401
    # Token falso o de otro tipo, y tipo distinto al pedido
    up = client.post("/api/uploads", headers=ana, json={"kind": "photo", "content_type": "image/jpeg", "size": 5}).json()
    assert client.put(up["upload_url"] + "x", content=b"12345", headers={"Content-Type": "image/jpeg"}).status_code == 403
    login_token = ana["Authorization"].split()[1]
    assert client.put(f"/api/uploads/local/{login_token}", content=b"1", headers={"Content-Type": "image/jpeg"}).status_code == 403
    assert client.put(up["upload_url"], content=b"12345", headers={"Content-Type": "image/png"}).status_code == 422


def test_subida_en_vercel_sin_r2(monkeypatch):
    """Sin R2, en Vercel el máximo sigue siendo 4 MB (límite de Vercel), con un mensaje claro."""
    monkeypatch.setenv("VERCEL", "1")
    ana = register("Ana Vercel", "anavercel@example.com")
    r = client.post("/api/uploads", headers=ana, json={"kind": "video", "content_type": "video/mp4", "size": 5 * 1024 * 1024})
    assert r.status_code == 413 and r.json()["detail"] == "El archivo pesa 5.0 MB. Por ahora el máximo es 4 MB por archivo."
    assert client.post("/api/uploads", headers=ana, json={"kind": "photo", "content_type": "image/jpeg",
                                                          "size": 4 * 1024 * 1024}).status_code == 200


def test_subida_directa_con_r2(monkeypatch):
    from urllib.parse import parse_qs, urlparse
    from app import r2
    _r2_on(monkeypatch)
    monkeypatch.setenv("VERCEL", "1")  # con R2, el límite de Vercel ya no cuenta
    heads = {}
    monkeypatch.setattr(r2, "head", lambda path: heads.get(path))
    content = {"bytes": b"<html>no soy un video</html>"}
    monkeypatch.setattr(r2, "get_range", lambda path, at, n: content["bytes"][at:at + n])
    ana = register("Ana R2", "anar2@example.com")
    me = client.get("/api/me", headers=ana).json()["id"]
    r = client.post("/api/uploads", headers=ana, json={"kind": "video", "content_type": "video/mp4", "size": 200 * 1024 * 1024})
    assert r.status_code == 200, r.text
    up = r.json()
    assert up["key"].startswith(f"r2:u{me}/") and up["key"].endswith(".mp4")
    u = urlparse(up["upload_url"])
    q = parse_qs(u.query)
    assert u.netloc == "cuentaprueba.r2.cloudflarestorage.com" and u.path == f"/rehomi-prueba/{up['key'][3:]}"
    assert q["X-Amz-SignedHeaders"] == ["content-type;host"] and q["X-Amz-Expires"] == ["900"] and "X-Amz-Signature" in q

    data = {"kind": "video", "title": "Video grande", "media_key": up["key"]}
    assert client.post("/api/memories", headers=ana, data=data).status_code == 422          # aún no está subido
    heads[up["key"][3:]] = (301 * 1024 * 1024, "video/mp4")
    assert client.post("/api/memories", headers=ana, data=data).status_code == 413          # pesa más de lo permitido
    heads[up["key"][3:]] = (2048, "image/jpeg")
    assert client.post("/api/memories", headers=ana, data=data).status_code == 422          # no es un video
    heads[up["key"][3:]] = (200 * 1024 * 1024, "video/mp4")
    assert client.post("/api/memories", headers=ana, data=data).status_code == 422          # dice ser un video y no lo es
    content["bytes"] = b"\x00\x00\x00\x18ftypmp42"
    r = client.post("/api/memories", headers=ana, data=data)
    assert r.status_code == 201, r.text
    signed = r.json()["media_url"]
    assert signed.startswith(f"https://cuentaprueba.r2.cloudflarestorage.com/rehomi-prueba/u{me}/") and "X-Amz-Signature=" in signed
    from app.database import SessionLocal
    from app.models import Memory
    with SessionLocal() as db:
        assert db.get(Memory, r.json()["id"]).media_url == up["key"]   # en la base de datos, la clave
    # La clave de otra persona: 403
    assert client.post("/api/memories", headers=ana, data={**data, "media_key": "r2:u999999/2026/11/x.mp4"}).status_code == 403


def test_miniatura_de_los_videos():
    ana = register("Ana Poster", "anaposter@example.com")
    leo = register("Leo Poster", "leoposter@example.com")
    video = _upload(ana, "video", "video/mp4", b"\x00\x00\x00\x18ftypmp42")
    poster = _upload(ana, "photo", "image/jpeg", b"\xff\xd8\xff miniatura")
    r = client.post("/api/memories", headers=ana, data={"kind": "video", "title": "Con miniatura", "media_key": video,
                                                        "poster_key": poster})
    assert r.status_code == 201 and path(r.json()["poster_url"]) == poster
    assert client.get(f"/api/memories/{r.json()['id']}", headers=ana).json()["poster_url"].startswith(poster + "?")
    # Una miniatura que no vale (de otra persona) no impide guardar el video
    ajena = _upload(leo, "photo", "image/jpeg", b"\xff\xd8\xff de leo")
    video2 = _upload(ana, "video", "video/mp4", b"\x00\x00\x00\x18ftypmp42")
    r = client.post("/api/memories", headers=ana, data={"kind": "video", "title": "Sin miniatura", "media_key": video2,
                                                        "poster_key": ajena})
    assert r.status_code == 201 and r.json()["poster_url"] is None
    # En las cápsulas
    p = add_person(ana, "Pipo", "familia")
    cid = client.post("/api/capsules", headers=ana, json={"title": "Con video", "person_id": p["id"],
                                                         "timezone": "Europe/Madrid", "open_at": future()}).json()["id"]
    v = _upload(ana, "video", "video/webm", b"\x1aE\xdf\xa3 webm")
    pk = _upload(ana, "photo", "image/jpeg", b"\xff\xd8\xff mini")
    item = client.post(f"/api/capsules/{cid}/items", headers=ana, data={"kind": "video", "media_key": v, "poster_key": pk}).json()["items"][0]
    assert path(item["media_url"]) == v and path(item["poster_url"]) == pk


def test_script_migrar_a_r2(monkeypatch):
    import importlib.util
    from pathlib import Path
    from app import r2
    from app.database import SessionLocal, engine
    from app.models import Memory, Person, User

    spec = importlib.util.spec_from_file_location("migrar", Path(__file__).resolve().parents[1] / "scripts" / "migrar_a_r2.py")
    migrar = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migrar)
    _r2_on(monkeypatch)
    bucket, uploads = {}, []
    monkeypatch.setattr(r2, "head", lambda key: (len(bucket[key][0]), bucket[key][1]) if key in bucket else None)

    def fake_put(key, data, ct):
        uploads.append(key)
        bucket[key] = (data, ct)
    monkeypatch.setattr(r2, "put", fake_put)
    files = {"https://abc.public.blob.vercel-storage.com/rehomi/u1/foto-XyZ.jpg": (b"foto", "image/jpeg"),
             "https://abc.public.blob.vercel-storage.com/rehomi/u1/video-Q1.mp4": (b"video!", "video/mp4")}
    fetch = lambda url: files[url]  # noqa: E731

    ana = register("Ana Migra", "anamigra@example.com")
    foto, video = list(files)
    m = save(ana, "Antiguo", kind="photo")
    p = add_person(ana, "Copia", "familia")
    with SessionLocal() as db:
        db.get(Memory, m["id"]).media_url = video
        db.get(Person, p["id"]).photo_url = foto
        db.query(User).filter_by(email="anamigra@example.com").one().avatar_url = foto  # la misma URL en dos sitios
        db.commit()

    log = []
    s = migrar.migrate(engine, dry_run=True, fetch=fetch, out=log.append)
    assert (s["filas"], s["archivos"], uploads) == (3, 2, [])
    with SessionLocal() as db:
        assert db.get(Memory, m["id"]).media_url == video          # --dry-run no cambia nada

    s = migrar.migrate(engine, fetch=fetch, out=log.append)
    assert (s["subidos"], s["actualizadas"], s["errores"]) == (2, 3, 0)
    assert sorted(uploads) == ["migrado/rehomi/u1/foto-XyZ.jpg", "migrado/rehomi/u1/video-Q1.mp4"]
    assert bucket["migrado/rehomi/u1/video-Q1.mp4"] == (b"video!", "video/mp4")
    with SessionLocal() as db:
        assert db.get(Memory, m["id"]).media_url == "r2:migrado/rehomi/u1/video-Q1.mp4"
        assert db.get(Person, p["id"]).photo_url == "r2:migrado/rehomi/u1/foto-XyZ.jpg"
    assert client.get(f"/api/memories/{m['id']}", headers=ana).json()["media_url"].startswith(
        "https://cuentaprueba.r2.cloudflarestorage.com/rehomi-prueba/migrado/rehomi/u1/video-Q1.mp4?")

    # Otra vez: no hay nada que migrar ni se sube nada de nuevo
    s = migrar.migrate(engine, fetch=fetch, out=log.append)
    assert (s["filas"], s["subidos"]) == (0, 0) and len(uploads) == 2
    # Si se cortó a medias (archivo ya en R2 pero la base de datos sin cambiar), no lo vuelve a subir
    with SessionLocal() as db:
        db.get(Memory, m["id"]).media_url = video
        db.commit()
    s = migrar.migrate(engine, fetch=fetch, out=log.append)
    assert (s["ya_en_r2"], s["subidos"], s["actualizadas"]) == (1, 0, 1) and len(uploads) == 2


# ---------- Álbumes ----------
def _album_keys(h, n, kinds=None):
    out = []
    for i in range(n):
        kind = (kinds or ["photo"] * n)[i]
        if kind == "video":
            out.append({"key": _upload(h, "video", "video/mp4", b"\x00\x00\x00\x18ftypmp42" + bytes([i])), "kind": "video",
                        "poster_key": _upload(h, "photo", "image/jpeg", b"\xff\xd8\xff poster" + bytes([i]))})
        else:
            out.append({"key": _upload(h, "photo", "image/jpeg", b"\xff\xd8\xff foto" + bytes([i])), "kind": "photo"})
    return out


def test_album_crear_anadir_quitar_y_reordenar():
    import json
    ana = register("Ana Album", "anaalbum@example.com")
    leo = register("Leo Album", "leoalbum@example.com")
    keys = _album_keys(ana, 3, ["video", "photo", "photo"])
    r = client.post("/api/memories", headers=ana, data={"kind": "photo", "title": "Navidad", "media_keys": json.dumps(keys)})
    assert r.status_code == 201, r.text
    m = r.json()
    # La portada y el tipo son los del primer elemento (un video, con su miniatura)
    assert m["media_count"] == 3 and m["kind"] == "video"
    assert path(m["media_url"]) == keys[0]["key"] and path(m["poster_url"]) == keys[0]["poster_key"]
    d = client.get(f"/api/memories/{m['id']}", headers=ana).json()
    assert [path(x["url"]) for x in d["media"]] == [k["key"] for k in keys]
    assert [x["position"] for x in d["media"]] == [0, 1, 2] and d["media"][1]["poster_url"] is None
    assert client.get("/api/memories", headers=ana).json()[0]["media_count"] == 3

    # Añadir
    extra = _album_keys(ana, 1)
    r = client.post(f"/api/memories/{m['id']}/media", headers=ana, json={"items": extra})
    assert r.status_code == 201 and r.json()["media_count"] == 4 and path(r.json()["media"][-1]["url"]) == extra[0]["key"]
    ids = [x["id"] for x in r.json()["media"]]

    # Reordenar: la foto añadida pasa a ser la portada
    new_order = [ids[3], ids[0], ids[1], ids[2]]
    r = client.put(f"/api/memories/{m['id']}/media/order", headers=ana, json={"ids": new_order})
    assert r.status_code == 200 and [x["id"] for x in r.json()["media"]] == new_order
    assert path(r.json()["media_url"]) == extra[0]["key"] and r.json()["kind"] == "photo" and r.json()["poster_url"] is None
    assert client.put(f"/api/memories/{m['id']}/media/order", headers=ana, json={"ids": new_order[:2]}).status_code == 422

    # Quitar la portada: la siguiente (el video) pasa a ser la portada
    r = client.delete(f"/api/memories/{m['id']}/media/{ids[3]}", headers=ana)
    assert r.status_code == 200 and r.json()["media_count"] == 3
    assert r.json()["kind"] == "video" and path(r.json()["media_url"]) == keys[0]["key"] and path(r.json()["poster_url"]) == keys[0]["poster_key"]
    for mid in (ids[1], ids[2]):
        assert client.delete(f"/api/memories/{m['id']}/media/{mid}", headers=ana).status_code == 200
    # No se puede quitar el último
    assert client.delete(f"/api/memories/{m['id']}/media/{ids[0]}", headers=ana).status_code == 422

    # Solo el autor
    assert client.post(f"/api/memories/{m['id']}/media", headers=leo, json={"items": extra}).status_code == 404
    from app.database import SessionLocal
    from app.models import Memory
    with SessionLocal() as db:
        assert len(db.get(Memory, m["id"]).media) == 1


def test_album_limites_y_claves_ajenas():
    import json
    ana = register("Ana Limite", "analimite@example.com")
    leo = register("Leo Limite", "leolimite@example.com")
    # Más de 20 da 422 (no hace falta subirlos: se rechaza antes)
    many = [{"key": f"/uploads/x{i}.jpg", "kind": "photo"} for i in range(21)]
    r = client.post("/api/memories", headers=ana, data={"kind": "photo", "title": "Muchas", "media_keys": json.dumps(many)})
    assert r.status_code == 422 and "20" in r.json()["detail"]
    assert client.post("/api/memories", headers=ana, data={"kind": "photo", "title": "Mal", "media_keys": "no-json"}).status_code == 422
    # Una clave de otra persona: 403
    ajena = _album_keys(leo, 1)
    mias = _album_keys(ana, 1)
    r = client.post("/api/memories", headers=ana, data={"kind": "photo", "title": "Ajena", "media_keys": json.dumps(mias + ajena)})
    assert r.status_code == 403
    m = client.post("/api/memories", headers=ana, data={"kind": "photo", "title": "Mía", "media_keys": json.dumps(mias)}).json()
    assert client.post(f"/api/memories/{m['id']}/media", headers=ana, json={"items": ajena}).status_code == 403
    # Añadir hasta pasar de 20 da 422
    r = client.post(f"/api/memories/{m['id']}/media", headers=ana, json={"items": many[:20]})
    assert r.status_code == 422
    # Las notas no tienen álbum
    nota = save(ana, "Nota")
    assert nota["media_count"] == 0
    assert client.post(f"/api/memories/{nota['id']}/media", headers=ana, json={"items": mias}).status_code == 422


def test_album_recuerdo_antiguo():
    """Un recuerdo sin filas en memory_media (de antes de los álbumes) es un álbum de un elemento."""
    from app.database import SessionLocal
    from app.models import Memory
    ana = register("Ana Antigua", "anaantigua@example.com")
    me = client.get("/api/me", headers=ana).json()["id"]
    with SessionLocal() as db:
        old = Memory(author_id=me, kind="photo", title="Antiguo", media_url="/uploads/u1/viejo.jpg")
        db.add(old)
        db.commit()
        old_id = old.id
    d = client.get(f"/api/memories/{old_id}", headers=ana).json()
    assert d["media_count"] == 1 and [{**x, "url": path(x["url"])} for x in d["media"]] == [
        {"id": None, "kind": "photo", "url": "/uploads/u1/viejo.jpg", "poster_url": None, "position": 0}]
    # Al añadir, su foto se conserva como la primera
    r = client.post(f"/api/memories/{old_id}/media", headers=ana, json={"items": _album_keys(ana, 1)})
    assert r.status_code == 201, r.text
    assert path(r.json()["media"][0]["url"]) == "/uploads/u1/viejo.jpg" and r.json()["media_count"] == 2
    assert all(x["id"] for x in r.json()["media"])


# ---------- Reacciones nuevas y respuestas ----------
def test_reacciones_nuevas_y_antiguas():
    ana = register("Ana Reacciona", "anareacciona@example.com")
    m = save(ana, "Para reaccionar")
    for emoji in ("❤️", "😍", "😂", "🥰", "😮", "👏", "😀", "😢"):
        r = client.put(f"/api/memories/{m['id']}/reaction", headers=ana, json={"emoji": emoji})
        assert r.status_code == 200, (emoji, r.text)
        assert r.json()["my_reaction"] == emoji and r.json()["reactions"] == {emoji: 1}
    assert client.put(f"/api/memories/{m['id']}/reaction", headers=ana, json={"emoji": "🤡"}).status_code == 422


def test_respuestas_a_comentarios(monkeypatch):
    pushed = []
    monkeypatch.setattr("app.routers.notifications.send_email", lambda *a, **k: True)
    monkeypatch.setattr("app.routers.notifications.send_push", lambda db, ids, title, body, url="/", tag=None, later=None:
                        pushed.append((set(ids), say(title, "es"), say(body, "es"))) or 1)
    felix = register("Félix Responde", "felixresp@example.com")
    client.patch("/api/me", headers=felix, json={"full_name": "Félix Responde", "username": "felix_resp"})
    erwin = register("Erwin Responde", "erwinresp@example.com")
    client.patch("/api/me", headers=erwin, json={"full_name": "Erwin Responde", "username": "erwin_resp"})
    _connect(felix, "felix_resp", erwin, "amistad")
    erwin_p = [p for p in client.get("/api/people", headers=felix).json() if p["name"] == "Erwin Responde"][0]
    felix_id = client.get("/api/me", headers=felix).json()["id"]
    erwin_id = client.get("/api/me", headers=erwin).json()["id"]
    m = save(felix, "Playa", people=[erwin_p])
    otro = save(felix, "Otro recuerdo")

    # Félix comenta; Erwin responde: Félix recibe "respondió a tu comentario" (y no además "comentó")
    top = client.post(f"/api/memories/{m['id']}/comments", headers=felix, json={"body": "¡Qué linda!"}).json()["comments"][0]
    assert top["parent_id"] is None
    client.post("/api/notifications/read", headers=felix)
    pushed.clear()
    r = client.post(f"/api/memories/{m['id']}/comments", headers=erwin, json={"body": "¡Sí!", "parent_id": top["id"]})
    assert r.status_code == 201, r.text
    reply = [c for c in r.json()["comments"] if c["body"] == "¡Sí!"][0]
    assert reply["parent_id"] == top["id"]
    n = client.get("/api/notifications", headers=felix).json()
    assert n["unread"] == 1 and n["items"][0]["kind"] == "reply" and n["items"][0]["actor_name"] == "Erwin Responde"
    assert pushed == [({felix_id}, "Erwin respondió a tu comentario", "¡Sí!")]

    # Una respuesta a una respuesta queda en el nivel 1 (colgada del comentario principal)
    pushed.clear()
    r = client.post(f"/api/memories/{m['id']}/comments", headers=felix, json={"body": "Gracias", "parent_id": reply["id"]})
    assert r.status_code == 201
    assert [c for c in r.json()["comments"] if c["body"] == "Gracias"][0]["parent_id"] == top["id"]
    # Félix responde a su propio comentario: no se avisa a sí mismo; Erwin recibe el aviso normal de comentario
    assert pushed == [({erwin_id}, "Félix comentó en «Playa»", "Gracias")]
    assert all(i["kind"] != "reply" for i in client.get("/api/notifications", headers=erwin).json()["items"])

    # Un parent_id de otro recuerdo (o que no existe) da 422
    other_c = client.post(f"/api/memories/{otro['id']}/comments", headers=felix, json={"body": "x"}).json()["comments"][0]
    for bad in (other_c["id"], 999999):
        assert client.post(f"/api/memories/{m['id']}/comments", headers=felix,
                           json={"body": "y", "parent_id": bad}).status_code == 422

    # Borrar un comentario borra sus respuestas
    assert client.delete(f"/api/comments/{top['id']}", headers=felix).status_code == 204
    assert client.get(f"/api/memories/{m['id']}", headers=felix).json()["comments"] == []
    from app.database import SessionLocal
    from app.models import Comment
    with SessionLocal() as db:
        assert db.query(Comment).filter(Comment.memory_id == m["id"]).count() == 0
    # Y borrar el recuerdo con respuestas también funciona
    t2 = client.post(f"/api/memories/{m['id']}/comments", headers=felix, json={"body": "otra"}).json()["comments"][0]
    client.post(f"/api/memories/{m['id']}/comments", headers=erwin, json={"body": "resp", "parent_id": t2["id"]})
    assert client.delete(f"/api/memories/{m['id']}", headers=felix).status_code == 204


def test_audios_del_iphone():
    """M4A, MP3, WAV y notas de voz de WhatsApp (.opus) con los nombres de tipo que usa Safari en iPhone."""
    ana = register("Ana Audios", "anaaudios@example.com")
    p = add_person(ana, "Bea", "amistad")
    cid = client.post("/api/capsules", headers=ana, json={"title": "Voces", "person_id": p["id"],
                                                         "timezone": "Europe/Madrid", "open_at": future()}).json()["id"]
    casos = [("audio/x-m4a", "audio/mp4", ".m4a"), ("audio/m4a", "audio/mp4", ".m4a"), ("audio/mp3", "audio/mpeg", ".mp3"),
             ("audio/mpeg", "audio/mpeg", ".mp3"), ("audio/wav", "audio/wav", ".wav"), ("audio/x-wav", "audio/wav", ".wav"),
             ("audio/vnd.wave", "audio/wav", ".wav"), ("audio/opus", "audio/ogg", ".ogg"),
             ("audio/x-m4a; codecs=mp4a.40.2", "audio/mp4", ".m4a")]
    for pedido, guardado, ext in casos:
        data = {"audio/mp4": b"\x00\x00\x00 ftypM4A ", "audio/mpeg": b"ID3", "audio/ogg": b"OggS",
                "audio/wav": b"RIFF\x00\x00\x00\x00WAVE"}[guardado] + pedido.encode()
        r = client.post("/api/uploads", headers=ana, json={"kind": "audio", "content_type": pedido, "size": len(data)})
        assert r.status_code == 200, (pedido, r.text)
        up = r.json()
        assert up["headers"] == {"Content-Type": guardado} and up["key"].endswith(ext), (pedido, up)
        put = client.put(up["upload_url"], content=data, headers=up["headers"])
        assert put.status_code == 200, put.text
        r = client.post(f"/api/capsules/{cid}/items", headers=ana, data={"kind": "audio", "media_key": up["key"]})
        assert r.status_code == 201, (pedido, r.text)
        assert client.get(r.json()["items"][-1]["media_url"]).content == data  # se guarda el archivo original, sin convertir
        client.delete(f"/api/capsules/{cid}/items/{r.json()['items'][-1]['id']}", headers=ana)
    # Un tipo que no es audio sigue rechazándose
    r = client.post("/api/uploads", headers=ana, json={"kind": "audio", "content_type": "application/pdf", "size": 10})
    assert r.status_code == 422


def test_recibidas_traen_id_de_quien_las_creo(monkeypatch):
    """Las recibidas se agrupan por author_id: dos personas con el mismo nombre no se mezclan."""
    from app.routers import capsules as cap_router
    monkeypatch.setattr(cap_router, "send_email", lambda *a, **k: True)
    monkeypatch.setattr(cap_router, "send_push", lambda *a, **k: None)
    rosa = register("Rosa Vidal", "rosavidal@example.com")
    autoras = [register("Paula Gil", "paulagil1@example.com"), register("Paula Gil", "paulagil2@example.com")]
    ids = []
    for i, h in enumerate(autoras):
        p = add_person(h, "Rosa", "amistad")
        connect_users(rosa, h, p, "amistad", "amistad")
        cid = client.post("/api/capsules", headers=h, json={"title": f"Para Rosa {i}", "person_id": p["id"], "message": "Hola",
                                                            "timezone": "Europe/Madrid", "open_at": future()}).json()["id"]
        assert client.post(f"/api/capsules/{cid}/seal", headers=h).status_code == 200
        ids.append(client.get("/api/me", headers=h).json()["id"])
        # Quien la creó también recibe su propio id
        assert client.get("/api/capsules", headers=h).json()["sent"][0]["author_id"] == ids[-1]

    received = client.get("/api/capsules", headers=rosa).json()["received"]
    assert sorted(c["author_id"] for c in received) == sorted(ids) and ids[0] != ids[1]
    assert {c["author_name"] for c in received} == {"Paula Gil"}


# ---------- Cofre: "Desde", destacados y cápsulas de una persona ----------
def test_cofre_desde_destacados_y_capsulas(monkeypatch):
    from datetime import datetime, timezone
    from app.routers import capsules as cap_router
    monkeypatch.setattr(cap_router, "send_email", lambda *a, **k: True)
    ana = register("Ana Cofre", "ana.cofre@x.com")
    luis = register("Luis Cofre", "luis.cofre@x.com")
    otro = register("Otro Cofre", "otro.cofre@x.com")
    luis_p = add_person(ana, "Luis", "pareja")
    sin_cuenta = add_person(ana, "Abuela", "familia")
    this_year = datetime.now(timezone.utc).year

    # "Desde": sin conectar, el año en que la añadiste; conectados, el de la conexión; con año anotado, ese
    assert client.get(f"/api/people/{sin_cuenta['id']}", headers=ana).json()["since_year"] == this_year
    connect_users(luis, ana, luis_p)
    p = client.get(f"/api/people/{luis_p['id']}", headers=ana).json()
    assert p["since_year"] == this_year and p["known_since"] is None
    body = {"name": "Luis", "relation": "pareja", "known_since": 2015}
    assert client.put(f"/api/people/{luis_p['id']}", headers=ana, json=body).json()["since_year"] == 2015
    # Un PUT que no envía el campo (calendario) no lo borra
    r = client.put(f"/api/people/{luis_p['id']}", headers=ana, json={"name": "Luis", "relation": "pareja", "birth_date": "1990-03-04"})
    assert r.json()["known_since"] == 2015
    assert client.put(f"/api/people/{luis_p['id']}", headers=ana, json={**body, "known_since": this_year + 1}).status_code == 422
    assert client.put(f"/api/people/{luis_p['id']}", headers=ana, json={**body, "known_since": 1800}).status_code == 422
    # Un tercero no ve la persona de otro
    assert client.get(f"/api/people/{luis_p['id']}", headers=otro).status_code == 404

    # Destacados: solo quien guardó el recuerdo; nadie más (404 si ni lo ve)
    m = save(ana, "Nuestra boda", people=[luis_p])
    assert m["starred"] is False
    r = client.put(f"/api/memories/{m['id']}/star", headers=ana, json={"starred": True})
    assert r.status_code == 200 and r.json()["starred"] is True
    assert client.put(f"/api/memories/{m['id']}/star", headers=luis, json={"starred": False}).status_code == 403
    assert client.put(f"/api/memories/{m['id']}/star", headers=otro, json={"starred": True}).status_code == 404
    cofre = client.get(f"/api/memories?person_id={luis_p['id']}", headers=ana).json()
    assert [x["starred"] for x in cofre] == [True]
    assert client.get(f"/api/memories/{m['id']}", headers=luis).json()["starred"] is True

    # Cápsulas de un cofre: enviadas a esa persona y recibidas de ella; nada de otras personas
    def capsule(h, person_id, title):
        c = client.post("/api/capsules", headers=h, json={"title": title, "message": "x", "person_id": person_id,
                                                          "open_at": future(), "timezone": "Europe/Madrid"}).json()
        client.post(f"/api/capsules/{c['id']}/seal", headers=h)
        return c["id"]
    capsule(ana, luis_p["id"], "Para Luis")
    capsule(ana, sin_cuenta["id"], "Para la abuela")
    ana_en_luis = client.get("/api/people", headers=luis).json()[0]
    capsule(luis, ana_en_luis["id"], "Para Ana")
    r = client.get(f"/api/capsules?person_id={luis_p['id']}", headers=ana).json()
    assert [c["title"] for c in r["sent"]] == ["Para Luis"] and [c["title"] for c in r["received"]] == ["Para Ana"]
    r = client.get(f"/api/capsules?person_id={sin_cuenta['id']}", headers=ana).json()
    assert [c["title"] for c in r["sent"]] == ["Para la abuela"] and r["received"] == []
    # El cofre de otra persona no se puede pedir, ni siquiera para ver que existe
    assert client.get(f"/api/capsules?person_id={luis_p['id']}", headers=otro).status_code == 404
    assert client.get(f"/api/capsules?person_id={luis_p['id']}", headers=luis).status_code == 404
    # Sin filtro, todo sigue igual
    assert len(client.get("/api/capsules", headers=ana).json()["sent"]) == 2


def test_galeria_del_cofre():
    eva = register("Eva Galeria", "eva.galeria@x.com")
    teo = register("Teo Galeria", "teo.galeria@x.com")
    intruso = register("Intruso Galeria", "intruso.galeria@x.com")
    teo_p = add_person(eva, "Teo", "amistad")
    otra_p = add_person(eva, "Otra", "amistad")
    connect_users(teo, eva, teo_p)
    con_teo = save(eva, "Playa con Teo", people=[teo_p], kind="photo")
    save(eva, "Con otra", people=[otra_p], kind="photo")
    save(eva, "Nota para Teo", people=[teo_p])          # sin foto: no sale en la galería
    eva_en_teo = client.get("/api/people", headers=teo).json()[0]
    de_teo = save(teo, "Foto de Teo", people=[eva_en_teo], kind="photo")

    r = client.get(f"/api/memories/media?person_id={teo_p['id']}", headers=eva).json()
    assert sorted(x["memory_id"] for x in r) == sorted([con_teo["id"], de_teo["id"]])
    assert all(x["kind"] == "photo" and x["url"] for x in r)
    assert client.get(f"/api/memories/media?person_id={teo_p['id']}&kind=video", headers=eva).json() == []
    assert client.get(f"/api/memories/media?person_id={teo_p['id']}&kind=audio", headers=eva).status_code == 422
    # Teo, desde su cofre de Eva, ve lo mismo que comparten (y no la foto con "Otra")
    r = client.get(f"/api/memories/media?person_id={eva_en_teo['id']}", headers=teo).json()
    assert sorted(x["memory_id"] for x in r) == sorted([con_teo["id"], de_teo["id"]])
    # Un tercero no puede pedir el cofre de otro
    assert client.get(f"/api/memories/media?person_id={teo_p['id']}", headers=intruso).status_code == 404
    assert client.get(f"/api/memories?person_id={teo_p['id']}", headers=intruso).status_code == 404


# ---------- Chat privado del cofre ----------
def test_chat_privado(monkeypatch):
    import json as _json
    import app.push as push
    sent = []
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: sent.append(_json.loads(data)))
    mia = register("Mia Chat", "mia.chat@x.com")
    noa = register("Noa Chat", "noa.chat@x.com")
    espia = register("Espia Chat", "espia.chat@x.com")
    noa_p = add_person(mia, "Noa", "amistad")
    sin_cuenta = add_person(mia, "Abuelo", "familia")
    url = f"/api/people/{noa_p['id']}/chat"

    # Antes de conectar: no se puede chatear
    r = client.get(url, headers=mia).json()
    assert r["can_chat"] is False and r["messages"] == []
    assert client.post(url, headers=mia, json={"body": "hola"}).status_code == 409
    assert client.post(f"/api/people/{sin_cuenta['id']}/chat", headers=mia, json={"body": "hola"}).status_code == 409

    connect_users(noa, mia, noa_p)
    mia_en_noa = client.get("/api/people", headers=noa).json()[0]
    client.post("/api/push/subscribe", headers=noa, json={"endpoint": "https://push.example/noa", "keys": {"p256dh": "B", "auth": "x"}})

    r = client.post(url, headers=mia, json={"body": "  ¿Comemos el domingo?  "})
    assert r.status_code == 201 and r.json()["body"] == "¿Comemos el domingo?" and r.json()["mine"] is True
    first = r.json()["id"]
    assert sent[-1] == {"title": "Mia", "body": "¿Comemos el domingo?", "url": f"/personas/{mia_en_noa['id']}/chat",
                        "tag": f"chat-{client.get('/api/me', headers=mia).json()['id']}"}
    assert client.post(url, headers=mia, json={"body": "   "}).status_code == 422
    assert client.post(url, headers=mia, json={"kind": "photo"}).status_code == 422

    # Sin leer, hasta que Noa abre el chat
    assert client.get("/api/chat/unread", headers=noa).json() == {str(mia_en_noa["id"]): 1}
    r = client.get(f"/api/people/{mia_en_noa['id']}/chat", headers=noa).json()
    assert r["can_chat"] and [m["body"] for m in r["messages"]] == ["¿Comemos el domingo?"] and r["messages"][0]["mine"] is False
    assert client.get("/api/chat/unread", headers=noa).json() == {}
    assert client.get(url, headers=mia).json()["messages"][0]["read_at"] is not None   # "visto"

    # Foto y nota de voz ya subidas
    key = _upload(noa, "photo", "image/jpeg", b"\xff\xd8\xff foto")
    r = client.post(f"/api/people/{mia_en_noa['id']}/chat", headers=noa, json={"kind": "photo", "media_key": key})
    assert r.status_code == 201 and r.json()["media_url"]
    key = _upload(noa, "audio", "audio/mp4", b"\x00\x00\x00 ftypM4A voz")
    r = client.post(f"/api/people/{mia_en_noa['id']}/chat", headers=noa, json={"kind": "audio", "media_key": key})
    assert r.status_code == 201
    voz = r.json()["id"]
    # La clave de otro no sirve
    key_mia = _upload(mia, "photo", "image/jpeg", b"\xff\xd8\xff de mia")
    assert client.post(f"/api/people/{mia_en_noa['id']}/chat", headers=noa, json={"kind": "photo", "media_key": key_mia}).status_code in (403, 404, 422)
    assert [m["kind"] for m in client.get(url, headers=mia).json()["messages"]] == ["text", "photo", "audio"]

    # Privacidad: un tercero no ve ni escribe ni borra; nadie borra lo ajeno
    assert client.get(url, headers=espia).status_code == 404
    assert client.post(url, headers=espia, json={"body": "hola"}).status_code == 404
    assert client.delete(f"/api/chat/{first}", headers=espia).status_code == 404
    assert client.delete(f"/api/chat/{first}", headers=noa).status_code == 404
    assert client.get("/api/chat/unread", headers=espia).json() == {}
    # Borrar lo propio
    assert client.delete(f"/api/chat/{voz}", headers=noa).status_code == 204
    assert len(client.get(url, headers=mia).json()["messages"]) == 2

    # Desconectar: se acaba el chat
    client.post(f"/api/people/{noa_p['id']}/unlink", headers=mia)
    assert client.get(url, headers=mia).json()["can_chat"] is False
    assert client.post(f"/api/people/{mia_en_noa['id']}/chat", headers=noa, json={"body": "¿hola?"}).status_code == 409


# ---------- Colección del cofre (antes, canciones) ----------
def test_coleccion_del_cofre():
    from app.linkpreview import player
    assert player("https://open.spotify.com/intl-es/track/4uLU6hMCjMI75M1A2tKUQC?si=x") == (
        "spotify", "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC")
    assert player("https://youtu.be/dQw4w9WgXcQ") == ("youtube", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")
    assert player("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")[1].endswith("/dQw4w9WgXcQ")
    assert player("https://music.youtube.com/watch?v=dQw4w9WgXcQ")[0] == "youtube"
    assert player("https://music.apple.com/es/album/perfect/1193701079?i=1193701392") == (
        "apple", "https://embed.music.apple.com/es/album/perfect/1193701079?i=1193701392")
    assert player("https://vimeo.com/76979871") == ("vimeo", "https://player.vimeo.com/video/76979871")
    assert player("https://soundcloud.com/artista/cancion")[1].startswith("https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartista%2Fcancion")
    # Sin reproductor oficial (se abren en otra pestaña), y nunca un iframe a cualquier sitio
    for other in ["https://evil.example/track/1", "https://open.spotify.com/user/abc", "https://youtu.be/<script>",
                  "https://notyoutube.com/watch?v=dQw4w9WgXcQ", "https://soundcloud.com/a/<b>"]:
        assert player(other) is None, other

    ada = register("Ada Song", "ada.song@x.com")
    bru = register("Bru Song", "bru.song@x.com")
    fisgon = register("Fisgon Song", "fisgon.song@x.com")
    bru_p = add_person(ada, "Bru", "pareja")
    otra_p = add_person(ada, "Otra", "amistad")
    url = f"/api/people/{bru_p['id']}/collection"
    song = {"title": "Perfect", "url": "https://youtu.be/dQw4w9WgXcQ", "category": "musica", "note": "La de nuestra boda"}

    for bad in ["javascript:alert(1)", "ftp://x.com/a", "no es un enlace"]:
        assert client.post(url, headers=ada, json={**song, "url": bad}).status_code == 422, bad
    assert client.post(url, headers=ada, json={**song, "category": "pelis"}).status_code == 422

    r = client.post(url, headers=ada, json=song)
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["provider"] == "youtube" and j["source"] == "YouTube" and j["mine"] and j["note"] == "La de nuestra boda"
    assert j["embed_url"] == "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    assert j["thumbnail_url"] == "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
    mia = j["id"]
    client.post(f"/api/people/{otra_p['id']}/collection", headers=ada, json={**song, "title": "Para otra"})
    assert [s["title"] for s in client.get(url, headers=ada).json()] == ["Perfect"]

    # Bru, conectado: ve lo de Ada en su cofre y añade lo suyo; Ada ve las dos cosas
    connect_users(bru, ada, bru_p)
    ada_en_bru = client.get("/api/people", headers=bru).json()[0]
    bru_url = f"/api/people/{ada_en_bru['id']}/collection"
    assert [s["title"] for s in client.get(bru_url, headers=bru).json()] == ["Perfect"]
    client.post(bru_url, headers=bru, json={"title": "Nuestra", "url": "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
                                            "category": "musica"})
    r = client.get(url, headers=ada).json()
    assert {s["title"]: s["mine"] for s in r} == {"Nuestra": False, "Perfect": True}
    assert next(s for s in r if s["title"] == "Nuestra")["author_name"] == "Bru Song"

    # Privacidad: un tercero no lista, no añade, no edita y no borra; nadie edita ni borra lo ajeno
    assert client.get(url, headers=fisgon).status_code == 404
    assert client.post(url, headers=fisgon, json=song).status_code == 404
    for h in (fisgon, bru):
        assert client.patch(f"/api/collection/{mia}", headers=h, json={"title": "Mío"}).status_code == 404
        assert client.delete(f"/api/collection/{mia}", headers=h).status_code == 404
    r = client.patch(f"/api/collection/{mia}", headers=ada, json={"title": "Perfect (boda)", "category": "videos", "note": ""})
    assert r.status_code == 200 and r.json()["title"] == "Perfect (boda)" and r.json()["category"] == "videos" and r.json()["note"] is None
    assert client.delete(f"/api/collection/{mia}", headers=ada).status_code == 204
    assert [s["title"] for s in client.get(url, headers=ada).json()] == ["Nuestra"]
    # Al desconectar, cada uno deja de ver lo del otro
    client.post(f"/api/people/{bru_p['id']}/unlink", headers=ada)
    assert client.get(url, headers=ada).json() == []


# ---------- Mapa del cofre ----------
def test_geocode_nominatim(monkeypatch):
    import httpx
    from app import geocode as g
    monkeypatch.setattr(g.settings, "geocoding", True)
    monkeypatch.setattr(g, "MIN_INTERVAL", 0)
    g._cache.clear()
    calls = []

    class Resp:
        def __init__(self, rows): self.rows = rows
        def raise_for_status(self): pass
        def json(self): return self.rows

    def fake_get(url, params, headers, timeout):
        calls.append((url, params["q"], headers["User-Agent"]))
        if params["q"] == "Sin red":
            raise httpx.ConnectError("sin red")
        return Resp([] if params["q"] == "Lugar inventado" else [{"lat": "39.4699", "lon": "-0.3763"}])

    monkeypatch.setattr(g.httpx, "get", fake_get)
    assert g.geocode("Valencia") == (39.4699, -0.3763)
    assert calls == [("https://nominatim.openstreetmap.org/search", "Valencia", "Rehomi/1.0 (+https://rehomi.app)")]
    assert g.geocode("  valencia ") == (39.4699, -0.3763) and len(calls) == 1     # caché
    assert g.geocode("Lugar inventado") is None
    assert g.geocode("Sin red") is None
    assert g.geocode("") is None and g.geocode(None) is None
    monkeypatch.setattr(g.settings, "geocoding", False)
    assert g.geocode("Madrid") is None
    g._cache.clear()


def test_mapa_del_cofre(monkeypatch):
    import app.routers.memories as mem
    places = {"Valencia": (39.47, -0.38), "Cádiz": (36.53, -6.29)}
    monkeypatch.setattr(mem, "geocode", lambda text: places.get((text or "").strip()))
    rosa = register("Rosa Mapa", "rosa.mapa@x.com")
    pau = register("Pau Mapa", "pau.mapa@x.com")
    curioso = register("Curioso Mapa", "curioso.mapa@x.com")
    pau_p = add_person(rosa, "Pau", "hermano/a")
    otra_p = add_person(rosa, "Otra", "amistad")
    connect_users(pau, rosa, pau_p)
    pau_en_rosa = client.get("/api/people", headers=pau).json()[0]

    playa = save(rosa, "Verano", people=[pau_p], kind="photo", location="Valencia")
    save(rosa, "Sin lugar", people=[pau_p])
    save(rosa, "Lugar que no existe", people=[pau_p], location="Atlántida")      # se guarda igual, sin punto
    save(rosa, "Con otra", people=[otra_p], location="Valencia")
    de_pau = save(pau, "Feria", people=[pau_en_rosa], location="Cádiz")

    r = client.get(f"/api/memories/map?person_id={pau_p['id']}", headers=rosa).json()
    assert {p["memory_id"]: (p["lat"], p["lng"]) for p in r} == {playa["id"]: (39.47, -0.38), de_pau["id"]: (36.53, -6.29)}
    assert next(p for p in r if p["memory_id"] == playa["id"])["thumb_url"]
    assert sorted(p["title"] for p in client.get(f"/api/memories/map?person_id={pau_en_rosa['id']}", headers=pau).json()) == ["Feria", "Verano"]

    # Editar el lugar mueve el punto; quitarlo lo borra del mapa
    body = {"title": "Verano", "location": "Cádiz", "person_ids": [pau_p["id"]]}
    client.put(f"/api/memories/{playa['id']}", headers=rosa, json=body)
    r = client.get(f"/api/memories/map?person_id={pau_p['id']}", headers=rosa).json()
    assert next(p for p in r if p["memory_id"] == playa["id"])["lat"] == 36.53
    client.put(f"/api/memories/{playa['id']}", headers=rosa, json={**body, "location": ""})
    assert [p["title"] for p in client.get(f"/api/memories/map?person_id={pau_p['id']}", headers=rosa).json()] == ["Feria"]

    # Privacidad: el mapa de otro no se puede pedir
    assert client.get(f"/api/memories/map?person_id={pau_p['id']}", headers=curioso).status_code == 404
    assert client.get(f"/api/memories/map?person_id={pau_p['id']}", headers=pau).status_code == 404


# ---------- Avisos en el móvil: cada novedad envía el suyo ----------
def test_cada_novedad_envia_su_aviso(monkeypatch):
    import json as _json
    import app.push as push
    from app.routers import capsules as cap_router
    monkeypatch.setattr(cap_router, "send_email", lambda *a, **k: True)
    monkeypatch.setattr("app.routers.notifications.send_email", lambda *a, **k: True)
    monkeypatch.setattr("app.routers.connect.send_email", lambda *a, **k: True, raising=False)
    sent = []   # (móvil, aviso)
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: sent.append((info["endpoint"], _json.loads(data))))

    vera = register("Vera Aviso", "vera.aviso@x.com")
    client.patch("/api/me", headers=vera, json={"full_name": "Vera Aviso", "username": "vera_aviso"})
    tom = register("Tom Aviso", "tom.aviso@x.com")
    client.patch("/api/me", headers=tom, json={"full_name": "Tom Aviso", "username": "tom_aviso"})
    for h, ep in ((vera, "https://push.example/vera"), (tom, "https://push.example/tom")):
        assert client.post("/api/push/subscribe", headers=h, json={"endpoint": ep, "keys": {"p256dh": "B", "auth": "x"}}).status_code == 204

    def last(endpoint):
        """El último aviso que recibió ese móvil (y que llegó alguno nuevo)."""
        mine = [d for e, d in sent if e == endpoint]
        assert mine, f"{endpoint} no recibió ningún aviso"
        return mine[-1]

    def expect(endpoint, fn):
        before = len(sent)
        fn()
        new = [d for e, d in sent[before:] if e == endpoint]
        assert new, f"{endpoint} no recibió aviso"
        for d in new:
            assert d["tag"], "cada aviso lleva tag (para renotify)"
        return new[-1]

    def nothing(fn):
        before = len(sent)
        fn()
        assert sent[before:] == []

    # 1-2) Solicitud de conexión (a Vera) y su aceptación (a Tom)
    vid = client.get("/api/connect/lookup", headers=tom, params={"q": "@vera_aviso"}).json()["id"]
    req = {}
    d = expect("https://push.example/vera", lambda: req.update(
        client.post("/api/connect/requests", headers=tom, json={"to_user_id": vid, "relation": "pareja"}).json()))
    assert d["title"] == "Tom Aviso quiere conectar contigo" and d["url"].startswith("/conectar/solicitud/")
    d = expect("https://push.example/tom", lambda: client.post(
        f"/api/connect/requests/{req['id']}/accept", headers=vera, json={"relation": "pareja"}))
    assert d["title"].startswith("¡Vera aceptó tu solicitud")
    tom_en_vera = client.get("/api/people", headers=vera).json()[0]
    vera_en_tom = client.get("/api/people", headers=tom).json()[0]

    # 3) Te etiquetan en un recuerdo
    m = {}
    d = expect("https://push.example/tom", lambda: m.update(save(vera, "Cena", people=[tom_en_vera])))
    assert d == {"title": "Vera guardó una nota contigo", "body": "«Cena»", "url": f"/recuerdo/{m['id']}", "tag": f"memory-{m['id']}"}
    # 4) Comentario (al autor) y 5) respuesta (a quien comentó)
    c = {}
    d = expect("https://push.example/vera", lambda: c.update(
        client.post(f"/api/memories/{m['id']}/comments", headers=tom, json={"body": "¡Qué noche!"}).json()))
    assert d["title"] == "Tom comentó en «Cena»" and d["body"] == "¡Qué noche!"
    first_comment = c["comments"][0]["id"]
    d = expect("https://push.example/tom", lambda: client.post(
        f"/api/memories/{m['id']}/comments", headers=vera, json={"body": "La repetimos", "parent_id": first_comment}))
    assert d["title"] == "Vera respondió a tu comentario"
    # 6) Reacción a un recuerdo → a quien lo guardó; reaccionar a lo propio no avisa
    d = expect("https://push.example/vera", lambda: client.put(f"/api/memories/{m['id']}/reaction", headers=tom, json={"emoji": "😍"}))
    assert d == {"title": "Tom reaccionó 😍 a tu recuerdo", "body": "«Cena»", "url": f"/recuerdo/{m['id']}", "tag": f"reaction-{m['id']}"}
    nothing(lambda: client.put(f"/api/memories/{m['id']}/reaction", headers=vera, json={"emoji": "❤️"}))

    # 7) Mensaje de chat
    d = expect("https://push.example/tom", lambda: client.post(f"/api/people/{tom_en_vera['id']}/chat", headers=vera, json={"body": "¿Cenamos?"}))
    assert d["title"] == "Vera" and d["body"] == "¿Cenamos?" and d["tag"].startswith("chat-")

    # 8) Cápsula recibida: el aviso no adelanta nada de lo que hay dentro
    cap = client.post("/api/capsules", headers=vera, json={"title": "Aniversario", "message": "SECRETO: el viaje a Roma",
                                                           "person_id": tom_en_vera["id"], "open_at": future(), "timezone": "Europe/Madrid"}).json()
    d = expect("https://push.example/tom", lambda: client.post(f"/api/capsules/{cap['id']}/seal", headers=vera))
    assert d["title"] == "Vera te dejó una cápsula del tiempo 🎁" and d["body"].startswith("Se abrirá el")
    assert "SECRETO" not in _json.dumps(d) and "Roma" not in _json.dumps(d)
    # Cerrada: no se puede reaccionar ni comentar, así que tampoco hay avisos
    nothing(lambda: client.put(f"/api/capsules/{cap['id']}/reaction", headers=tom, json={"emoji": "❤️"}))
    # 9) Cápsula que se abre (aviso diario)
    open_now(cap["id"])
    d = expect("https://push.example/tom", lambda: client.get("/api/cron/capsules"))
    assert d["title"] == "¡Tu cápsula del tiempo ya se puede abrir! 🎉" and d["url"] == f"/capsula/{cap['id']}"
    # 10) Comentario en la cápsula (a la otra parte) y 11) reacción
    d = expect("https://push.example/vera", lambda: client.post(f"/api/capsules/{cap['id']}/comments", headers=tom, json={"body": "Me encanta"}))
    assert d == {"title": "Tom comentó en la cápsula «Aniversario»", "body": "Me encanta", "url": f"/capsula/{cap['id']}",
                 "tag": f"capsule-comment-{cap['id']}"}
    d = expect("https://push.example/tom", lambda: client.post(f"/api/capsules/{cap['id']}/comments", headers=vera, json={"body": "¡Feliz aniversario!"}))
    assert d["title"] == "Vera comentó en la cápsula «Aniversario»"
    d = expect("https://push.example/vera", lambda: client.put(f"/api/capsules/{cap['id']}/reaction", headers=tom, json={"emoji": "🥰"}))
    assert d["title"] == "Tom reaccionó 🥰 a la cápsula" and d["tag"] == f"capsule-reaction-{cap['id']}"

    # 12) Algo nuevo en la colección del cofre → a la otra persona, que la abre desde su cofre
    d = expect("https://push.example/vera", lambda: client.post(f"/api/people/{vera_en_tom['id']}/collection", headers=tom,
                                                               json={"title": "Perfect", "url": "https://youtu.be/dQw4w9WgXcQ", "category": "musica"}))
    assert d == {"title": "Tom añadió algo a vuestra colección 🎵", "body": "Perfect · Música y dedicatorias",
                 "url": f"/personas/{tom_en_vera['id']}/coleccion", "tag": f"collection-{client.get('/api/me', headers=tom).json()['id']}"}
    n = client.get("/api/notifications", headers=vera).json()["items"][0]
    assert n["kind"] == "collection" and n["item_title"] == "Perfect" and n["person_id"] == tom_en_vera["id"]
    # Algo para alguien sin cuenta no avisa a nadie
    abuela = add_person(vera, "Abuela", "familia")
    nothing(lambda: client.post(f"/api/people/{abuela['id']}/collection", headers=vera,
                                json={"title": "Bolero", "url": "https://youtu.be/dQw4w9WgXcQ", "category": "musica"}))


# ---------- Cápsula vista por la destinataria (animación de abrir una sola vez) ----------
def test_capsula_vista_por_la_destinataria(monkeypatch):
    from app.routers import capsules as cap_router
    monkeypatch.setattr(cap_router, "send_email", lambda *a, **k: True)
    ines = register("Ines Vista", "ines.vista@x.com")
    hugo = register("Hugo Vista", "hugo.vista@x.com")
    otra = register("Otra Vista", "otra.vista@x.com")
    hugo_p = add_person(ines, "Hugo", "hijo/a", birth_date=ADULT)
    connect_users(hugo, ines, hugo_p)
    cap = client.post("/api/capsules", headers=ines, json={"title": "Para Hugo", "message": "Hola", "person_id": hugo_p["id"],
                                                           "open_at": future(), "timezone": "Europe/Madrid"}).json()
    client.post(f"/api/capsules/{cap['id']}/seal", headers=ines)
    url = f"/api/capsules/{cap['id']}/seen"

    # Cerrada: no se puede marcar como vista (ni se revela nada)
    assert client.post(url, headers=hugo).status_code == 409
    assert client.get(f"/api/capsules/{cap['id']}", headers=hugo).json()["seen_by_recipient"] is False
    open_now(cap["id"])
    r = client.get(f"/api/capsules/{cap['id']}", headers=hugo).json()
    assert r["status"] == "open" and r["seen_by_recipient"] is False
    assert client.get("/api/capsules", headers=hugo).json()["received"][0]["seen_by_recipient"] is False

    # Quien la creó no la marca; un tercero ni la ve
    assert client.post(url, headers=ines).json()["seen_by_recipient"] is False
    assert client.post(url, headers=otra).status_code == 404

    # La destinataria la ve: queda guardado (en cualquier móvil) y repetirlo no cambia la fecha
    r = client.post(url, headers=hugo)
    assert r.status_code == 200 and r.json()["seen_by_recipient"] is True
    from app.database import SessionLocal
    from app.models import TimeCapsule
    with SessionLocal() as db:
        first = db.get(TimeCapsule, cap["id"]).seen_at
    assert first is not None
    client.post(url, headers=hugo)
    with SessionLocal() as db:
        assert db.get(TimeCapsule, cap["id"]).seen_at == first
    assert client.get("/api/capsules", headers=hugo).json()["received"][0]["seen_by_recipient"] is True
    assert client.get("/api/capsules", headers=ines).json()["sent"][0]["seen_by_recipient"] is True


# ---------- Ideas ----------
def _idea(h, person, **data):
    return client.post("/api/ideas", headers=h, json={"person_id": person["id"], **data})


def test_ideas_crear_con_audio_texto_o_vacia():
    ana = register("Ana Idea", "ana.idea@x.com")
    hijo = add_person(ana, "Hugo", "hijo/a")
    key = _upload(ana, "audio", "audio/mp4", b"\x00\x00\x00 ftypM4A fake")

    # Solo audio
    r = _idea(ana, hijo, audio_key=key, audio_duration=12)
    assert r.status_code == 201, r.text
    solo_audio = r.json()
    assert path(solo_audio["audio_url"]) == key and solo_audio["audio_duration"] == 12 and solo_audio["text"] is None
    assert solo_audio["shared"] is False and solo_audio["mine"] and solo_audio["person"]["name"] == "Hugo"
    assert solo_audio["created_at"]   # la fecha y la hora se registran solas

    # Solo texto, con categoría y referencias
    r = _idea(ana, hijo, text="  Pide perdón aunque te cueste  ", category="Enseñanza",
              references="https://ejemplo.com\nLo decía la abuela")
    assert r.status_code == 201, r.text
    texto = r.json()
    assert texto["text"] == "Pide perdón aunque te cueste" and texto["audio_url"] is None
    assert texto["category"] == "Enseñanza" and texto["references"].startswith("https://ejemplo.com")

    # Vacía (o solo espacios): falla
    assert _idea(ana, hijo).status_code == 422
    assert _idea(ana, hijo, text="   ", category="Pensamiento").status_code == 422
    # Un audio que no es tuyo o no existe: falla
    assert _idea(ana, hijo, audio_key="/uploads/u999/x.m4a").status_code in (403, 422)

    # Lista: las mías, de la más reciente a la más antigua, con filtros
    mias = client.get("/api/ideas", headers=ana).json()
    assert [i["id"] for i in mias] == [texto["id"], solo_audio["id"]]
    assert [i["id"] for i in client.get("/api/ideas?category=enseñanza", headers=ana).json()] == [texto["id"]]
    assert [i["id"] for i in client.get("/api/ideas?q=PERDÓN", headers=ana).json()] == [texto["id"]]
    assert [i["id"] for i in client.get(f"/api/ideas?person_id={hijo['id']}", headers=ana).json()] == [texto["id"], solo_audio["id"]]

    # Editar: no puede quedarse vacía
    assert client.patch(f"/api/ideas/{solo_audio['id']}", headers=ana, json={"remove_audio": True}).status_code == 422
    r = client.patch(f"/api/ideas/{solo_audio['id']}", headers=ana, json={"text": "Ahora con texto", "remove_audio": True})
    assert r.status_code == 200 and r.json()["audio_url"] is None and r.json()["text"] == "Ahora con texto"
    r = client.patch(f"/api/ideas/{texto['id']}", headers=ana, json={"category": None})
    assert r.json()["category"] is None and r.json()["text"] == "Pide perdón aunque te cueste"


def test_ideas_privacidad_y_compartir(monkeypatch):
    import json as _json
    import app.push as push
    sent = []
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: sent.append((info["endpoint"], _json.loads(data))))
    monkeypatch.setattr("app.routers.connect.send_email", lambda *a, **k: True, raising=False)

    papa = register("Pablo Idea", "pablo.idea@x.com")
    client.patch("/api/me", headers=papa, json={"full_name": "Pablo Idea", "username": "pablo_idea"})
    hija = register("Lucía Idea", "lucia.idea@x.com")
    client.patch("/api/me", headers=hija, json={"full_name": "Lucía Idea", "username": "lucia_idea"})
    otro = register("Otro Idea", "otro.idea@x.com")
    assert client.post("/api/push/subscribe", headers=hija,
                       json={"endpoint": "https://push.example/lucia", "keys": {"p256dh": "B", "auth": "x"}}).status_code == 204

    lucia_para_papa = add_person(papa, "Lucía", "hijo/a", birth_date=ADULT)
    connect_users(hija, papa, lucia_para_papa)   # Pablo acepta: cada uno queda vinculado en la lista del otro
    papa_para_lucia = client.get("/api/people", headers=hija).json()[0]

    idea = _idea(papa, lucia_para_papa, text="Lo que aprendí al perder mi primer trabajo", category="Experiencia").json()
    url = f"/api/ideas/{idea['id']}"
    chest_hija = f"/api/people/{papa_para_lucia['id']}/ideas"
    chest_papa = f"/api/people/{lucia_para_papa['id']}/ideas"

    # Privada: Lucía no la ve en ningún sitio (ni el detalle, ni el cofre, ni su lista, ni los avisos)
    assert client.get(url, headers=hija).status_code == 404
    assert client.get(chest_hija, headers=hija).json() == []
    assert client.get(chest_papa, headers=papa).json() == []   # el cofre solo lleva las compartidas, también las mías
    assert client.get("/api/ideas", headers=hija).json() == []
    assert client.get(url, headers=otro).status_code == 404
    assert not any(n["kind"] == "idea_shared" for n in client.get("/api/notifications", headers=hija).json()["items"])

    # Ni la otra persona ni nadie más pueden compartirla, editarla o borrarla
    assert client.post(f"{url}/share", headers=hija).status_code == 404
    assert client.post(f"{url}/share", headers=otro).status_code == 404

    # Compartida: Lucía la ve (solo lectura), con aviso en la app y en el móvil
    r = client.post(f"{url}/share", headers=papa)
    assert r.status_code == 200 and r.json()["shared"] is True
    vista = client.get(url, headers=hija)
    assert vista.status_code == 200
    v = vista.json()
    assert v["text"].startswith("Lo que aprendí") and v["mine"] is False and v["author_name"] == "Pablo Idea"
    assert v["person"] is None and v["converted_kind"] is None   # la ficha de Pablo y sus conversiones no salen
    assert [i["id"] for i in client.get(chest_hija, headers=hija).json()] == [idea["id"]]
    assert [i["id"] for i in client.get(chest_papa, headers=papa).json()] == [idea["id"]]
    avisos = client.get("/api/notifications", headers=hija).json()
    aviso = next(n for n in avisos["items"] if n["kind"] == "idea_shared")
    assert aviso["idea_id"] == idea["id"] and aviso["memory_id"] is None and aviso["actor_name"] == "Pablo Idea"
    assert sent[-1] == ("https://push.example/lucia", {
        "title": "Pablo compartió una idea contigo 💡", "body": "Lo que aprendí al perder mi primer trabajo",
        "url": f"/idea/{idea['id']}", "tag": f"idea-{idea['id']}"})
    assert client.get(url, headers=otro).status_code == 404

    # Lucía no puede editarla, borrarla, dejar de compartirla ni marcarla como convertida
    assert client.patch(url, headers=hija, json={"text": "cambiada"}).status_code == 403
    assert client.delete(url, headers=hija).status_code == 403
    assert client.post(f"{url}/unshare", headers=hija).status_code == 403
    assert client.post(f"{url}/converted", headers=hija, json={"kind": "memory", "id": 1}).status_code == 403
    assert client.patch(url, headers=otro, json={"text": "cambiada"}).status_code == 404
    assert client.delete(url, headers=otro).status_code == 404

    # Una idea de Lucía compartida sale también en el cofre de Pablo
    suya = _idea(hija, papa_para_lucia, text="Gracias por enseñarme a montar en bici").json()
    client.post(f"/api/ideas/{suya['id']}/share", headers=hija)
    assert {i["id"] for i in client.get(chest_papa, headers=papa).json()} == {idea["id"], suya["id"]}

    # Deja de compartirla: Lucía deja de verla (y su aviso desaparece)
    assert client.post(f"{url}/unshare", headers=papa).json()["shared"] is False
    assert client.get(url, headers=hija).status_code == 404
    assert [i["id"] for i in client.get(chest_hija, headers=hija).json()] == [suya["id"]]
    assert not any(n["kind"] == "idea_shared" for n in client.get("/api/notifications", headers=hija).json()["items"])

    # Al desconectaros, tampoco la ve aunque esté compartida
    client.post(f"{url}/share", headers=papa)
    assert client.get(url, headers=hija).status_code == 200
    client.post(f"/api/people/{lucia_para_papa['id']}/unlink", headers=papa)
    assert client.get(url, headers=hija).status_code == 404

    # Sigue siendo de Pablo: la borra
    assert client.delete(url, headers=papa).status_code == 204
    assert client.get(url, headers=papa).status_code == 404


def test_ideas_solo_en_tus_personas_y_sin_cuenta():
    ana = register("Ana Ajena", "ana.ajena@x.com")
    beto = register("Beto Ajeno", "beto.ajeno@x.com")
    de_beto = add_person(beto, "Carla", "amistad")
    assert _idea(ana, de_beto, text="No es mi persona").status_code == 404
    assert client.get(f"/api/people/{de_beto['id']}/ideas", headers=ana).status_code == 404
    assert client.get("/api/ideas", headers=ana).json() == []

    # Compartir con alguien sin cuenta: queda compartida, sin aviso a nadie
    bebe = add_person(ana, "Bebé", "hijo/a")
    idea = _idea(ana, bebe, text="Tu primera noche en casa").json()
    r = client.post(f"/api/ideas/{idea['id']}/share", headers=ana)
    assert r.status_code == 200 and r.json()["shared"] and r.json()["person"]["is_linked"] is False


def test_ideas_convertidas_y_cuenta_borrada():
    ana = register("Ana Convierte", "ana.convierte@x.com")
    hijo = add_person(ana, "Leo", "hijo/a")
    key = _upload(ana, "audio", "audio/mp4", b"\x00\x00\x00 ftypM4A voz")
    idea = _idea(ana, hijo, text="Cuando naciste llovía", audio_key=key, audio_duration=30).json()

    # En un recuerdo de audio, con la misma nota de voz (la idea no se borra)
    r = client.post("/api/memories", headers=ana, data={
        "kind": "audio", "title": "Cuando naciste", "person_ids": str(hijo["id"]), "idea_audio": str(idea["id"])})
    assert r.status_code == 201, r.text
    memory = r.json()
    assert path(memory["media_url"]) == key
    r = client.post(f"/api/ideas/{idea['id']}/converted", headers=ana, json={"kind": "memory", "id": memory["id"]})
    assert r.status_code == 200 and r.json()["converted_kind"] == "memory" and r.json()["converted_id"] == memory["id"]
    assert client.get(f"/api/ideas/{idea['id']}", headers=ana).status_code == 200

    # En una cápsula, con el audio como archivo
    cap = client.post("/api/capsules", headers=ana, json={
        "title": "Para tus 18", "message": "Cuando naciste llovía", "person_id": hijo["id"], "open_at": future(), "timezone": "Europe/Madrid"}).json()
    r = client.post(f"/api/capsules/{cap['id']}/items", headers=ana, data={"kind": "audio", "idea_id": str(idea["id"])})
    assert r.status_code == 201 and path(r.json()["items"][0]["media_url"]) == key
    assert client.post(f"/api/ideas/{idea['id']}/converted", headers=ana,
                       json={"kind": "capsule", "id": cap["id"]}).json()["converted_kind"] == "capsule"

    # Ni el audio ni la conversión de algo ajeno
    beto = register("Beto Convierte", "beto.convierte@x.com")
    r = client.post("/api/memories", headers=beto, data={"kind": "audio", "title": "x", "idea_audio": str(idea["id"])})
    assert r.status_code == 404
    suya = _idea(beto, add_person(beto, "Eva", "amistad"), text="Mía").json()
    assert client.post(f"/api/ideas/{suya['id']}/converted", headers=beto,
                       json={"kind": "memory", "id": memory["id"]}).status_code == 404
    assert client.post(f"/api/ideas/{idea['id']}/converted", headers=ana, json={"kind": "otro", "id": 1}).status_code == 422

    # Borrar a la persona borra las ideas de su cofre
    otra = add_person(ana, "Mara", "amistad")
    de_mara = _idea(ana, otra, text="Para Mara").json()
    assert client.delete(f"/api/people/{otra['id']}", headers=ana).status_code == 204
    assert client.get(f"/api/ideas/{de_mara['id']}", headers=ana).status_code == 404

    # Borrar la cuenta borra sus ideas
    me = client.get("/api/me", headers=ana).json()["id"]
    assert client.delete("/api/me", headers=ana).status_code == 204
    from app.database import SessionLocal
    from app.models import Idea
    from sqlalchemy import select
    with SessionLocal() as db:
        assert db.scalars(select(Idea).where(Idea.author_id == me)).all() == []


# ---------- Rendimiento: responder primero, medir y sondeo ligero del chat ----------
def _chat_pair(prefix):
    a = register(f"{prefix} Uno", f"{prefix.lower()}.uno@x.com")
    b = register(f"{prefix} Dos", f"{prefix.lower()}.dos@x.com")
    p = add_person(a, "Dos", "amistad")
    connect_users(b, a, p)
    return a, b, p


def test_server_timing_y_peticiones_lentas(monkeypatch, caplog):
    import app.timing as timing
    h = register("Tiempo Uno", "tiempo.uno@x.com")
    r = client.get("/api/people", headers=h)
    assert r.headers["server-timing"].startswith("app;dur=")
    monkeypatch.setattr(timing, "SLOW_MS", -1)
    with caplog.at_level("WARNING", logger="rehomi.timing"):
        client.get("/api/people", headers=h)
    assert "Petición lenta: GET /api/people" in caplog.text


def test_avisos_en_paralelo_y_con_tope_en_vercel(monkeypatch):
    """En Vercel no se confía en el trabajo después de responder: los avisos salen en paralelo y la respuesta
    espera como mucho AFTER_BUDGET en total."""
    import time as _time
    import app.later as later
    import app.push as push
    monkeypatch.setattr(later, "inline", lambda: True)
    a, b, p = _chat_pair("Paralelo")
    for i in range(3):
        client.post("/api/push/subscribe", headers=b, json={"endpoint": f"https://push.example/par{i}", "keys": {"p256dh": "B", "auth": "x"}})
    sent = []
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: (_time.sleep(0.4), sent.append(info["endpoint"])))
    t = _time.perf_counter()
    assert client.post(f"/api/people/{p['id']}/chat", headers=a, json={"body": "hola"}).status_code == 201
    elapsed = _time.perf_counter() - t
    assert len(sent) == 3 and elapsed < 1.0, elapsed           # 3 móviles a la vez (~0,4 s), no uno tras otro (1,2 s)

    # Un servicio de avisos colgado no retiene la respuesta más del tope
    monkeypatch.setattr(later, "AFTER_BUDGET", 0.5)
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: _time.sleep(3))
    t = _time.perf_counter()
    r = client.post(f"/api/people/{p['id']}/chat", headers=a, json={"body": "¿sigues ahí?"})
    assert r.status_code == 201 and _time.perf_counter() - t < 1.5
    assert "after;dur=" in r.headers["server-timing"]


def test_avisos_despues_de_responder_fuera_de_vercel(monkeypatch):
    import app.push as push
    a, b, p = _chat_pair("Despues")
    client.post("/api/push/subscribe", headers=b, json={"endpoint": "https://push.example/despues", "keys": {"p256dh": "B", "auth": "x"}})
    sent = []
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: sent.append(info["endpoint"]))
    assert client.post(f"/api/people/{p['id']}/chat", headers=a, json={"body": "hola"}).status_code == 201
    assert sent == ["https://push.example/despues"]   # BackgroundTasks: después de la respuesta, pero se envía


def test_chat_sondeo_incremental():
    a, b, p = _chat_pair("Sondeo")
    b_p = client.get("/api/people", headers=b).json()[0]
    first = client.post(f"/api/people/{p['id']}/chat", headers=a, json={"body": "uno"}).json()
    full = client.get(f"/api/people/{p['id']}/chat", headers=a).json()
    assert full["partial"] is False and [m["body"] for m in full["messages"]] == ["uno"]
    r = client.get(f"/api/people/{p['id']}/chat?after={first['id']}", headers=a).json()
    assert r["partial"] is True and r["messages"] == [] and r["seen_upto"] is None
    client.get(f"/api/people/{b_p['id']}/chat", headers=b)                         # b abre el chat: ve el "uno"
    client.post(f"/api/people/{b_p['id']}/chat", headers=b, json={"body": "dos"})
    r = client.get(f"/api/people/{p['id']}/chat?after={first['id']}", headers=a).json()
    assert [m["body"] for m in r["messages"]] == ["dos"] and r["seen_upto"] == first["id"]
    # Solo mensajes de esta conversación
    c, d, q = _chat_pair("Ajeno")
    client.post(f"/api/people/{q['id']}/chat", headers=c, json={"body": "secreto"})
    r = client.get(f"/api/people/{p['id']}/chat?after=0", headers=a).json()
    assert [m["body"] for m in r["messages"]] == ["uno", "dos"]


def test_mapa_completa_lugares_pendientes(monkeypatch):
    """Si la búsqueda de coordenadas no llegó a terminar (Vercel), el mapa la completa al abrirse."""
    import app.routers.memories as mem
    from app.database import SessionLocal
    from app.models import Memory
    a, b, p = _chat_pair("Pendiente")
    monkeypatch.setattr(mem, "geocode", lambda text: None)
    m = save(a, "Playa", people=[p], location="Sitges")
    with SessionLocal() as db:
        row = db.get(Memory, m["id"])
        assert row.geo_tried is True and row.lat is None
        row.geo_tried = None                       # como si el hilo se hubiera congelado antes de terminar
        db.commit()
    monkeypatch.setattr(mem, "geocode", lambda text: (41.23, 1.81) if text == "Sitges" else None)
    r = client.get(f"/api/memories/map?person_id={p['id']}", headers=a).json()
    assert [(x["memory_id"], x["lat"]) for x in r] == [(m["id"], 41.23)]


# ---------- Fase 1: cofre nuevo e Ideas del día ----------
def test_idea_del_dia_guarda_la_pregunta():
    eva = register("Eva Pregunta", "eva.pregunta@x.com")
    hija = add_person(eva, "Alba", "hijo/a")
    pregunta = "¿Qué momento de este año te gustaría que nunca olvidáramos?"

    r = _idea(eva, hija, question=f"  {pregunta}  ", text="El primer baño en el mar")
    assert r.status_code == 201, r.text
    idea = r.json()
    assert idea["question"] == pregunta and idea["text"] == "El primer baño en el mar"
    assert client.get(f"/api/ideas/{idea['id']}", headers=eva).json()["question"] == pregunta

    # Sin pregunta (captura normal): null; solo espacios también es null
    assert _idea(eva, hija, text="Otra idea").json()["question"] is None
    assert _idea(eva, hija, text="Y otra", question="   ").json()["question"] is None
    # La pregunta sola no es una respuesta: hace falta audio o texto
    assert _idea(eva, hija, question=pregunta).status_code == 422
    # Tope de longitud
    assert _idea(eva, hija, text="x", question="¿" + "a" * 300 + "?").status_code == 422

    # Se puede quitar o cambiar al editar; sin enviarla no se toca
    url = f"/api/ideas/{idea['id']}"
    assert client.patch(url, headers=eva, json={"text": "El primer baño en el mar, en Cádiz"}).json()["question"] == pregunta
    assert client.patch(url, headers=eva, json={"question": None}).json()["question"] is None

    # Quien la recibe compartida también ve la pregunta
    r = _idea(eva, hija, question=pregunta, text="Respuesta compartida").json()
    client.post(f"/api/ideas/{r['id']}/share", headers=eva)
    assert client.get(f"/api/people/{hija['id']}/ideas", headers=eva).json()[0]["question"] == pregunta


def test_filtros_de_ideas_combinados():
    leo = register("Leo Filtros", "leo.filtros@x.com")
    ana = add_person(leo, "Ana", "pareja")
    tom = add_person(leo, "Tom", "hijo/a")
    a1 = _idea(leo, ana, text="Viajar juntos a Lisboa", category="Experiencia").json()
    a2 = _idea(leo, ana, text="Paciencia ante todo", category="Consejo").json()
    t1 = _idea(leo, tom, text="Aprender a montar en bici", category="Experiencia",
               question="¿Qué te gustaría enseñarme este verano?").json()
    t2 = _idea(leo, tom, text="Siempre di gracias", category="Enseñanza").json()
    ids = lambda qs: [i["id"] for i in client.get(f"/api/ideas{qs}", headers=leo).json()]  # noqa: E731

    assert ids("") == [t2["id"], t1["id"], a2["id"], a1["id"]]          # de la más reciente a la más antigua
    assert ids(f"?person_id={ana['id']}") == [a2["id"], a1["id"]]
    assert ids("?category=experiencia") == [t1["id"], a1["id"]]         # sin distinguir mayúsculas
    assert ids(f"?person_id={tom['id']}&category=Experiencia") == [t1["id"]]
    assert ids(f"?person_id={ana['id']}&category=Enseñanza") == []
    # La búsqueda también mira la pregunta del día, y se combina con los demás filtros
    assert ids("?q=VERANO") == [t1["id"]]
    assert ids(f"?q=verano&person_id={ana['id']}") == []
    assert ids(f"?q=a&person_id={tom['id']}&category=Enseñanza") == [t2["id"]]
    # Filtrar por una persona que no es tuya no enseña nada de nadie
    otro = register("Otro Filtros", "otro.filtros@x.com")
    assert [i["id"] for i in client.get(f"/api/ideas?person_id={ana['id']}", headers=otro).json()] == []
    # Límites de los parámetros
    assert client.get("/api/ideas?q=" + "x" * 101, headers=leo).status_code == 422
    assert client.get("/api/ideas?category=" + "x" * 31, headers=leo).status_code == 422


def test_galeria_del_cofre_marca_los_destacados():
    mia = register("Mía Galería", "mia.galeria@x.com")
    nico = add_person(mia, "Nico", "hijo/a")
    normal = save(mia, "Un día cualquiera", people=[nico], kind="photo")
    hito = save(mia, "Primeros pasos", people=[nico], kind="photo", milestone="Primeros pasos")
    estrella = save(mia, "En la playa", people=[nico], kind="photo")
    client.put(f"/api/memories/{estrella['id']}/star", headers=mia, json={"starred": True})

    items = {i["memory_id"]: i for i in client.get(f"/api/memories/media?person_id={nico['id']}", headers=mia).json()}
    assert items[normal["id"]]["starred"] is False and items[normal["id"]]["milestone"] is None
    assert items[hito["id"]]["milestone"] == "Primeros pasos" and items[hito["id"]]["starred"] is False
    assert items[estrella["id"]]["starred"] is True

    # Al quitar la estrella deja de estar destacado
    client.put(f"/api/memories/{estrella['id']}/star", headers=mia, json={"starred": False})
    items = {i["memory_id"]: i for i in client.get(f"/api/memories/media?person_id={nico['id']}", headers=mia).json()}
    assert items[estrella["id"]]["starred"] is False


# ---------- Fase 2: registro nuevo y cofres de menores ----------
def _years_ago(years, days=0):
    from datetime import date, timedelta
    today = date.today()
    try:
        d = today.replace(year=today.year - years)
    except ValueError:
        d = today.replace(year=today.year - years, day=28)
    return (d + timedelta(days=days)).isoformat()


def test_registro_menor_de_edad_rechazado_en_el_servidor():
    from app.config import settings
    body = {"full_name": "Nico", "email": "nico.fase2@x.com", "password": PW, "accept_terms": True}
    # un día antes de cumplir la edad mínima
    r = client.post("/api/auth/register", json={**body, "birth_date": _years_ago(settings.min_account_age, days=1)})
    assert r.status_code == 422 and "requisitos de edad de tu país" in r.json()["detail"]
    assert client.post("/api/auth/register", json={**body, "birth_date": "2999-01-01"}).status_code == 422
    assert client.post("/api/auth/register", json=body).status_code == 422          # sin fecha
    # el día que la cumple, sí; la fecha queda guardada y el @usuario sale del correo
    r = client.post("/api/auth/register", json={**body, "birth_date": _years_ago(settings.min_account_age)})
    assert r.status_code == 201, r.text
    u = r.json()["user"]
    assert u["birth_date"] == _years_ago(settings.min_account_age)
    assert u["username"] == "nico.fase2" and u["onboarding_done"] is False
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.post("/api/me/onboarding", headers=h).json()["onboarding_done"] is True
    assert client.get("/api/me", headers=h).json()["onboarding_done"] is True
    assert client.get("/api/auth/config").json() == {
        "min_account_age": settings.min_account_age, "minor_access_age": settings.minor_access_age,
        "free_storage_gb": settings.free_storage_gb, "support_email": settings.support_email}


def test_los_usuarios_existentes_no_ven_el_onboarding():
    """La migración automática marca como terminadas las cuentas que ya existían."""
    from sqlalchemy import text
    from app.database import add_missing_columns, engine
    h = register("Antigua", "antigua@x.com")
    assert client.get("/api/me", headers=h).json()["onboarding_done"] is False
    # Simula una base de datos anterior al registro nuevo: sin la columna
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE users DROP COLUMN onboarding_done"))
    add_missing_columns()
    assert client.get("/api/me", headers=h).json()["onboarding_done"] is True
    with engine.begin() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM users WHERE onboarding_done IS NOT TRUE")).scalar() == 0
    # y una cuenta nueva sigue empezando con el registro a medias
    h2 = register("Nueva", "nueva.cuenta@x.com")
    assert client.get("/api/me", headers=h2).json()["onboarding_done"] is False


def test_cofre_de_hijo_con_marca_de_menor_y_apertura_estimada():
    from app.ages import add_years
    from app.config import settings
    from datetime import date
    h = register("Madre", "madre.menor@x.com")
    birth = _years_ago(3)
    kid = add_person(h, "Lía", "hijo/a", birth_date=birth)
    assert kid["is_minor"] is True and kid["minor_access_age"] == settings.minor_access_age
    assert kid["minor_opens_at"] == add_years(date.fromisoformat(birth), settings.minor_access_age).isoformat()
    sin_fecha = add_person(h, "Bebé", "hijo/a")
    assert sin_fecha["is_minor"] is True and sin_fecha["minor_opens_at"] is None
    mayor = add_person(h, "Hugo", "hijo/a", birth_date=_years_ago(settings.minor_access_age + 2))
    assert mayor["is_minor"] is False and mayor["minor_access_age"] is None
    pareja = add_person(h, "Leo", "pareja")
    assert pareja["is_minor"] is False
    # al editar: se puede desactivar o activar en hijo/a, nunca en otra relación
    body = {"name": "Hugo", "relation": "hijo/a", "birth_date": _years_ago(settings.minor_access_age + 2)}
    assert client.put(f"/api/people/{mayor['id']}", headers=h, json={**body, "is_minor": True}).json()["is_minor"] is True
    assert client.put(f"/api/people/{mayor['id']}", headers=h, json={**body, "is_minor": False}).json()["is_minor"] is False
    r = client.put(f"/api/people/{pareja['id']}", headers=h, json={"name": "Leo", "relation": "pareja", "is_minor": True})
    assert r.json()["is_minor"] is False
    # editar sin enviar la marca no la cambia
    r = client.put(f"/api/people/{kid['id']}", headers=h, json={"name": "Lía G.", "relation": "hijo/a", "birth_date": birth})
    assert r.json()["is_minor"] is True


def test_cofre_de_menor_no_se_conecta_por_usuario_ni_por_solicitud():
    padre = register("Padre", "padre.menor@x.com")
    otro = register("Otra", "otra.menor@x.com")
    kid = add_person(padre, "Teo", "hijo/a")
    me_otro = client.get("/api/me", headers=otro).json()
    me_padre = client.get("/api/me", headers=padre).json()
    # @usuario: el padre busca a alguien y quiere enlazarlo con el cofre del menor
    found = client.get("/api/connect/lookup", params={"q": "@" + me_otro["username"]}, headers=padre).json()
    r = client.post("/api/connect/requests", headers=padre,
                    json={"to_user_id": found["id"], "relation": "hijo/a", "person_id": kid["id"]})
    assert r.status_code == 403 and "invitación" in r.json()["detail"]
    # solicitud recibida: al aceptarla no puede vincularse con el cofre del menor
    req = client.post("/api/connect/requests", headers=otro,
                      json={"to_user_id": me_padre["id"], "relation": "padre/madre"}).json()
    r = client.post(f"/api/connect/requests/{req['id']}/accept", headers=padre,
                    json={"relation": "hijo/a", "person_id": kid["id"]})
    assert r.status_code == 403
    assert client.get(f"/api/people/{kid['id']}", headers=padre).json()["is_linked"] is False


def test_invitacion_de_un_solo_uso_anulable_y_que_conecta():
    padre = register("Papá Inv", "papa.inv@x.com")
    kid = add_person(padre, "Noa", "hijo/a", birth_date=_years_ago(5))
    pareja = add_person(padre, "Sara", "pareja")
    assert client.get(f"/api/people/{kid['id']}/invite", headers=padre).json() is None
    # solo para cofres de menor
    assert client.post(f"/api/people/{pareja['id']}/invite", headers=padre).status_code == 400
    inv = client.post(f"/api/people/{kid['id']}/invite", headers=padre).json()
    assert len(inv["code"]) == 9 and inv["url"].endswith("/invitacion/" + inv["code"].replace("-", ""))
    assert client.get(f"/api/people/{kid['id']}/invite", headers=padre).json()["code"] == inv["code"]
    # nadie más puede verla ni gestionarla
    extra = register("Ajena", "ajena.inv@x.com")
    assert client.get(f"/api/people/{kid['id']}/invite", headers=extra).status_code == 404
    # anular: el código deja de valer
    assert client.delete(f"/api/people/{kid['id']}/invite", headers=padre).status_code == 204
    assert client.get(f"/api/invites/{inv['code']}").status_code == 404
    hija = register("Noa Grande", "noa.inv@x.com")
    assert client.post(f"/api/invites/{inv['code']}/accept", headers=hija).status_code == 404
    # volver a generar: código nuevo; vista previa sin sesión (con o sin guion, en minúsculas)
    inv2 = client.post(f"/api/people/{kid['id']}/invite", headers=padre).json()
    assert inv2["code"] != inv["code"]
    p = client.get(f"/api/invites/{inv2['code'].lower()}").json()
    assert p["person_name"] == "Noa" and p["from_name"] == "Papá"
    # el propio padre no puede usarla
    assert client.post(f"/api/invites/{inv2['code']}/accept", headers=padre).status_code == 400
    # aceptar: conecta y quita la marca de menor
    r = client.post(f"/api/invites/{inv2['code'].replace('-', '')}/accept", headers=hija)
    assert r.status_code == 200, r.text
    mine = client.get(f"/api/people/{r.json()['person_id']}", headers=hija).json()
    assert mine["is_linked"] is True and mine["relation"] == "padre/madre"
    chest = client.get(f"/api/people/{kid['id']}", headers=padre).json()
    assert chest["is_linked"] is True and chest["is_minor"] is False
    # el padre ve "¡Tu cofre se ha abierto!" como en una conexión normal
    assert len(client.get("/api/connect/requests", headers=padre).json()["opened"]) == 1
    # un solo uso
    assert client.post(f"/api/invites/{inv2['code']}/accept", headers=extra).status_code == 404
    assert client.get(f"/api/invites/{inv2['code']}").status_code == 404


# ---------- Bloque A: registro según el Manual Maestro ----------
def test_registro_completo_en_el_orden_nuevo():
    """Lo que envía la app: cuenta (sin nombre) → persona y primer recuerdo del borrador → datos personales → cofre."""
    birth = _years_ago(30)
    r = client.post("/api/auth/register", json={
        "email": "Marta.Ruiz@x.com", "password": "clave1234", "birth_date": birth, "accept_terms": True})
    assert r.status_code == 201, r.text
    u = r.json()["user"]
    # nombre provisional sacado del correo hasta los datos personales; todavía sin guía
    assert u["full_name"] == "Marta" and u["username"] == "marta.ruiz"
    assert u["onboarding_done"] is False and u["onboarding_tour_pending"] is False
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}

    kid = add_person(h, "Lía", "hijo/a", nickname="Lili", birth_date=_years_ago(3))
    assert kid["is_minor"] is True
    up = client.post("/api/uploads", headers=h, json={"kind": "photo", "content_type": "image/jpeg", "size": 9}).json()
    put = client.put(up["upload_url"], headers=up.get("headers") or {}, content=b"\xff\xd8\xff fake")
    assert put.status_code < 300, put.text
    key = up.get("key") or put.json()["key"]
    r = client.post("/api/memories", headers=h, data={
        "kind": "photo", "title": "Nuestro primer recuerdo", "person_ids": str(kid["id"]),
        "media_keys": json.dumps([{"key": key, "kind": "photo"}])})
    assert r.status_code == 201, r.text

    r = client.patch("/api/me", headers=h, json={
        "full_name": "Marta Ruiz", "username": "martita", "birth_date": None, "bio": "Mamá de Lía"})
    assert r.status_code == 200, r.text
    assert r.json()["bio"] == "Mamá de Lía" and r.json()["birth_date"] is None
    # al terminar queda pendiente la guía del cofre (Bloque B); repetirlo no cambia nada
    for _ in range(2):
        u = client.post("/api/me/onboarding", headers=h).json()
        assert u["onboarding_done"] is True and u["onboarding_tour_pending"] is True
    # el cofre al que se entra ya tiene el primer recuerdo
    chest = client.get(f"/api/memories?person_id={kid['id']}", headers=h).json()
    assert [m["title"] for m in chest] == ["Nuestro primer recuerdo"]


def test_contrasena_con_letras_y_numeros():
    body = {"birth_date": ADULT, "accept_terms": True}
    for i, (pw, ok) in enumerate([("clave1234", True), ("ÑANDÚES12", True), ("solamenteletras", False),
                                  ("1234567890", False), ("corta1", False)]):
        r = client.post("/api/auth/register", json={**body, "email": f"pw{i}@x.com", "password": pw})
        assert (r.status_code == 201) is ok, (pw, r.text)
    # el correo sin letras seguidas usa el @usuario como nombre provisional
    r = client.post("/api/auth/register", json={**body, "email": "a1@x.com", "password": PW})
    assert r.json()["user"]["full_name"] == r.json()["user"]["username"]


def test_las_cuentas_anteriores_no_tienen_la_guia_pendiente():
    from sqlalchemy import text
    from app.database import add_missing_columns, engine
    h = register("Veterana", "veterana@x.com")
    client.post("/api/me/onboarding", headers=h)
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE users DROP COLUMN onboarding_tour_pending"))
    add_missing_columns()
    me = client.get("/api/me", headers=h).json()
    assert me["onboarding_done"] is True and me["onboarding_tour_pending"] is False


def test_la_guia_del_cofre_se_apaga_al_terminarla_o_saltarla():
    h = register("Guía", "guia@x.com")
    # con el registro a medias no hay guía, y apagarla no rompe nada
    assert client.post("/api/me/tour/done", headers=h).json()["onboarding_tour_pending"] is False
    assert client.post("/api/me/onboarding", headers=h).json()["onboarding_tour_pending"] is True
    assert client.get("/api/me", headers=h).json()["onboarding_tour_pending"] is True
    for _ in range(2):   # "Ir al inicio" o "Saltar guía" (repetirlo no cambia nada)
        r = client.post("/api/me/tour/done", headers=h)
        assert r.status_code == 200 and r.json()["onboarding_tour_pending"] is False
    # no vuelve sola: ni al entrar otra vez ni al repetir el final del registro
    assert client.get("/api/me", headers=h).json()["onboarding_tour_pending"] is False
    assert client.post("/api/me/onboarding", headers=h).json()["onboarding_tour_pending"] is False
    assert client.post("/api/me/tour/done").status_code == 401


def test_el_calendario_del_cofre_solo_trae_lo_de_esa_persona():
    """Lo que pide el calendario de un cofre: la persona, sus recuerdos y las cápsulas con ella."""
    h = register("Calendario", "calendario.cofre@x.com")
    lia = add_person(h, "Lía", "hijo/a", birth_date=_years_ago(3))
    ana = add_person(h, "Ana", "padre/madre", birth_date=_years_ago(60))
    for title, ids in [("Solo Lía", [lia["id"]]), ("Solo Ana", [ana["id"]]), ("Las dos", [lia["id"], ana["id"]]), ("Nadie", [])]:
        r = client.post("/api/memories", headers=h, data={
            "kind": "text", "title": title, "description": "x", "happened_on": "2026-12-05", "person_ids": ",".join(map(str, ids))})
        assert r.status_code == 201, r.text
    for p in (lia, ana):
        r = client.post("/api/capsules", headers=h, json={"title": f"Para {p['name']}", "message": "Hola", "person_id": p["id"],
                                                          "open_at": "2099-01-01T09:00:00Z", "timezone": "Europe/Madrid"})
        assert r.status_code == 201, r.text
    mem = client.get(f"/api/memories?limit=500&person_id={lia['id']}", headers=h).json()
    assert {m["title"] for m in mem} == {"Solo Lía", "Las dos"}
    caps = client.get(f"/api/capsules?person_id={lia['id']}", headers=h).json()
    assert [c["title"] for c in caps["sent"]] == ["Para Lía"] and caps["received"] == []
    # el cofre de otra cuenta no se puede consultar
    otra = register("Otra", "otra.calendario@x.com")
    for url in (f"/api/people/{lia['id']}", f"/api/memories?person_id={lia['id']}", f"/api/capsules?person_id={lia['id']}"):
        assert client.get(url, headers=otra).status_code == 404, url
