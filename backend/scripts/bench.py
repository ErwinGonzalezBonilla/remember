"""Benchmark de rendimiento: siembra datos de prueba en una base SQLite temporal y mide los endpoints principales.

Uso (desde backend/, con el entorno virtual activado):

    python -W ignore scripts/bench.py              # mide este backend
    python -W ignore scripts/bench.py <ruta>       # mide otro backend (p. ej. un worktree de un commit anterior)

Para comparar con una versión anterior:

    git worktree add ../../antes <commit>
    python -W ignore scripts/bench.py ../../antes/backend
    git worktree remove ../../antes

Datos sembrados: 2 usuarios conectados con 3 móviles cada uno, 40 recuerdos, 15 cápsulas, 60 mensajes y 10 ideas.
La red se simula: 400 ms por cada push y 500 ms por cada correo. No toca la base de datos real ni envía nada.

Salida: dos líneas JSON.
  1) Mediana en ms y código de estado de cada endpoint, medida desde el cliente. Ojo: TestClient espera también a
     las BackgroundTasks, así que en las escrituras con push incluye el envío de los avisos.
  2) Cabecera Server-Timing de las escrituras: lo que tarda de verdad la respuesta (app;dur=...).
"""
import os, sys, tempfile, time, statistics, json
backend = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, backend)
os.chdir(backend)
_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/b.db"
os.environ["UPLOAD_DIR"] = f"{_tmp}/uploads"
os.environ["GEOCODING"] = "false"
import logging; logging.disable(logging.WARNING)
from fastapi.testclient import TestClient
from app.main import app
import app.push as push
push.webpush = lambda *a, **k: time.sleep(0.4)
for modname in ["app.routers.capsules", "app.routers.connect", "app.routers.auth", "app.mailer"]:
    try:
        m = __import__(modname, fromlist=["x"])
        if hasattr(m, "send_email"):
            m.send_email = lambda *a, **k: (time.sleep(0.5), True)[1]
    except Exception:
        pass

c = TestClient(app)
PW = "Secreta123"
def reg(n, e):
    r = c.post("/api/auth/register", json={"full_name": n, "email": e, "password": PW, "accept_terms": True})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}
a = reg("Ana Bench", "a@b.com"); b = reg("Beto Bench", "b@b.com")
pa = c.post("/api/people", headers=a, json={"name": "Beto", "relation": "amistad"}).json()
pb = c.post("/api/people", headers=b, json={"name": "Ana", "relation": "amistad"}).json()
bid = c.get("/api/me", headers=b).json()["id"]
req = c.post("/api/connect/requests", headers=a, json={"to_user_id": bid, "relation": "amistad", "person_id": pa["id"]}).json()
c.post(f"/api/connect/requests/{req['id']}/accept", headers=b, json={"relation": "amistad", "person_id": pb["id"]})
for h, tag in ((a, "a"), (b, "b")):
    for i in range(3):
        c.post("/api/push/subscribe", headers=h, json={"endpoint": f"https://push.example/{tag}{i}xxxx", "keys": {"p256dh": "k" * 20, "auth": "a" * 10}})
mems = []
for i in range(40):
    files = {"file": ("a.jpg", b"\xff\xd8\xff fake", "image/jpeg")} if i % 2 else None
    data = {"kind": "photo" if i % 2 else "text", "title": f"Rec {i}", "person_ids": str(pa["id"])}
    if not files: data["description"] = "nota"
    mems.append(c.post("/api/memories", headers=a, data=data, files=files).json())
from datetime import datetime, timedelta, timezone
fut = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
for i in range(15):
    c.post("/api/capsules", headers=a, json={"title": f"Cap {i}", "person_id": pa["id"], "timezone": "Europe/Madrid", "open_at": fut})
for i in range(60):
    c.post(f"/api/people/{pa['id']}/chat", headers=a, json={"body": f"hola {i}"})
for i in range(10):
    c.post("/api/ideas", headers=a, data={"text": f"idea {i}"})

def t(method, url, h, n=5, **kw):
    out = []
    for _ in range(n):
        s = time.perf_counter(); r = getattr(c, method)(url, headers=h, **kw); out.append((time.perf_counter() - s) * 1000)
    return round(statistics.median(out)), r.status_code

res = {}
res["GET /memories"] = t("get", "/api/memories", b)
res["GET /memories/{id}"] = t("get", f"/api/memories/{mems[1]['id']}", b)
res["GET /memories/media"] = t("get", f"/api/memories/media?person_id={pb['id']}", b)
res["GET /capsules"] = t("get", "/api/capsules", a)
res["GET /notifications"] = t("get", "/api/notifications", b)
res["GET /people/{id}/chat"] = t("get", f"/api/people/{pb['id']}/chat", b)
res["GET /people"] = t("get", "/api/people", a)
res["GET /ideas"] = t("get", "/api/ideas", a)
res["POST chat (push)"] = t("post", f"/api/people/{pa['id']}/chat", a, n=3, json={"body": "rápido"})
res["POST comment (push)"] = t("post", f"/api/memories/{mems[0]['id']}/comments", b, n=3, json={"body": "bonito"})
res["PUT reaction"] = t("put", f"/api/memories/{mems[0]['id']}/reaction", b, n=3, json={"emoji": "❤️"})
res["POST memory (push)"] = t("post", "/api/memories", a, n=3, data={"kind": "text", "title": "x", "description": "y", "person_ids": str(pa["id"])})
print(json.dumps(res, ensure_ascii=False))
st = {}
for name, (m, url, h, kw) in {
    "POST chat": ("post", f"/api/people/{pa['id']}/chat", a, {"json": {"body": "x"}}),
    "POST comment": ("post", f"/api/memories/{mems[0]['id']}/comments", b, {"json": {"body": "x"}}),
    "PUT reaction": ("put", f"/api/memories/{mems[0]['id']}/reaction", b, {"json": {"emoji": "😀"}}),
    "POST memory": ("post", "/api/memories", a, {"data": {"kind": "text", "title": "x", "description": "y", "person_ids": str(pa["id"])}}),
}.items():
    st[name] = getattr(c, m)(url, headers=h, **kw).headers.get("server-timing")
print(json.dumps(st))
