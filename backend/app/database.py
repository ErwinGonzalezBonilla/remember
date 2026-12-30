import hashlib

from fastapi import Request
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import NullPool
import os

from .config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
# En Vercel cada función es efímera: sin pool propio (Neon ya hace pooling) y comprobando la conexión.
engine = create_engine(
    settings.database_url, connect_args=connect_args, pool_pre_ping=True,
    hide_parameters=True,   # los errores de SQL no llevan datos (correos, huellas…) al log
    **({"poolclass": NullPool} if os.getenv("VERCEL") else {}),
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db(request: Request):
    db = SessionLocal()
    db.info["idempotency"] = getattr(request.state, "idempotency", None)   # ver idempotency.py
    try:
        yield db
    finally:
        db.close()


def _fingerprint() -> str:
    """Huella del modelo (tablas, columnas y si pueden ir vacías). Cambia solo cuando cambia la base de datos."""
    parts = sorted(f"{t.name}.{c.name}:{c.type}:{c.nullable}" for t in Base.metadata.sorted_tables for c in t.columns)
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:16]


def ensure_schema(after=None):
    """Al arrancar: 1 consulta si la base de datos ya está al día. Solo si el modelo cambió (un despliegue
    nuevo) crea las tablas y columnas que falten y guarda la huella nueva."""
    fp = _fingerprint()
    try:
        with engine.connect() as conn:
            if conn.execute(text("SELECT value FROM app_settings WHERE key = 'schema'")).scalar() == fp:
                return
    except Exception:  # noqa: BLE001 - primera vez: la tabla aún no existe
        pass
    Base.metadata.create_all(bind=engine)
    add_missing_columns()
    if after:   # migraciones de datos (p. ej. canciones → Colección); si fallan, se reintentan en el próximo arranque
        with SessionLocal() as db:
            after(db)
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM app_settings WHERE key = 'schema'"))
        conn.execute(text("INSERT INTO app_settings (key, value) VALUES ('schema', :v)"), {"v": fp})


# Los avisos de ideas no tienen recuerdo; las ideas "Solo para mí" no tienen cofre
RELAXED = [("notifications", "memory_id"), ("ideas", "person_id")]


def add_missing_columns():
    """Mini-migración para el MVP: añade a las tablas existentes las columnas nuevas (todas opcionales),
    para no tener que borrar la base de datos cada vez que el modelo crece. Más adelante: Alembic."""
    # 1) Revisar con una sola conexión (solo lectura)
    with engine.connect() as conn:
        insp = inspect(conn)
        if insp.has_table("memories") and "connection_id" in {c["name"] for c in insp.get_columns("memories")}:
            raise RuntimeError(
                "\n\n  La base de datos es de la versión anterior (conexiones), que cambió de modelo.\n"
                "  Detén el servidor, borra el archivo backend/rehomi.db y vuelve a arrancar.\n")
        tables = set(insp.get_table_names())
        missing = []
        for table in Base.metadata.sorted_tables:
            if table.name not in tables:
                continue
            existing = {c["name"] for c in insp.get_columns(table.name)}
            missing += [(table.name, col) for col in table.columns if col.name not in existing and col.nullable]
        # Columnas que pasaron a ser opcionales
        relax = [(table, column) for table, column in RELAXED if table in tables
                 and not {c["name"]: c for c in insp.get_columns(table)}.get(column, {}).get("nullable", True)]
    # 2) Aplicar los cambios
    with engine.begin() as conn:
        for table_name, col in missing:
            conn.execute(text(f'ALTER TABLE {table_name} ADD COLUMN {col.name} {col.type.compile(dialect=engine.dialect)}'))
        # Las cuentas que ya existían no pasan por el registro nuevo
        if ("users", "onboarding_done") in {(t, c.name) for t, c in missing}:
            conn.execute(text("UPDATE users SET onboarding_done = :t"), {"t": True})
        # Columnas añadidas a posteriori que deben ser únicas
        conn.execute(text('CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username ON users (username)'))
        # Respuestas a comentarios: la columna llega sin índice en las bases de datos ya existentes
        conn.execute(text('CREATE INDEX IF NOT EXISTS ix_comments_parent_id ON comments (parent_id)'))
        conn.execute(text('CREATE INDEX IF NOT EXISTS ix_notifications_idea_id ON notifications (idea_id)'))
        for table_name, column in relax:
            if engine.dialect.name == "sqlite":
                _sqlite_rebuild(conn, table_name)
            else:
                conn.execute(text(f'ALTER TABLE {table_name} ALTER COLUMN {column} DROP NOT NULL'))


def _sqlite_rebuild(conn, table_name: str):
    """SQLite no puede quitar un NOT NULL: se crea la tabla de nuevo con el modelo actual y se copian las filas."""
    table = Base.metadata.tables[table_name]
    old = f"{table_name}__old"
    cols = [c["name"] for c in inspect(conn).get_columns(table_name)]
    for ix in inspect(conn).get_indexes(table_name):
        conn.execute(text(f'DROP INDEX IF EXISTS "{ix["name"]}"'))
    # legacy: si no, SQLite cambia también las claves foráneas de otras tablas para que apunten a la tabla vieja
    conn.execute(text('PRAGMA legacy_alter_table = ON'))
    conn.execute(text(f'ALTER TABLE {table_name} RENAME TO {old}'))
    conn.execute(text('PRAGMA legacy_alter_table = OFF'))
    table.create(conn)
    keep = ", ".join(f'"{c}"' for c in cols if c in table.columns)
    conn.execute(text(f'INSERT INTO {table_name} ({keep}) SELECT {keep} FROM {old}'))
    conn.execute(text(f'DROP TABLE {old}'))
