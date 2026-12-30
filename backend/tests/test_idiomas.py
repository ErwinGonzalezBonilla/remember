"""La app en español e inglés: los errores en el idioma de quien pide; los correos y avisos, en el de quien los recibe."""
import json
import re
import string
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from test_flujo import ADULT, PW, _connect, add_person, client, register, save

from app import i18n, push
from app import recommendations as rec
from app.i18n import catalog, tr
from app.models import AppSetting  # noqa: F401 - registra las tablas

EN = {"Accept-Language": "en"}


def signup(email, language=None, name="Eva Idioma", headers=None):
    body = {"full_name": name, "email": email, "password": PW, "birth_date": ADULT, "accept_terms": True}
    r = client.post("/api/auth/register", json=body | ({"language": language} if language else {}), headers=headers or {})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json()["user"]


def fields(text):
    return {f for _, f, _, _ in string.Formatter().parse(text) if f}


def test_los_idiomas_tienen_las_mismas_claves_y_valores():
    es = catalog("es")
    for lang in i18n.LANGUAGES:
        other = catalog(lang)
        assert other.keys() == es.keys(), lang
        for key, text in es.items():
            assert other[key].strip(), key
            assert fields(other[key]) == fields(text), key
            assert re.findall(r"</?\w+>", other[key]) == re.findall(r"</?\w+>", text), key
    for key, text in catalog("en").items():
        if not key.startswith("ciudades."):
            assert not re.search(r"[¿¡ñáéíóú«»]|\b(el|los|las|una|tu|para|con|que)\b", text, re.I), key


def test_las_claves_que_usa_el_codigo_existen_y_no_sobra_ninguna():
    code = "\n".join(p.read_text(encoding="utf-8") for p in Path(i18n.__file__).parent.parent.rglob("*.py"))
    groups = {k.split(".")[0] for k in catalog("es")}
    used = {k for k in re.findall(r'"([a-z]+\.[\w-]+)"', code) if k.split(".")[0] in groups}
    prefixes = {k for k in re.findall(r'"([a-z]+\.[\w-]*)(?:\{|" \+)', code) if k.split(".")[0] in groups}
    bases = {re.sub(r"_(one|other)$", "", k) for k in catalog("es")}
    assert {k for k in used if k not in bases and k not in prefixes} == set()
    assert {k for k in bases if k not in used and not any(k.startswith(p) for p in prefixes)} == set()


def test_no_quedan_mensajes_escritos_a_mano():
    """HTTPException y ValueError que ve la gente, y los textos de correos y avisos, salen siempre de app/i18n."""
    found = []
    skip = {"linkpreview.py", "config.py", "database.py"}   # sus mensajes son internos (log o arranque)
    for p in Path(i18n.__file__).parent.parent.rglob("*.py"):
        if p.name in skip:
            continue
        for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            if re.search(r'(HTTPException\([^#]*?,|raise ValueError\(|send_push\(.*\],|"detail": ?|"message": ?)\s*f?"[^"]*[a-záéíóú]', line):
                found.append(f"{p.name}:{n} {line.strip()}")
    internal = ("Falta CRON_SECRET.", "No autorizado.", "sin Range")     # solo los ven el cron o el log
    assert [f for f in found if not any(i in f for i in internal)] == []


@pytest.mark.parametrize("header, lang", [
    (None, "es"), ("", "es"), ("*", "es"), ("es", "es"), ("es-MX,es;q=0.9,en;q=0.8", "es"),
    ("en-US,en;q=0.9", "en"), ("fr-FR,fr;q=0.9", "en")])
def test_idioma_de_la_peticion(header, lang):
    assert i18n.match(header) == lang


def test_errores_en_el_idioma_de_quien_pide():
    bad = {"email": "nadie@x.com", "password": "nada12345"}
    assert client.post("/api/auth/login", json=bad).json()["detail"] == "Correo o contraseña incorrectos."
    assert client.post("/api/auth/login", json=bad, headers=EN).json()["detail"] == "Incorrect email or password."
    # Validación del formulario, también la que hace el esquema
    r = client.post("/api/auth/register", headers=EN, json={"full_name": "Ana", "email": "a@x.com", "password": "corta",
                                                            "birth_date": ADULT, "accept_terms": True})
    assert r.json()["detail"] == "Your password must have at least 8 characters, a number."
    r = client.post("/api/auth/register", headers=EN, json={"email": "no-es-correo", "password": PW})
    assert r.json()["detail"] == "Enter a valid email."
    # Y la siguiente petición sin cabecera vuelve al español
    assert client.get("/api/me").status_code in (401, 403)
    assert client.post("/api/auth/login", json=bad).json()["detail"] == "Correo o contraseña incorrectos."


