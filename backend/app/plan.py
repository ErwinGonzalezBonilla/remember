"""Plan Free / Premium, en un solo sitio: límites y qué funciones serían de Premium.

HOY TODO ESTÁ INCLUIDO EN FREE Y NO SE PUEDE COMPRAR NADA. Cuando el cliente decida:
- una función pasa a ser solo de Premium cambiando su interruptor de PREMIUM_ONLY a True (ya está conectado: ver el
  comentario de cada una);
- plan_of() es el único punto que dice qué plan tiene una cuenta: ahí se leerá la suscripción de las tiendas.

Lo ya guardado nunca se bloquea: un interruptor solo impide crear cosas nuevas. Aceptar una solicitud o una invitación
tampoco cuenta para el límite de personas: no debe impedir que se abra un cofre que otra persona ya preparó.
"""
from fastapi import Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .deps import get_current_user
from .models import Person, User

# ---------- Límites ----------
PEOPLE_LIMIT: int | None = None   # personas por cuenta. None = sin límite
# Duración máxima de cada archivo, en minutos (cuando se puede leer: ver filecheck.py). Es un tope técnico, no comercial:
# la maqueta habla de «videos de hasta 2 minutos» en Free, pero el manual lo deja pendiente de aprobar.
MAX_MINUTES = {"video": 60, "audio": 240}

# ---------- Funciones que serían de Premium: False = incluida en Free ----------
PREMIUM_ONLY: dict[str, bool] = {
    "varias_conexiones": False,      # más de una persona en tu lista (POST /api/people)
    "coleccion": False,              # guardar enlaces en la Colección
    "recomendaciones": False,        # "Ideas para la historia de…" (con True, la lista sale vacía)
    "notas_de_voz": False,           # subir audios (recuerdos, cápsulas, ideas y chat)
    "diario": False,                 # guardar ideas: "Diario de historias y enseñanzas"
    "recuerdos_anteriores": False,   # "Un día como hoy" (con True, la lista sale vacía)
}


def plan_of(user: User) -> str:
    """"free" o "premium". Todavía no hay compras: todas las cuentas son Free."""
    return "free"


def has_feature(user: User, feature: str) -> bool:
    return not PREMIUM_ONLY[feature] or plan_of(user) == "premium"


def check_feature(user: User, feature: str):
    if not has_feature(user, feature):
        raise HTTPException(403, "Esta función es de Rehomi Premium.")


def requires(feature: str):
    """Para un endpoint: dependencies=[requires("coleccion")]."""
    def check(user: User = Depends(get_current_user)):
        check_feature(user, feature)
    return Depends(check)


def check_can_add_person(user: User, db: Session):
    limit = PEOPLE_LIMIT if has_feature(user, "varias_conexiones") else 1
    if limit is None:
        return
    count = db.scalar(select(func.count(Person.id)).where(Person.owner_id == user.id))
    if count >= limit:
        raise HTTPException(403, f"Tu plan permite hasta {limit} {'persona' if limit == 1 else 'personas'}.")
