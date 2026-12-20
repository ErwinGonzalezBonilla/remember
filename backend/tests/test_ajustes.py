"""Fase 3: ajustes y seguridad de la cuenta (datos personales, correo, preferencias, espacio,
verificación en dos pasos y sesiones)."""
import time
from datetime import datetime, timedelta, timezone

import jwt
import pyotp

from test_flujo import PW, client, register, save  # misma base de datos de pruebas

from app.config import settings
from app.database import SessionLocal
from app.models import EmailChange, MediaFile, Memory, User


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def login(email, password=PW, ua="pytest"):
    return client.post("/api/auth/login", json={"email": email, "password": password}, headers={"User-Agent": ua})


def code_from_log(caplog, email):
    """El código de 6 cifras del último correo enviado a `email` (en los tests los correos van al log)."""
    for rec in reversed(caplog.records):
        msg = rec.getMessage()
        if f"para {email}" in msg and "es tu código" in msg:
            return msg.split("·")[1].strip()[:6]
    raise AssertionError("no se envió el código")


# ---------- Sesiones ----------
def test_sesiones_cerrar_una_y_las_demas():
    register("Sesiones", "ses@x.com")
    a = login("ses@x.com", ua="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1").json()["access_token"]
    b = login("ses@x.com", ua="Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36").json()["access_token"]
    c = login("ses@x.com").json()["access_token"]

    sessions = client.get("/api/me/sessions", headers=auth(a)).json()
    assert sessions[0]["current"] is True and sessions[0]["device"] == "Safari en iPhone"
    assert {"Chrome en Android", "Safari en iPhone"} <= {s["device"] for s in sessions}

    # cerrar una concreta: su token deja de valer al momento
    b_id = next(s["id"] for s in sessions if s["device"] == "Chrome en Android")
    assert client.delete(f"/api/me/sessions/{b_id}", headers=auth(a)).status_code == 204
    assert client.get("/api/me", headers=auth(b)).status_code == 401
    # no puedes cerrar las de otra persona
    other = register("Otra", "ses.otra@x.com")
    a_id = sessions[0]["id"]
    assert client.delete(f"/api/me/sessions/{a_id}", headers=other).status_code == 404

    # cerrar todas las demás: solo queda esta
    assert client.post("/api/me/sessions/close-others", headers=auth(a)).status_code == 200
    assert client.get("/api/me", headers=auth(c)).status_code == 401
    assert client.get("/api/me", headers=auth(a)).status_code == 200
    assert len(client.get("/api/me/sessions", headers=auth(a)).json()) == 1


def test_otros_tokens_no_valen_como_sesion():
    h = register("Tokens", "tok@x.com")
    uid = client.get("/api/me", headers=h).json()["id"]
    exp = datetime.now(timezone.utc) + timedelta(minutes=5)
    for purpose in ("upload", "2fa"):
        t = jwt.encode({"sub": str(uid), "purpose": purpose, "exp": exp}, settings.secret_key, algorithm="HS256")
        assert client.get("/api/me", headers=auth(t)).status_code == 401
    # sesión inexistente
    t = jwt.encode({"sub": str(uid), "sid": 999999, "exp": exp}, settings.secret_key, algorithm="HS256")
    assert client.get("/api/me", headers=auth(t)).status_code == 401


def test_token_antiguo_sin_sesion():
    """Los tokens de antes de las sesiones siguen valiendo, se pueden pasar a sesión y caducan al cerrar las demás."""
    register("Antiguo", "legacy@x.com")
    uid = client.get("/api/me", headers=auth(login("legacy@x.com").json()["access_token"])).json()["id"]
    exp = datetime.now(timezone.utc) + timedelta(days=1)
    legacy = jwt.encode({"sub": str(uid), "exp": exp}, settings.secret_key, algorithm="HS256")
    assert client.get("/api/me", headers=auth(legacy)).status_code == 200
    r = client.post("/api/auth/session", headers=auth(legacy))
    assert r.status_code == 200
    fresh = r.json()["access_token"]
    assert client.post("/api/auth/session", headers=auth(fresh)).status_code == 400
    assert client.post("/api/me/sessions/close-others", headers=auth(fresh)).status_code == 200
    assert client.get("/api/me", headers=auth(legacy)).status_code == 401
    assert client.get("/api/me", headers=auth(fresh)).status_code == 200


