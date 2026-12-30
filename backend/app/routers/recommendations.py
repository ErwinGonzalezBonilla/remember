"""Recomendaciones del cofre (/personas/:id/recomendaciones). Las reglas están en app/recommendations.py."""
import re
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import recommendations as recs
from ..database import get_db
from ..deps import get_current_user, get_own_person
from ..i18n import tr
from ..models import RecommendationDismissal, User
from ..plan import has_feature
from ..schemas import DismissIn, RecommendationOut

router = APIRouter(prefix="/api/people", tags=["recomendaciones"])

KEY = re.compile(r"^[a-z0-9-]{1,80}$")


def local_today(hoy: date | None) -> date:
    """El día del móvil (para que "hoy" y "mañana" cuadren con su hora), si no se aleja más de un día del servidor."""
    server = datetime.now(timezone.utc).date()
    return hoy if hoy and abs((hoy - server).days) <= 1 else server


@router.get("/{person_id}/recommendations", response_model=list[RecommendationOut])
def list_recommendations(person_id: int, hoy: date | None = Query(None, description="La fecha del móvil (AAAA-MM-DD)"),
                         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    person = get_own_person(person_id, user, db)
    if not has_feature(user, "recomendaciones"):
        return []
    return [RecommendationOut(key=r.key, icon=r.icon, tone=r.tone, title=r.title, text=r.text, cta=r.cta,
                              to=r.to, question=r.question)
            for r in recs.for_person(db, user, person, local_today(hoy))]


@router.post("/{person_id}/recommendations/{key}/dismiss", status_code=204)
def dismiss(person_id: int, key: str, data: DismissIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """"Descartar" o "Ya lo hice": esa recomendación concreta no vuelve a salir en este cofre."""
    person = get_own_person(person_id, user, db)
    if not KEY.match(key):
        raise HTTPException(422, tr("errores.recomendacion-no-valida"))
    exists = db.scalar(select(RecommendationDismissal.id).where(
        RecommendationDismissal.user_id == user.id, RecommendationDismissal.person_id == person.id,
        RecommendationDismissal.key == key))
    if not exists:
        db.add(RecommendationDismissal(user_id=user.id, person_id=person.id, key=key,
                                       reason="done" if data.done else "dismissed"))
        db.commit()
