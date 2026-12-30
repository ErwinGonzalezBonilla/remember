"""Fase 4: Colección (vista previa de enlaces, protección SSRF, migración de canciones) y Recomendaciones."""
import json
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from test_flujo import ADULT, add_person, client, connect_users, register, save

from app import linkpreview as lp
from app import recommendations as rec
from app.i18n import tr


# ---------- Red simulada ----------
PUBLIC = "93.184.216.34"


def fake_dns(table):
    def resolve(host, port):
        if host in table:
            return table[host]
        try:   # una IP escrita tal cual se "resuelve" a sí misma
            import ipaddress
            return [str(ipaddress.ip_address(host.strip("[]")))]
        except ValueError:
            raise lp.FetchError(f"No se encontró {host}")
    return resolve


def fake_web(pages, calls):
    """pages: {(host, path_con_query): (estado, cabeceras, cuerpo)}. Guarda en calls cada (host, ip)."""
    def request(u, ip, deadline):
        calls.append((u.hostname, ip))
        path = (u.path or "/") + (f"?{u.query}" if u.query else "")
        for (host, prefix), resp in pages.items():
            if host == u.hostname and path.startswith(prefix):
                status, headers, body = resp
                return status, {k.lower(): v for k, v in headers.items()}, body.encode() if isinstance(body, str) else body
        return 404, {}, b""
    return request