def test_el_idioma_se_guarda_en_la_cuenta():
    h, user = signup("idioma.guarda@x.com")
    assert user["language"] is None                      # la app guarda entonces el del móvil
    r = client.patch("/api/me/preferences", headers=h, json={"language": "en"})
    assert r.status_code == 200 and r.json()["language"] == "en"
    assert client.get("/api/me", headers=h).json()["language"] == "en"
    client.patch("/api/me/preferences", headers=h, json={"daily_questions": False})      # otra preferencia no lo toca
    assert client.get("/api/me", headers=h).json()["language"] == "en"
    assert client.patch("/api/me/preferences", headers=h, json={"language": "xx"}).status_code == 422
    assert signup("idioma.registro@x.com", "en")[1]["language"] == "en"


def test_correos_de_la_cuenta_en_su_idioma(mails):
    h, _ = signup("mail.en@x.com", "en")
    to, subject, text = mails[-1]
    assert (to, subject) == ("mail.en@x.com", "Welcome to REHOMI")
    assert "Hi Eva! Welcome to REHOMI" in text and "Save my first memory" in text
    # Recuperar la contraseña: aunque se pida desde un móvil en español
    client.post("/api/auth/forgot-password", json={"email": "mail.en@x.com"}, headers={"Accept-Language": "es"})
    to, subject, text = mails[-1]
    assert re.fullmatch(r"\d{6} is your Rehomi code", subject) and "expires in 15 minutes" in text
    # Cambio de correo: el código al nuevo y el aviso al antiguo
    client.post("/api/me/email", headers=h, json={"new_email": "mail.en2@x.com", "password": PW})
    assert mails[-1][0] == "mail.en2@x.com" and "Confirm your new email" in mails[-1][2]
    client.post("/api/me/email/confirm", headers=h, json={"code": mails[-1][1][:6]})
    assert mails[-1][:2] == ("mail.en@x.com", "You’ve changed your account email")
    # Sin idioma en la cuenta (anteriores): español
    signup("mail.es@x.com")
    assert mails[-1][1] == "Bienvenido a REHOMI"


def test_el_html_del_correo_dice_su_idioma():
    from app.mailer import layout
    assert '<html lang="en">' in layout("Hi", ["x"], lang="en") and "together always" in layout("Hi", ["x"], lang="en")
    assert '<html lang="es">' in layout("Hola", ["x"]) and "unidos por siempre" in layout("Hola", ["x"])


def test_cada_persona_recibe_los_avisos_en_su_idioma(monkeypatch, mails):
    """Ana (español) y Ben (inglés): lo que hace Ana le llega a Ben en inglés, y lo de Ben a Ana en español."""
    sent = []
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: sent.append((info["endpoint"][-3:], json.loads(data))))
    ana, _ = signup("avisos.ana@x.com", "es", "Ana Avisos")
    ben, _ = signup("avisos.ben@x.com", "en", "Ben Avisos")
    client.patch("/api/me", headers=ana, json={"full_name": "Ana Avisos", "username": "ana_avisos"})
    for h, name in ((ana, "ana"), (ben, "ben")):
        client.post("/api/push/subscribe", headers=h, json={"endpoint": f"https://push.example/idioma-{name}",
                                                            "keys": {"p256dh": "BPk", "auth": "xyz"}})
    _connect(ana, "ana_avisos", ben, "amistad")
    assert ("ana", "Ben Avisos quiere conectar contigo") in [(e, d["title"]) for e, d in sent]
    assert ("ben", "Ana accepted your request! 🎁") in [(e, d["title"]) for e, d in sent]
    assert {(to, s) for to, s, _ in mails} >= {("avisos.ana@x.com", "Ben Avisos quiere conectar contigo en REHOMI"),
                                              ("avisos.ben@x.com", "Ana Avisos accepted your request!")}

    ben_p = next(p for p in client.get("/api/people", headers=ana).json() if p["name"] == "Ben Avisos")
    m = save(ana, "Playa", people=[ben_p], kind="photo")
    assert sent[-1][1]["title"] == "Ana saved a photo with you" and sent[-1][1]["body"] == "“Playa”"
    assert mails[-1][1] == "Ana Avisos saved a memory with you" and "saved a photo with you on Rehomi: “Playa”" in mails[-1][2]
    client.post(f"/api/memories/{m['id']}/comments", headers=ben, json={"body": "Lovely!"})
    assert sent[-1][0] == "ana" and sent[-1][1]["title"] == "Ben comentó en «Playa»" and sent[-1][1]["body"] == "Lovely!"

    # Cápsula para Ben: la fecha, la hora y la ciudad, en inglés
    opens = (datetime.now(timezone.utc) + timedelta(days=400)).replace(month=3, day=5, hour=11, minute=0, second=0)
    c = client.post("/api/capsules", headers=ana, json={"title": "Para ti", "message": "Hola", "person_id": ben_p["id"],
                                                        "open_at": opens.isoformat(), "timezone": "America/New_York"}).json()
    assert client.post(f"/api/capsules/{c['id']}/seal", headers=ana).status_code == 200
    when = f"March 5, {opens.year} at 06:00, New York time"
    assert sent[-1][1] | {"url": "", "tag": ""} == {"title": "Ana left you a time capsule 🎁", "body": f"It opens on {when}",
                                                    "url": "", "tag": ""}
    assert mails[-1][1] == "Ana Avisos left you a time capsule" and when in mails[-1][2]


