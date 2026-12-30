from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import and_, exists, or_, select
from sqlalchemy.orm import Session

from .database import get_db
from .i18n import tr
from .models import Idea, Memory, MemoryTag, Person, User, UserSession
from .security import decode_access_token
from .sessions import touch

bearer = HTTPBearer(auto_error=False)


EXPIRED = tr("errores.tu-sesion-ha-caducado-vuelve-a-iniciar-sesion")


def get_current_user(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    """El usuario del token, si su sesión sigue activa. Una sola consulta (usuario + sesión), como antes.
    Deja en request.state.session_id la sesión de esta petición ("Este dispositivo")."""
    claims = decode_access_token(creds.credentials) if creds else None
    if not claims:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, EXPIRED)
    user_id, session_id = claims
    if session_id is None:
        # Token anterior a las sesiones: vale hasta que se cierren las demás sesiones o cambie la contraseña
        user = db.get(User, user_id)
        if not user or user.sessions_since is not None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, EXPIRED)
    else:
        row = db.execute(
            select(User, UserSession.last_used_at).join(UserSession, UserSession.user_id == User.id)
            .where(User.id == user_id, UserSession.id == session_id, UserSession.revoked_at.is_(None))
        ).first()
        if not row:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, EXPIRED)
        user, last_used = row
        touch(db, session_id, last_used)
    request.state.session_id = session_id
    return user


def visible_to(user: User):
    """Regla de privacidad de REHOMI, en una sola condición:
    ves un recuerdo si lo creaste tú o si estás etiquetado en él con tu cuenta vinculada
    (esto último se activa en la parte 2, cuando se abre tu cofre)."""
    tagged_me = exists().where(
        MemoryTag.memory_id == Memory.id,
        MemoryTag.person_id == Person.id,
        Person.linked_user_id == user.id,
    )
    return or_(Memory.author_id == user.id, tagged_me)


def get_visible_memory(memory_id: int, user: User, db: Session, options=()) -> Memory:
    """404 (no 403) si no puedes verlo: ni siquiera revelamos que existe. `options`: lo que se carga en bloque."""
    memory = db.scalar(select(Memory).where(Memory.id == memory_id, visible_to(user)).options(*options))
    if not memory:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("errores.recuerdo-no-encontrado"))
    return memory


def get_own_person(person_id: int, user: User, db: Session) -> Person:
    person = db.get(Person, person_id)
    if not person or person.owner_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("errores.persona-no-encontrada"))
    return person


def idea_visible_to(user: User):
    """Regla de privacidad de las ideas: ves una idea si la escribiste tú, o si está compartida (shared_at) y
    es del cofre de tu cuenta (su Person.linked_user_id eres tú: estáis conectados). Nada más."""
    shared_with_me = and_(
        Idea.shared_at.is_not(None),
        exists().where(Person.id == Idea.person_id, Person.linked_user_id == user.id),
    )
    return or_(Idea.author_id == user.id, shared_with_me)


def get_visible_idea(idea_id: int, user: User, db: Session) -> Idea:
    """404 si no puedes verla: una idea privada ni siquiera existe para la otra persona."""
    idea = db.scalar(select(Idea).where(Idea.id == idea_id, idea_visible_to(user)))
    if not idea:
        raise HTTPException(status.HTTP_404_NOT_FOUND, tr("errores.idea-no-encontrada"))
    return idea


def get_own_idea(idea_id: int, user: User, db: Session) -> Idea:
    """Solo su autor la cambia. A quien solo puede verla, 403; a cualquier otra persona, 404."""
    idea = get_visible_idea(idea_id, user, db)
    if idea.author_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, tr("errores.solo-quien-guardo-esta-idea-puede-cambiarla"))
    return idea