# ---------- Vista previa ----------
def test_vista_previa_con_oembed_simulado(monkeypatch):
    calls = []
    monkeypatch.setattr(lp, "resolve", fake_dns({"www.youtube.com": [PUBLIC], "vimeo.com": [PUBLIC],
                                                 "open.spotify.com": [PUBLIC], "blog.example.com": [PUBLIC]}))
    yt = {"title": "Nuestra canción", "author_name": "Grupo", "thumbnail_url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"}
    vimeo = {"title": "Aprende sobre las emociones", "thumbnail_url": "https://i.vimeocdn.com/video/1.jpg", "duration": 504,
             "description": "Un video muy bueno"}
    html = """<html><head><title>Otro título</title>
      <meta property="og:title" content="Finanzas para tu futuro &amp; más">
      <meta property="og:description" content="Consejos simples">
      <meta property="og:image" content="/img/portada.jpg">
      <meta property="og:site_name" content="El Blog">
      <meta property="og:video:duration" content="PT12M8S"></head><body><meta property="og:title" content="no"></body></html>"""
    monkeypatch.setattr(lp, "_request", fake_web({
        ("www.youtube.com", "/oembed"): (200, {"Content-Type": "application/json"}, json.dumps(yt)),
        ("vimeo.com", "/api/oembed.json"): (200, {"Content-Type": "application/json"}, json.dumps(vimeo)),
        ("open.spotify.com", "/oembed"): (500, {}, ""),
        ("blog.example.com", "/finanzas"): (200, {"Content-Type": "text/html; charset=utf-8"}, html),
    }, calls))

    ana = register("Ana Preview", "ana.preview@x.com")
    r = client.post("/api/collection/preview", headers=ana, json={"url": "https://youtu.be/dQw4w9WgXcQ"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert (j["title"], j["artist"], j["source"], j["provider"], j["category"], j["found"]) == (
        "Nuestra canción", "Grupo", "YouTube", "youtube", "videos", True)
    assert j["thumbnail_url"].startswith("https://i.ytimg.com/") and j["embed_url"].endswith("/dQw4w9WgXcQ")

    j = client.post("/api/collection/preview", headers=ana, json={"url": "https://vimeo.com/76979871"}).json()
    assert (j["title"], j["duration"], j["description"], j["embed_url"]) == (
        "Aprende sobre las emociones", 504, "Un video muy bueno", "https://player.vimeo.com/video/76979871")

    j = client.post("/api/collection/preview", headers=ana, json={"url": "https://blog.example.com/finanzas"}).json()
    assert j["title"] == "Finanzas para tu futuro & más" and j["description"] == "Consejos simples"
    assert j["thumbnail_url"] == "https://blog.example.com/img/portada.jpg"
    assert (j["source"], j["duration"], j["category"], j["embed_url"]) == ("El Blog", 728, "otros", None)

    # Si el servicio falla, se guarda igual: la URL como título
    url = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"
    j = client.post("/api/collection/preview", headers=ana, json={"url": url}).json()
    assert (j["found"], j["title"], j["source"], j["category"]) == (False, url, "Spotify", "musica")
    person = add_person(ana, "Leo", "hijo/a", birth_date="2020-01-01")
    r = client.post(f"/api/people/{person['id']}/collection", headers=ana, json={"url": url, "category": "musica"})
    assert r.status_code == 201 and r.json()["title"] == url and r.json()["embed_url"].startswith("https://open.spotify.com/embed/")

    # Al guardar no se vuelve a descargar lo que ya se vio en la vista previa (caché)
    before = len(calls)
    r = client.post(f"/api/people/{person['id']}/collection", headers=ana,
                    json={"url": "https://blog.example.com/finanzas", "category": "aprendizaje", "note": "Para cuando cobres"})
    assert r.status_code == 201 and r.json()["title"] == "Finanzas para tu futuro & más" and len(calls) == before
    assert client.post("/api/collection/preview", json={"url": url}).status_code == 401


# ---------- Límite de vistas previas ----------
def test_limite_de_vistas_previas_por_usuario(monkeypatch):
    from app.routers import collection as col
    monkeypatch.setattr(col, "PREVIEWS_PER_HOUR", 3)
    lia = register("Lia Limite", "lia.limite@x.com")
    teo = register("Teo Limite", "teo.limite@x.com")
    p = add_person(lia, "Teo", "amistad")
    pv = lambda h, n: client.post("/api/collection/preview", headers=h, json={"url": f"https://example.org/pagina-{n}"})
    for n in range(3):
        assert pv(lia, n).status_code == 200
    r = pv(lia, 99)
    assert r.status_code == 429 and r.json()["detail"].startswith("Espera un poco antes de añadir más enlaces")
    # Guardar un enlace nuevo también descarga su vista previa: cuenta y queda bloqueado igual
    r = client.post(f"/api/people/{p['id']}/collection", headers=lia, json={"url": "https://example.org/otra", "category": "otros"})
    assert r.status_code == 429
    # El límite es por usuario: a otra persona no le afecta
    assert pv(teo, 1).status_code == 200
    # Pasada la hora, vuelve a poder (los registros viejos se borran)
    from app.database import SessionLocal
    from app.models import LinkPreviewLog
    lia_id = client.get("/api/me", headers=lia).json()["id"]
    with SessionLocal() as db:
        db.query(LinkPreviewLog).filter_by(user_id=lia_id).update(
            {LinkPreviewLog.created_at: datetime.now(timezone.utc) - timedelta(hours=1, minutes=1)})
        db.commit()
    assert pv(lia, 100).status_code == 200
    with SessionLocal() as db:
        assert db.query(LinkPreviewLog).filter_by(user_id=lia_id).count() == 1


def test_lo_que_esta_en_cache_no_cuenta(monkeypatch):
    from app.routers import collection as col
    monkeypatch.setattr(col, "PREVIEWS_PER_HOUR", 1)
    monkeypatch.setattr(lp, "resolve", fake_dns({"cache.example": [PUBLIC]}))
    monkeypatch.setattr(lp, "_request", fake_web({("cache.example", "/"): (200, {"Content-Type": "text/html"},
                                                                         "<title>Una página</title>")}, []))
    ana = register("Ana Cache", "ana.cache@x.com")
    p = add_person(ana, "Leo", "amistad")
    url = "https://cache.example/"
    assert client.post("/api/collection/preview", headers=ana, json={"url": url}).json()["title"] == "Una página"
    # Misma URL: ya está en la caché, no descarga ni cuenta (ni al verla otra vez ni al guardarla)
    assert client.post("/api/collection/preview", headers=ana, json={"url": url}).status_code == 200
    assert client.post(f"/api/people/{p['id']}/collection", headers=ana, json={"url": url, "category": "otros"}).status_code == 201
    assert client.post("/api/collection/preview", headers=ana, json={"url": "https://cache.example/otra"}).status_code == 429


# ---------- SSRF ----------
@pytest.mark.parametrize("url", [
    "http://localhost/", "http://127.0.0.1:80/admin", "http://10.0.0.5/", "http://10.255.1.1/x",
    "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://192.168.1.1/", "http://172.16.0.1/",
    "http://100.64.0.1/", "http://0.0.0.0/", "http://[::ffff:127.0.0.1]/", "http://intranet.example/",
    "https://example.com:22/", "file:///etc/passwd", "gopher://example.com/", "http://user:pw@example.com/",
])
def test_ssrf_bloqueado(monkeypatch, url):
    calls = []
    monkeypatch.setattr(lp, "resolve", fake_dns({"localhost": ["127.0.0.1"], "intranet.example": [PUBLIC, "10.1.2.3"],
                                                 "example.com": [PUBLIC]}))
    monkeypatch.setattr(lp, "_request", fake_web({}, calls))
    with pytest.raises(lp.Blocked):
        lp.safe_get(url)
    assert calls == []   # ni siquiera se conecta


def test_ssrf_redireccion_a_ip_privada(monkeypatch):
    calls = []
    monkeypatch.setattr(lp, "resolve", fake_dns({"public.example": [PUBLIC], "interno.example": ["10.0.0.7"]}))
    monkeypatch.setattr(lp, "_request", fake_web({
        ("public.example", "/a"): (302, {"Location": "http://10.0.0.5/secreto"}, ""),
        ("public.example", "/b"): (301, {"Location": "http://interno.example/"}, ""),
        ("public.example", "/c"): (307, {"Location": "http://169.254.169.254/latest/meta-data/"}, ""),
        ("public.example", "/bucle"): (302, {"Location": "/bucle"}, ""),
    }, calls))
    for path in ("/a", "/b", "/c"):
        calls.clear()
        with pytest.raises(lp.Blocked):
            lp.safe_get(f"http://public.example{path}")
        assert calls == [("public.example", PUBLIC)]   # el salto a la red interna nunca se pide
    with pytest.raises(lp.FetchError):
        lp.safe_get("http://public.example/bucle")
    # La vista previa no revienta: se queda con la URL como título
    j = lp.preview("http://public.example/a")
    assert j["found"] is False and j["title"] == "http://public.example/a"


def test_ssrf_conecta_a_la_ip_comprobada(monkeypatch):
    """La conexión va a la IP que se comprobó (sin volver a preguntar al DNS) y se lee como mucho 1 MB."""
    import socket
    monkeypatch.setattr(lp, "resolve", fake_dns({"public.example": [PUBLIC]}))
    seen = []

    def fake_connect(addr, timeout=None, *a, **k):
        seen.append(addr)
        raise OSError("sin red")
    monkeypatch.setattr(socket, "create_connection", fake_connect)
    with pytest.raises(lp.FetchError):
        lp.safe_get("http://public.example/")
    assert seen == [(PUBLIC, 80)]
    assert lp.MAX_BYTES == 1_000_000 and lp.TIMEOUT == 3.0


# ---------- Migración de canciones ----------
def test_migracion_de_canciones_sin_perdidas():
    from app.database import SessionLocal
    from app.models import CollectionItem, Song
    from app.routers.collection import migrate_songs

    eva = register("Eva Migra", "eva.migra@x.com")
    gus = register("Gus Migra", "gus.migra@x.com")
    gus_p = add_person(eva, "Gus", "pareja")
    connect_users(gus, eva, gus_p)
    eva_id = client.get("/api/me", headers=eva).json()["id"]
    when = datetime(2025, 6, 1, 12, 0, tzinfo=timezone.utc)
    with SessionLocal() as db:
        songs = [Song(author_id=eva_id, person_id=gus_p["id"], title="Perfect", artist="Ed Sheeran",
                      url="https://youtu.be/dQw4w9WgXcQ", note="La de nuestra boda", created_at=when),
                 Song(author_id=eva_id, person_id=gus_p["id"], title="Nuestra", artist=None,
                      url="https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", note=None, created_at=when + timedelta(days=1))]
        db.add_all(songs)
        db.commit()
        ids = [s.id for s in songs]
        assert migrate_songs(db) >= 2
        assert migrate_songs(db) == 0          # se puede repetir sin duplicar
        items = {i.song_id: i for i in db.scalars(__import__("sqlalchemy").select(CollectionItem)
                                                  .where(CollectionItem.song_id.in_(ids)))}
        assert len(items) == 2
        for s in songs:
            i = items[s.id]
            assert (i.author_id, i.person_id, i.title, i.artist, i.url, i.note, i.category) == (
                s.author_id, s.person_id, s.title, s.artist, s.url, s.note, "musica")
            assert i.created_at.replace(tzinfo=timezone.utc) == s.created_at.replace(tzinfo=timezone.utc)
        assert db.get(Song, ids[0]) is not None   # la tabla vieja se conserva
    # Se ven en la Colección de los dos
    lista = client.get(f"/api/people/{gus_p['id']}/collection", headers=eva).json()
    assert [(x["title"], x["artist"], x["category"], x["source"]) for x in lista] == [
        ("Nuestra", None, "musica", "Spotify"), ("Perfect", "Ed Sheeran", "musica", "YouTube")]
    assert lista[1]["thumbnail_url"] == "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
    eva_en_gus = client.get("/api/people", headers=gus).json()[0]
    assert len(client.get(f"/api/people/{eva_en_gus['id']}/collection", headers=gus).json()) == 2


def test_coleccion_solo_los_dos_del_cofre():
    a = register("Ana Vis", "ana.vis@x.com")
    b = register("Bea Vis", "bea.vis@x.com")
    c = register("Cris Vis", "cris.vis@x.com")
    b_p = add_person(a, "Bea", "amistad")
    connect_users(b, a, b_p)
    # Cris también tiene a Ana en su lista, pero no comparte cofre con Bea
    c_p = add_person(c, "Ana", "amistad")
    connect_users(a, c, c_p)
    item = client.post(f"/api/people/{b_p['id']}/collection", headers=a,
                       json={"url": "https://example.org/receta", "category": "otros", "note": "Para Bea"}).json()
    c_en_a = next(p for p in client.get("/api/people", headers=a).json() if p["name"].startswith("Cris"))
    assert client.get(f"/api/people/{c_en_a['id']}/collection", headers=a).json() == []
    ana_en_c = client.get("/api/people", headers=c).json()[0]
    assert client.get(f"/api/people/{ana_en_c['id']}/collection", headers=c).json() == []
    assert client.get(f"/api/people/{b_p['id']}/collection", headers=c).status_code == 404
    ana_en_b = client.get("/api/people", headers=b).json()[0]
    assert [x["id"] for x in client.get(f"/api/people/{ana_en_b['id']}/collection", headers=b).json()] == [item["id"]]
    # Cris no recibe aviso; Bea sí
    assert not any(n["kind"] == "collection" for n in client.get("/api/notifications", headers=c).json()["items"])
    assert any(n["kind"] == "collection" for n in client.get("/api/notifications", headers=b).json()["items"])


# ---------- Reglas de recomendación (con datos de prueba) ----------
TODAY = date(2026, 12, 20)


def mem(id, kind="photo", day=None, created=None, milestone=None, title="Un recuerdo"):
    created = created or datetime(2026, 12, 1, tzinfo=timezone.utc)
    return SimpleNamespace(id=id, kind=kind, happened_on=day, created_at=created, milestone=milestone, title=title)


def ctx(memories=(), asked=(), **person):
    p = SimpleNamespace(id=7, name="Allison Flores", relation="amistad", birth_date=None, special_date=None,
                        special_label=None)
    p.__dict__.update(person)
    return rec.Ctx(person=p, name="Allison", today=TODAY, memories=list(memories), asked=set(asked))


def test_regla_fechas_proximas():
    r = rec.upcoming_dates(ctx(birth_date=date(1990, 1, 1)))
    assert [(x.key, x.title, x.urgency) for x in r] == [("birthday-2027", "Su cumpleaños es en 12 días (cumple 37)", 12)]
    assert r[0].to == "/capsulas/nueva?persona=7&fecha=2027-01-01" and r[0].cta == "Crear cápsula"
    r = rec.upcoming_dates(ctx(relation="pareja", special_date=date(2015, 12, 21)))
    assert r[0].title == "Vuestro aniversario es mañana (11 años)" and r[0].key == "special-2026"
    assert rec.upcoming_dates(ctx(special_date=date(2015, 12, 20), special_label="El día que nos conocimos"))[0].title.startswith(
        "El día que nos conocimos es hoy")
    assert rec.upcoming_dates(ctx(birth_date=date(1990, 3, 1))) == []   # lejos todavía


def test_regla_hace_un_anio():
    memories = [mem(1, day=date(2025, 12, 20), title="La nieve"), mem(2, day=date(2023, 12, 20)), mem(3, day=date(2025, 12, 19))]
    r = rec.a_year_ago(ctx(memories))
    assert [(x.key, x.title, x.to) for x in r] == [("otd-1-2026", "Hace un año…", "/recuerdo/1")]
    assert "«La nieve»" in r[0].text
    assert rec.a_year_ago(ctx([mem(2, day=date(2023, 12, 20))]))[0].title == "Hace 3 años…"
    assert rec.a_year_ago(ctx([mem(4, day=date(2026, 12, 20))])) == []   # el de hoy no cuenta


def test_regla_hitos_por_edad():
    baby = dict(relation="hijo/a", birth_date=date(2025, 12, 5))      # 12 meses
    r = rec.child_milestones(ctx(**baby))
    assert [x.key for x in r] == ["milestone-primer-diente", "milestone-primeros-pasos", "milestone-primera-palabra"]
    assert r[1].title == "Allison tiene 12 meses: ¿ya ha dado sus primeros pasos?"
    assert r[1].to == "/recuerdos/nuevo?persona=7&hito=Primeros+pasos"
    # Los ya guardados como hito no salen
    r = rec.child_milestones(ctx([mem(1, milestone="Primeros pasos"), mem(2, milestone="primer diente")], **baby))
    assert [x.key for x in r] == ["milestone-primera-palabra"]
    assert [x.key for x in rec.child_milestones(ctx(relation="hijo/a", birth_date=date(2023, 6, 1)))] == ["milestone-primer-dia-de-cole"]
    assert rec.child_milestones(ctx(relation="amistad", birth_date=date(2025, 12, 5))) == []   # solo hijo/hija
    assert rec.child_milestones(ctx(relation="hijo/a")) == []                                  # sin fecha de nacimiento
    assert rec.child_milestones(ctx(relation="hijo/a", birth_date=date(2010, 1, 1))) == []


def test_regla_tiempo_sin_guardar():
    old = mem(9, created=datetime(2026, 10, 10, tzinfo=timezone.utc))
    r = rec.quiet_time(ctx([old, mem(8, created=datetime(2026, 9, 1, tzinfo=timezone.utc))]))
    assert [(x.key, x.title) for x in r] == [("quiet-9", "Hace 2 meses que no guardas nada con Allison")]
    assert rec.quiet_time(ctx([mem(1, created=datetime(2026, 12, 1, tzinfo=timezone.utc))])) == []
    r = rec.quiet_time(ctx())
    assert r[0].key == "empty" and r[0].to == "/recuerdos/nuevo?persona=7"


def test_regla_faltan_tipos():
    r = rec.missing_kinds(ctx([mem(1, "photo"), mem(2, "video")]))
    assert [(x.key, x.title, x.to) for x in r] == [
        ("missing-audio", "Aún no tienes ningún audio con Allison: graba su voz", "/recuerdos/nuevo?persona=7&tipo=audio"),
        ("missing-text", "Aún no tienes ninguna carta con Allison: escríbele unas palabras", "/recuerdos/nuevo?persona=7&tipo=text")]
    assert rec.missing_kinds(ctx()) == []    # cofre vacío: ya sale "empty"


def test_regla_preguntas():
    r = rec.questions(ctx(relation="pareja"))
    assert len(r) == 2 and all(x.question and x.to is None and x.cta == "Responder" for x in r)
    assert all("{name}" not in x.title for x in r)
    assert all(x.title in [tr(f"preguntas.pareja-{i}", name="Allison") for i in range(rec.PER_BANK)] for x in r)
    # Una pregunta ya respondida como idea en este cofre no vuelve a salir
    r2 = rec.questions(ctx(asked={r[0].title}, relation="pareja"))
    assert r[0].title not in [x.title for x in r2] and len(r2) == 2
    assert rec.questions(ctx(relation="otro"))[0].title in [tr(f"preguntas.general-{i}", name="Allison") for i in range(rec.PER_BANK)]


def test_claves_validas_para_la_url():
    """Todas las keys sirven tal cual en /recommendations/{key}/dismiss."""
    import re
    from app.routers.recommendations import KEY
    for relation in ["pareja", "hijo/a", "padre/madre", "hermano/a", "abuelo/a", "familia", "amistad", "compañero/a", "otro"]:
        for birth in (None, date(2025, 12, 5), date(2023, 6, 1)):
            c = ctx([mem(1, day=date(2025, 12, 20)), mem(2, created=datetime(2026, 9, 1, tzinfo=timezone.utc))],
                    relation=relation, birth_date=birth, special_date=date(2015, 12, 25))
            for r in rec.all_recommendations(c) + rec.all_recommendations(ctx(relation=relation)):
                assert KEY.match(r.key) and re.fullmatch(r"[a-z0-9-]+", r.key), r.key


def test_recomendaciones_orden_limite_y_descartar():
    ana = register("Ana Recs", "ana.recs@x.com")
    hoy = datetime.now(timezone.utc).date()
    special = hoy + timedelta(days=5)
    special = special.replace(year=2020, day=min(special.day, 28))   # dentro de unos 5 días, hace unos años
    p = add_person(ana, "Allison Flores", "hijo/a", birth_date=(hoy - timedelta(days=300)).isoformat(),  # ~10 meses
                   special_date=special.isoformat(), special_label="Día de la adopción")
    save(ana, "Primera foto", [p], kind="photo")
    url = f"/api/people/{p['id']}/recommendations"
    r = client.get(url, headers=ana, params={"hoy": hoy.isoformat()})
    assert r.status_code == 200, r.text
    recs = r.json()
    assert len(recs) == 6                                        # como mucho 6
    assert recs[0]["key"].startswith("special-")                 # las fechas próximas, primero
    assert any(x["key"].startswith("milestone-") for x in recs)
    assert any(x["key"] == "missing-audio" for x in recs)
    # Descartar persiste (y no afecta a otra persona); "Ya lo hice" también
    k = recs[1]["key"]
    assert client.post(f"{url}/{k}/dismiss", headers=ana, json={}).status_code == 204
    assert client.post(f"{url}/{k}/dismiss", headers=ana, json={}).status_code == 204   # repetirlo no falla
    assert client.post(f"{url}/{recs[0]['key']}/dismiss", headers=ana, json={"done": True}).status_code == 204
    keys = [x["key"] for x in client.get(url, headers=ana).json()]
    assert k not in keys and recs[0]["key"] not in keys
    from app.database import SessionLocal
    from app.models import RecommendationDismissal
    with SessionLocal() as db:
        reasons = {d.key: d.reason for d in db.query(RecommendationDismissal).filter_by(person_id=p["id"])}
    assert reasons == {k: "dismissed", recs[0]["key"]: "done"}
    # Solo en tus cofres
    otro = register("Otro Recs", "otro.recs@x.com")
    assert client.get(url, headers=otro).status_code == 404
    assert client.post(f"{url}/{k}/dismiss", headers=otro, json={}).status_code == 404
    assert client.post(f"{url}/MAL%20key/dismiss", headers=ana, json={}).status_code == 422
    # Una fecha "hoy" absurda se ignora (se usa la del servidor)
    assert client.get(url, headers=ana, params={"hoy": "2001-01-01"}).status_code == 200
    # Al borrar la persona se borran sus descartes
    assert client.delete(f"/api/people/{p['id']}", headers=ana).status_code == 204
    with SessionLocal() as db:
        assert db.query(RecommendationDismissal).filter_by(person_id=p["id"]).count() == 0


def test_cumple_adulto_en_banner():
    """Comprobación rápida del flujo con un adulto conectado: no hay hitos de infancia."""
    a = register("Ana Banner", "ana.banner@x.com")
    p = add_person(a, "Tío Juan", "familia", birth_date=ADULT)
    keys = [x["key"] for x in client.get(f"/api/people/{p['id']}/recommendations", headers=a).json()]
    assert "empty" in keys and not any(k.startswith("milestone-") for k in keys)
