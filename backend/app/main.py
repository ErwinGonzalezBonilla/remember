from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import logsafe

logsafe.install()   # antes que nada: ningún secreto en los logs

from .config import settings  # noqa: E402
from . import localfiles, models  # noqa: F401 - registra todas las tablas antes de revisar la base de datos
from .database import ensure_schema
from .routers.collection import migrate_songs
from .idempotency import IdempotencyMiddleware
from .timing import TimingMiddleware
from .routers import account, auth, capsules, chat, connect, ideas, invites, memories, notifications, people, push, recommendations, uploads, users, collection

# Crea tablas/columnas nuevas solo cuando el modelo cambió (1 consulta en los arranques normales).
ensure_schema(after=migrate_songs)

app = FastAPI(title="REHOMI API", version="0.2.0",
              description="Tú y yo, unidos por siempre")

app.add_middleware(IdempotencyMiddleware)   # la más interna: justo antes de los endpoints
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Server-Timing"],
)
# La última en añadirse es la más externa: mide la petición entera (Server-Timing y registro de las lentas)
app.add_middleware(TimingMiddleware)


@app.exception_handler(RequestValidationError)
async def friendly_validation(_: Request, exc: RequestValidationError):
    """Devuelve el primer error en español y claro, como pide el mapa de Login."""
    err = exc.errors()[0]
    field = err["loc"][-1] if err.get("loc") else ""
    msg = err.get("msg", "Datos no válidos.").removeprefix("Value error, ")
    kind = err.get("type", "")
    if field == "email":
        msg = "Ingresa un correo electrónico válido."
    elif kind == "missing":
        msg = "Completa todos los campos obligatorios."
    elif field == "full_name":
        msg = "Escribe tu nombre completo (mínimo 2 caracteres)."
    elif kind == "string_too_short":
        msg = "Este campo no puede estar vacío."
    elif kind == "string_too_long":
        msg = f"El texto es demasiado largo (máximo {err.get('ctx', {}).get('max_length', '')} caracteres)."
    elif kind in ("date_from_datetime_parsing", "date_parsing"):
        msg = "La fecha no es válida."
    elif kind == "literal_error":
        msg = "Elige una de las opciones disponibles."
    return JSONResponse(status_code=422, content={"detail": msg, "field": field})


app.include_router(auth.router)
app.include_router(users.router)
app.include_router(account.router)
app.include_router(people.router)
app.include_router(memories.router)
app.include_router(connect.router)
app.include_router(invites.router)
app.include_router(capsules.router)
app.include_router(chat.router)
app.include_router(collection.router)
app.include_router(recommendations.router)
app.include_router(ideas.router)
app.include_router(notifications.router)
app.include_router(push.router)
app.include_router(uploads.router)

if not settings.uses_blob and not settings.cloudinary_url:
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    app.include_router(localfiles.router)   # solo con enlace firmado y sin caducar


@app.get("/api/health")
def health():
    return {"status": "ok"}