def test_cambiar_contrasena_cierra_las_demas_sesiones():
    register("Clave", "clave@x.com")
    mine = login("clave@x.com").json()["access_token"]
    other = login("clave@x.com").json()["access_token"]
    body = {"current_password": PW, "new_password": PW}
    assert client.post("/api/me/password", headers=auth(mine), json=body).status_code == 400   # igual que la actual
    body = {"current_password": "Mala1234", "new_password": "NuevaClave8"}
    assert client.post("/api/me/password", headers=auth(mine), json=body).status_code == 400
    body["current_password"] = PW
    r = client.post("/api/me/password", headers=auth(mine), json=body)
    assert r.status_code == 200 and "access_token" not in r.json()
    assert client.get("/api/me", headers=auth(mine)).status_code == 200
    assert client.get("/api/me", headers=auth(other)).status_code == 401
    assert login("clave@x.com", "NuevaClave8").status_code == 200


# ---------- Verificación en dos pasos ----------
def test_verificacion_en_dos_pasos(caplog):
    register("Dos Pasos", "dos@x.com")
    h = auth(login("dos@x.com").json()["access_token"])
    setup = client.post("/api/me/2fa/setup", headers=h).json()
    secret = setup["secret"]
    assert setup["otpauth_uri"].startswith("otpauth://totp/Rehomi:dos%40x.com?secret=")
    totp = pyotp.TOTP(secret)

    assert client.post("/api/me/2fa/enable", headers=h, json={"code": "000000"}).status_code == 400
    r = client.post("/api/me/2fa/enable", headers=h, json={"code": totp.now()})
    assert r.status_code == 200, r.text
    codes = r.json()["recovery_codes"]
    assert len(codes) == 8 and len(set(codes)) == 8
    me = client.get("/api/me", headers=h).json()
    assert me["two_factor_enabled"] is True
    assert secret not in str(me) and "totp" not in str(me)
    assert client.post("/api/me/2fa/setup", headers=h).status_code == 400    # el secreto no se vuelve a dar
    assert client.get("/api/me/security", headers=h).json()["recovery_codes_left"] == 8
    with SessionLocal() as db:   # guardado cifrado
        u = db.query(User).filter_by(email="dos@x.com").one()
        assert secret not in (u.totp_secret or "") and u.totp_pending is None

    # el login pide el código después de la contraseña
    r = login("dos@x.com")
    assert r.status_code == 200 and r.json()["two_factor_required"] is True and "access_token" not in r.json()
    challenge = r.json()["challenge"]
    assert client.get("/api/me", headers=auth(challenge)).status_code == 401      # el desafío no es una sesión
    assert client.post("/api/auth/login/2fa", json={"challenge": challenge, "code": "123456"}).status_code == 400
    # el código siguiente (el móvil va unos segundos adelantado) vale una vez; repetido, no
    nxt = totp.at(time.time() + 30)
    r = client.post("/api/auth/login/2fa", json={"challenge": challenge, "code": nxt})
    assert r.status_code == 200 and r.json()["access_token"]
    assert client.post("/api/auth/login/2fa", json={"challenge": challenge, "code": nxt}).status_code == 400
    # código de recuperación: un solo uso
    r = client.post("/api/auth/login/2fa", json={"challenge": challenge, "code": codes[0].lower()})
    assert r.status_code == 200
    assert client.post("/api/auth/login/2fa", json={"challenge": challenge, "code": codes[0]}).status_code == 400
    assert client.get("/api/me/security", headers=h).json()["recovery_codes_left"] == 7

    # restablecer la contraseña con el correo no basta para entrar
    with caplog.at_level("WARNING"):
        client.post("/api/auth/forgot-password", json={"email": "dos@x.com"})
    token = caplog.text.split("/restablecer/")[-1].split()[0]
    r = client.post("/api/auth/reset-password", json={"token": token, "password": "Restablecida9"})
    assert r.status_code == 200 and r.json()["two_factor_required"] is True
    assert client.get("/api/me", headers=h).status_code == 401      # y cerró todas las sesiones

    h = auth(client.post("/api/auth/login/2fa", json={
        "challenge": login("dos@x.com", "Restablecida9").json()["challenge"], "code": codes[1]}).json()["access_token"])
    # nuevos códigos y desactivar: piden la contraseña
    assert client.post("/api/me/2fa/recovery-codes", headers=h, json={"password": "Mala1234"}).status_code == 400
    assert len(client.post("/api/me/2fa/recovery-codes", headers=h, json={"password": "Restablecida9"}).json()["recovery_codes"]) == 8
    assert client.post("/api/me/2fa/disable", headers=h, json={"password": "Mala1234"}).status_code == 400
    r = client.post("/api/me/2fa/disable", headers=h, json={"password": "Restablecida9"})
    assert r.status_code == 200 and r.json()["two_factor_enabled"] is False
    assert "access_token" in login("dos@x.com", "Restablecida9").json()


