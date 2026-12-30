"""Límites del plan, en un solo sitio. Hoy no hay ninguno: Rehomi Free no limita las personas.

Cuando el cliente fije los límites Free/Premium, basta con cambiar PEOPLE_LIMIT (o leerlo del plan del usuario):
check_can_add_person ya se llama al añadir una persona. Aceptar una solicitud o una invitación no pasa por aquí:
un límite no debe impedir que se abra un cofre que otra persona ya preparó.
"""
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Person, User

PEOPLE_LIMIT: int | None = None   # None = sin límite


def check_can_add_person(user: User, db: Session):
    if PEOPLE_LIMIT is None:
        return
    count = db.scalar(select(func.count(Person.id)).where(Person.owner_id == user.id))
    if count >= PEOPLE_LIMIT:
        raise HTTPException(403, f"Tu plan permite hasta {PEOPLE_LIMIT} personas.")
