"""Ideas: pensamientos, experiencias, aprendizajes y enseñanzas que se capturan en segundos (audio o texto)
en el cofre de una persona, para conservarlos y quizá compartirlos más adelante.

Reglas de privacidad (todas en el servidor, en cada petición; ver deps.idea_visible_to):
- Su autor la ve, la edita, la comparte, deja de compartirla y la borra.
- La otra persona solo la ve si está compartida (shared_at) y el cofre es de su cuenta (Person.linked_user_id):
  solo lectura. Si no, 404: una idea privada no existe para nadie más.
- Solo se crean ideas en tus propias personas, o sin cofre ("Solo para mí").
- Una idea sin cofre es siempre privada: no se puede compartir hasta que su autor le asigne un cofre.
- Una idea compartida no cambia de cofre: antes hay que dejar de compartirla (si no, la vería otra persona).
- Compartir con alguien que aún no tiene cuenta deja la idea marcada: la verá cuando os conectéis.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.orm import Session, joinedload

from ..i18n import msg, tr
from ..later import Later, get_later
from ..database import get_db
from ..deps import get_current_user, get_own_idea, get_own_person, get_visible_idea
from ..models import Idea, Memory, Notification, Person, TimeCapsule, User
from ..plan import requires
from ..push import send_push
from ..schemas import IdeaConvertedIn, IdeaIn, IdeaOut, IdeaPerson, IdeaUpdate
from ..storage import media_from

router = APIRouter(prefix="/api", tags=["ideas"])

EAGER = (joinedload(Idea.author), joinedload(Idea.person))


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def to_out(idea: Idea, user: User) -> IdeaOut:
    mine = idea.author_id == user.id
    p = idea.person
    return IdeaOut(
        id=idea.id, mine=mine, author_id=idea.author_id, author_name=idea.author.full_name,
        author_avatar=idea.author.avatar_url,
        person=IdeaPerson(id=p.id, name=p.name, photo_url=p.photo_url, is_linked=p.linked_user_id is not None)
        if mine and p else None,
        text=idea.text, references=idea.references, category=idea.category, question=idea.question,
        audio_url=idea.audio_url, audio_duration=idea.audio_duration,
        shared=idea.shared_at is not None, shared_at=idea.shared_at,
        converted_kind=idea.converted_kind if mine else None, converted_id=idea.converted_id if mine else None,
        created_at=idea.created_at, updated_at=idea.updated_at,
    )


def _require_content(idea: Idea):
    if not idea.audio_url and not idea.text:
        raise HTTPException(422, tr("errores.graba-un-audio-o-escribe-algo-para-guardar-la"))


async def _audio(key: str, user: User) -> str:
    """La nota de voz ya subida con /api/uploads: mismos formatos y límites que los recuerdos."""
    return await media_from(None, key, user.id, "audio", f"u{user.id}/ideas")


# ---------- Mis ideas ----------
@router.get("/ideas", response_model=list[IdeaOut])
def list_ideas(person_id: int | None = Query(None), category: str | None = Query(None, max_length=30),
               q: str | None = Query(None, max_length=100),
               no_person: bool = Query(False, description="Solo las que no tienen cofre (\"Solo para mí\")"),
               user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Solo las tuyas, de la más reciente a la más antigua. Los filtros se combinan; `q` busca en el texto,
    las referencias, la categoría y la pregunta del día."""
    stmt = select(Idea).where(Idea.author_id == user.id)
    if person_id is not None:
        stmt = stmt.where(Idea.person_id == person_id)
    if no_person:
        stmt = stmt.where(Idea.person_id.is_(None))
    if category:
        stmt = stmt.where(func.lower(Idea.category) == category.strip().lower())
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(func.lower(Idea.text).like(like), func.lower(Idea.references).like(like),
                              func.lower(Idea.category).like(like), func.lower(Idea.question).like(like)))
    stmt = stmt.order_by(Idea.created_at.desc(), Idea.id.desc()).limit(500).options(*EAGER)
    return [to_out(i, user) for i in db.scalars(stmt).unique()]