def test_un_aviso_a_varias_personas_va_en_el_idioma_de_cada_una(monkeypatch):
    """El mismo aviso (p. ej. un comentario en un recuerdo de tres) se escribe una vez por idioma."""
    from app.database import SessionLocal
    from app.i18n import msg
    sent = {}
    monkeypatch.setattr(push, "webpush", lambda info, data, **kw: sent.update({info["endpoint"][-2:]: json.loads(data)}))
    ids = []
    for lang in ("es", "en"):
        h, user = signup(f"varios.{lang}@x.com", lang)
        ids.append(user["id"])
        client.post("/api/push/subscribe", headers=h, json={"endpoint": f"https://push.example/varios-{lang}",
                                                            "keys": {"p256dh": "BPk", "auth": "xyz"}})
    with SessionLocal() as db:
        assert push.send_push(db, ids, msg("push.comento", name="Lía", title="{Playa}"), "Texto suyo") == 2
    assert sent["es"]["title"] == "Lía comentó en «{Playa}»" and sent["en"]["title"] == "Lía commented on “{Playa}”"
    assert sent["es"]["body"] == sent["en"]["body"] == "Texto suyo"


def test_recomendaciones_en_el_idioma_de_quien_mira():
    h = register("Recomienda", "reco.idioma@x.com")
    p = add_person(h, "Lía", "amistad")
    es = client.get(f"/api/people/{p['id']}/recommendations", headers=h).json()
    en = client.get(f"/api/people/{p['id']}/recommendations", headers=h | EN).json()
    assert [r["key"] for r in es] == [r["key"] for r in en]
    assert es[0]["title"] == "Aún no has guardado nada con Lía" and en[0]["title"] == "You haven’t saved anything with Lía yet"
    # Una pregunta respondida en español no vuelve a salir en inglés
    question = next(r["question"] for r in es if r["question"])
    key = next(r["key"] for r in es if r["question"] == question)
    client.post("/api/ideas", headers=h, json={"text": "Sí", "person_id": p["id"], "question": question})
    assert key not in [r["key"] for r in client.get(f"/api/people/{p['id']}/recommendations", headers=h | EN).json()]


def test_fechas_y_plurales_de_las_recomendaciones():
    token = i18n._current.set("en")
    try:
        person = SimpleNamespace(id=7, name="Lía", relation="hijo/a", birth_date=date(2025, 1, 10), special_date=None,
                                 special_label=None)
        ctx = rec.Ctx(person=person, name="Lía", today=date(2026, 1, 9), memories=[], asked=set())
        assert rec.upcoming_dates(ctx)[0].title == "Their birthday is tomorrow (turning 1)"
        ages = [r.title for r in rec.child_milestones(ctx)]
        assert ages[0] == "Lía is 11 months old: has their first tooth come through yet?"
        assert [tr("recomendaciones.anos", n=n) for n in (1, 2)] == [" (1 year)", " (2 years)"]
    finally:
        i18n._current.reset(token)


def test_dispositivos_en_el_idioma_de_quien_mira():
    from app.sessions import device_text
    token = i18n._current.set("en")
    try:
        assert device_text("Safari en iPhone") == "Safari on iPhone"
        assert device_text("Navegador en Linux") == "Browser on Linux"
        assert device_text("Dispositivo desconocido") == "Unknown device" and device_text("App") == "App"
    finally:
        i18n._current.reset(token)
    assert device_text("Safari en iPhone") == "Safari en iPhone"


def test_los_idiomas_del_esquema_son_los_del_catalogo():
    from typing import get_args

    from app.schemas import Language
    assert get_args(Language) == i18n.LANGUAGES