def test_dos_pasos_bloquea_tras_cinco_fallos():
    register("Bloqueo", "bloq@x.com")
    h = auth(login("bloq@x.com").json()["access_token"])
    secret = client.post("/api/me/2fa/setup", headers=h).json()["secret"]
    client.post("/api/me/2fa/enable", headers=h, json={"code": pyotp.TOTP(secret).now()})
    challenge = login("bloq@x.com").json()["challenge"]
    for _ in range(5):
        assert client.post("/api/auth/login/2fa", json={"challenge": challenge, "code": "111111"}).status_code == 400
    r = client.post("/api/auth/login/2fa", json={"challenge": challenge, "code": pyotp.TOTP(secret).at(time.time() + 30)})
    assert r.status_code == 429


# ---------- Datos personales ----------
def test_datos_personales():
    h = register("Felix", "datos@x.com")
    register("Ocupado", "ocupado@x.com")
    taken = client.get("/api/me", headers=register("Tercero", "tercero@x.com")).json()["username"]
    body = {"full_name": "Felix", "last_name": "Flores", "username": "felixdatos", "birth_date": "1992-03-15"}
    r = client.patch("/api/me/personal", headers=h, json=body)
    assert r.status_code == 200, r.text
    assert r.json()["last_name"] == "Flores" and r.json()["username"] == "felixdatos"
    assert client.patch("/api/me/personal", headers=h, json={**body, "username": taken}).status_code == 409
    assert client.patch("/api/me/personal", headers=h, json={**body, "username": "a b"}).status_code == 422
    assert client.get(f"/api/me/username-available?u={taken}", headers=h).json()["available"] is False
    assert client.get("/api/me/username-available?u=felixdatos", headers=h).json()["available"] is True
    # el cumpleaños no puede dejarte por debajo de la edad mínima (ni aquí ni en el perfil)
    young = (datetime.now() - timedelta(days=365 * (settings.min_account_age - 1))).date().isoformat()
    r = client.patch("/api/me/personal", headers=h, json={**body, "birth_date": young})
    assert r.status_code == 422 and f"{settings.min_account_age} años" in r.json()["detail"]
    assert client.patch("/api/me", headers=h, json={"full_name": "Felix", "birth_date": young}).status_code == 422
    # sin apellido ni cumpleaños, vale
    r = client.patch("/api/me/personal", headers=h, json={**body, "last_name": " ", "birth_date": None})
    assert r.json()["last_name"] is None and r.json()["birth_date"] is None