@router.get("/people/{person_id}/ideas", response_model=list[IdeaOut])
def chest_ideas(person_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """El cofre: solo las ideas COMPARTIDAS entre los dos. Las tuyas para esa persona y, si estáis conectados,
    las suyas para ti. Las privadas no salen nunca aquí, tampoco las tuyas."""
    person = get_own_person(person_id, user, db)
    cond = and_(Idea.author_id == user.id, Idea.person_id == person.id)
    if person.linked_user_id:
        theirs = and_(Idea.author_id == person.linked_user_id,
                      Idea.person_id.in_(select(Person.id).where(Person.owner_id == person.linked_user_id,
                                                                 Person.linked_user_id == user.id)))
        cond = or_(cond, theirs)
    stmt = (select(Idea).where(cond, Idea.shared_at.is_not(None))
            .order_by(Idea.shared_at.desc(), Idea.id.desc()).limit(500).options(*EAGER))
    return [to_out(i, user) for i in db.scalars(stmt).unique()]


@router.post("/ideas", response_model=IdeaOut, status_code=201, dependencies=[requires("diario")])
async def create_idea(data: IdeaIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Sin cofre, o en una de tus propias personas (404 si no lo es)
    person_id = get_own_person(data.person_id, user, db).id if data.person_id is not None else None
    if not data.text and not data.audio_key:
        raise HTTPException(422, tr("errores.graba-un-audio-o-escribe-algo-para-guardar-la"))
    audio = await _audio(data.audio_key, user) if data.audio_key else None
    idea = Idea(author_id=user.id, person_id=person_id, text=data.text, references=data.references,
                category=data.category, question=data.question, audio_url=audio, audio_duration=data.audio_duration if audio else None)
    db.add(idea)
    db.commit()
    db.refresh(idea)
    return to_out(idea, user)


@router.get("/ideas/{idea_id}", response_model=IdeaOut)
def get_idea(idea_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    idea = get_visible_idea(idea_id, user, db)
    if idea.author_id != user.id:
        db.execute(update(Notification).where(
            Notification.user_id == user.id, Notification.idea_id == idea.id, Notification.read_at.is_(None)
        ).values(read_at=utcnow()))
        db.commit()
    return to_out(idea, user)


@router.patch("/ideas/{idea_id}", response_model=IdeaOut)
async def update_idea(idea_id: int, data: IdeaUpdate, user: User = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    idea = get_own_idea(idea_id, user, db)
    sent = data.model_fields_set
    if "person_id" in sent and data.person_id != idea.person_id:
        if idea.shared_at:
            raise HTTPException(409, tr("errores.deja-de-compartir-la-idea-antes-de-cambiarla-de"))
        idea.person_id = get_own_person(data.person_id, user, db).id if data.person_id is not None else None
    for field in ("text", "references", "category", "question"):
        if field in sent:
            setattr(idea, field, getattr(data, field))
    if data.remove_audio:
        idea.audio_url = idea.audio_duration = None
    if data.audio_key:
        idea.audio_url = await _audio(data.audio_key, user)
        idea.audio_duration = data.audio_duration
    elif "audio_duration" in sent and idea.audio_url:
        idea.audio_duration = data.audio_duration
    _require_content(idea)
    idea.updated_at = utcnow()
    db.commit()
    db.refresh(idea)
    return to_out(idea, user)


@router.delete("/ideas/{idea_id}", status_code=204)
def delete_idea(idea_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    idea = get_own_idea(idea_id, user, db)
    db.execute(delete(Notification).where(Notification.idea_id == idea.id))   # SQLite no aplica la FK
    db.delete(idea)
    db.commit()


# ---------- Compartir ----------
@router.post("/ideas/{idea_id}/share", response_model=IdeaOut)
def share(idea_id: int, later: Later = Depends(get_later), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Comparte la idea en vuestro cofre. Si la persona aún no tiene cuenta, queda compartida y la verá al conectaros."""
    idea = get_own_idea(idea_id, user, db)
    if idea.person_id is None:
        raise HTTPException(409, tr("errores.esta-idea-es-solo-para-ti-elige-en-que-cofre-va"))
    if idea.shared_at:
        return to_out(idea, user)
    idea.shared_at = utcnow()
    db.commit()
    to_id = idea.person.linked_user_id
    if to_id and to_id != user.id:
        already = db.scalar(select(Notification.id).where(
            Notification.user_id == to_id, Notification.idea_id == idea.id, Notification.kind == "idea_shared"))
        if already:   # la compartió, la dejó de compartir y la vuelve a compartir: el mismo aviso, como nuevo
            db.execute(update(Notification).where(Notification.id == already)
                       .values(read_at=None, created_at=utcnow()))
        else:
            db.add(Notification(user_id=to_id, actor_id=user.id, kind="idea_shared", idea_id=idea.id))
        db.commit()
        first = user.full_name.split(" ")[0]
        preview = (idea.text or "").split("\n")[0]
        body = (preview[:88] + "…" if len(preview) > 90 else preview) or msg("push.idea-de-voz")
        send_push(db, [to_id], msg("push.idea", name=first), body, f"/idea/{idea.id}", tag=f"idea-{idea.id}", later=later)
    return to_out(idea, user)


@router.post("/ideas/{idea_id}/unshare", response_model=IdeaOut)
def unshare(idea_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Vuelve a ser privada: la otra persona deja de verla (y su aviso deja de salir)."""
    idea = get_own_idea(idea_id, user, db)
    idea.shared_at = None
    db.commit()
    return to_out(idea, user)


@router.post("/ideas/{idea_id}/converted", response_model=IdeaOut)
def mark_converted(idea_id: int, data: IdeaConvertedIn, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Marca en qué recuerdo o cápsula se convirtió. La idea no se borra.
    El recuerdo o la cápsula tienen que ser tuyos."""
    idea = get_own_idea(idea_id, user, db)
    model = Memory if data.kind == "memory" else TimeCapsule
    target = db.get(model, data.id)
    if not target or target.author_id != user.id:
        raise HTTPException(404, tr("errores.recuerdo-no-encontrado") if data.kind == "memory" else tr("errores.capsula-no-encontrada"))
    idea.converted_kind, idea.converted_id = data.kind, data.id
    db.commit()
    return to_out(idea, user)


# ---------- Para otros routers ----------
def idea_audio_for(idea_id: int, user: User, db: Session) -> str:
    """La nota de voz de una idea tuya, para reutilizarla al convertirla en un recuerdo o una cápsula."""
    idea = get_own_idea(idea_id, user, db)
    if not idea.audio_url:
        raise HTTPException(422, tr("errores.esa-idea-no-tiene-nota-de-voz"))
    return idea.audio_url


def remove_user_ideas(user: User, db: Session):
    """Al eliminar una cuenta: sus ideas y los avisos de ellas."""
    mine = select(Idea.id).where(Idea.author_id == user.id)
    db.execute(delete(Notification).where(Notification.idea_id.in_(mine)))
    db.execute(delete(Idea).where(Idea.author_id == user.id))


def remove_person_ideas(person: Person, db: Session):
    """Al borrar a una persona de tu lista: las ideas de su cofre (SQLite no aplica el CASCADE)."""
    ids = select(Idea.id).where(Idea.person_id == person.id)
    db.execute(delete(Notification).where(Notification.idea_id.in_(ids)))
    db.execute(delete(Idea).where(Idea.person_id == person.id))