def test_cambiar_el_correo_con_codigo(caplog):
    h = register("Correo", "viejo@x.com")
    register("Ya Existe", "existe@x.com")
    assert client.post("/api/me/email", headers=h, json={"new_email": "nuevo@x.com", "password": "Mala1234"}).status_code == 400
    assert client.post("/api/me/email", headers=h, json={"new_email": "existe@x.com", "password": PW}).status_code == 409
    assert client.post("/api/me/email", headers=h, json={"new_email": "VIEJO@x.com", "password": PW}).status_code == 400

    with caplog.at_level("WARNING"):
        assert client.post("/api/me/email", headers=h, json={"new_email": "Nuevo@x.com", "password": PW}).status_code == 200
    code = code_from_log(caplog, "nuevo@x.com")
    wrong = "000000" if code != "000000" else "111111"
    r = client.post("/api/me/email/confirm", headers=h, json={"code": wrong})
    assert r.status_code == 400 and "4 intentos" in r.json()["detail"]
    assert client.get("/api/me", headers=h).json()["email"] == "viejo@x.com"   # aún no ha cambiado
    caplog.clear()
    with caplog.at_level("WARNING"):
        r = client.post("/api/me/email/confirm", headers=h, json={"code": code})
    assert r.status_code == 200 and r.json()["email"] == "nuevo@x.com"
    assert "para viejo@x.com" in caplog.text and "Has cambiado el correo" in caplog.text   # aviso al antiguo
    assert login("nuevo@x.com").status_code == 200 and login("viejo@x.com").status_code == 401
    assert client.post("/api/me/email/confirm", headers=h, json={"code": code}).status_code == 400   # ya usado

    # caduca a los 15 minutos
    with caplog.at_level("WARNING"):
        client.post("/api/me/email", headers=h, json={"new_email": "otro@x.com", "password": PW})
    code = code_from_log(caplog, "otro@x.com")
    with SessionLocal() as db:
        ch = db.query(EmailChange).filter_by(new_email="otro@x.com").one()
        ch.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    r = client.post("/api/me/email/confirm", headers=h, json={"code": code})
    assert r.status_code == 400 and "caducado" in r.json()["detail"]

    # 5 intentos como máximo
    with caplog.at_level("WARNING"):
        client.post("/api/me/email", headers=h, json={"new_email": "otro@x.com", "password": PW})
    code = code_from_log(caplog, "otro@x.com")
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        client.post("/api/me/email/confirm", headers=h, json={"code": wrong})
    r = client.post("/api/me/email/confirm", headers=h, json={"code": code})
    assert r.status_code == 400 and "agotado" in r.json()["detail"]


# ---------- Preferencias ----------
def test_preferencias():
    h = register("Prefs", "prefs@x.com")
    me = client.get("/api/me", headers=h).json()
    assert me["daily_questions"] is True and me["date_format"] == "DD/MM/AAAA"
    r = client.patch("/api/me/preferences", headers=h, json={"daily_questions": False})
    assert r.json()["daily_questions"] is False and r.json()["date_format"] == "DD/MM/AAAA"
    r = client.patch("/api/me/preferences", headers=h, json={"date_format": "AAAA-MM-DD"})
    assert r.json()["date_format"] == "AAAA-MM-DD" and r.json()["daily_questions"] is False
    assert client.patch("/api/me/preferences", headers=h, json={"date_format": "DD-MM-YY"}).status_code == 422


# ---------- Plan y almacenamiento ----------
def test_espacio_usado():
    h = register("Espacio", "espacio@x.com")
    r = client.get("/api/me/storage", headers=h).json()
    assert r["used_bytes"] == 0 and r["limit_bytes"] == int(settings.free_storage_gb * 1024 ** 3)
    assert r["approximate"] is False

    m = save(h, "Una foto", kind="photo")                     # b"\xff\xd8\xff fake": 8 bytes
    r = client.get("/api/me/storage", headers=h).json()
    assert r["used_bytes"] == 8 and r["files"] == 1 and r["approximate"] is False

    # un archivo antiguo, sin tamaño apuntado: aproximado hasta que se mide en segundo plano
    me = client.get("/api/me", headers=h).json()
    with SessionLocal() as db:
        old = db.get(Memory, m["id"])
        uid = me["id"]
        from pathlib import Path
        path = Path(settings.upload_dir) / f"u{uid}" / "antiguo.jpg"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * 1000)
        old.poster_url = f"/uploads/u{uid}/antiguo.jpg"
        db.commit()
    r = client.get("/api/me/storage", headers=h).json()
    assert r["approximate"] is True and r["pending_files"] == 1
    r = client.get("/api/me/storage", headers=h).json()      # ya medido (la tarea corrió tras la respuesta)
    assert r["approximate"] is False and r["used_bytes"] == 1008
    with SessionLocal() as db:
        assert db.query(MediaFile).filter_by(key=f"/uploads/u{uid}/antiguo.jpg").one().source == "measured"

    # lo que se borra deja de contar
    client.delete(f"/api/memories/{m['id']}", headers=h)
    assert client.get("/api/me/storage", headers=h).json()["used_bytes"] == 0


def test_eliminar_cuenta_con_sesiones_y_2fa():
    h = register("Borrar", "borrar3@x.com")
    secret = client.post("/api/me/2fa/setup", headers=h).json()["secret"]
    client.post("/api/me/2fa/enable", headers=h, json={"code": pyotp.TOTP(secret).now()})
    save(h, "Foto", kind="photo")
    assert client.delete("/api/me", headers=h).status_code == 204
    assert client.get("/api/me", headers=h).status_code == 401
