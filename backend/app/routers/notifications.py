"""Avisos: "Félix guardó un recuerdo contigo", "Félix comentó en «…»", "Félix respondió a tu comentario",
"Félix compartió una idea contigo". Se crean al etiquetar a una persona conectada o al comentar, y se marcan como leídos al verlos."""
from datetime import datetime, timezone
from html import escape

from fastapi import APIRouter, Depends
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session, joinedload

from ..config import settings
from ..database import get_db
from ..deps import get_current_user, idea_visible_to, visible_to
from ..i18n import lang_of, msg, tr
from ..later import Later
from ..mailer import first_name, send_email
from ..push import send_push
from ..models import CollectionItem, Comment, Idea, Memory, Notification, Person, User
from ..schemas import NotificationOut, NotificationsOut

router = APIRouter(prefix="/api/notifications", tags=["avisos"])


def notify_tagged(memory: Memory, person_ids: set[int], author: User, db: Session, later=None):
    """Avisa (en la app y por correo) a las cuentas conectadas de las personas recién etiquetadas.
    El correo y el aviso en el móvil van después de responder (`later`)."""
    later = later or Later()
    if not person_ids:
        return
    users = db.scalars(select(User).join(Person, Person.linked_user_id == User.id).where(
        Person.id.in_(person_ids), Person.owner_id == author.id, User.id != author.id)).unique().all()
    for to in users:
        already = db.scalar(select(Notification.id).where(
            Notification.user_id == to.id, Notification.memory_id == memory.id, Notification.kind == "memory_tag"))
        if already:
            continue
        db.add(Notification(user_id=to.id, actor_id=author.id, kind="memory_tag", memory_id=memory.id))
        db.commit()
        send_push(db, [to.id], msg(f"push.guardo-{memory.kind}", name=author.full_name.split(" ")[0]),
                  msg("push.entre-comillas", text=memory.title), f"/recuerdo/{memory.id}", tag=f"memory-{memory.id}", later=later)
        lang = lang_of(to)
        later.add(send_email,
            to.email, tr("correo.etiqueta-asunto", lang, name=author.full_name), tr("correo.etiqueta-titulo", lang),
            [tr("correo.etiqueta-texto", lang, name=first_name(to.full_name), from_name=first_name(author.full_name),
                what=tr(f"archivos.una-{memory.kind}", lang), title=escape(memory.title)),
             tr("correo.etiqueta-entra", lang)],
            button=(tr("correo.etiqueta-boton", lang), f"{settings.public_url}/recuerdo/{memory.id}"), lang=lang,
        )


def notify_comment(memory: Memory, commenter: User, db: Session, body: str = "", reply_to: Comment | None = None, later=None):
    """Avisa (en la app y en el móvil) al autor del recuerdo y a las demás personas conectadas etiquetadas.
    Si es una respuesta, quien escribió el comentario original recibe "respondió a tu comentario" en su lugar
    (nunca si se responde a sí mismo)."""
    tagged = set(db.scalars(select(Person.linked_user_id).where(
        Person.id.in_([t.person_id for t in memory.tags]), Person.owner_id == memory.author_id,
        Person.linked_user_id.is_not(None))))
    replied = {reply_to.author_id} - {commenter.id} if reply_to else set()
    to = (tagged | {memory.author_id}) - {commenter.id} - replied
    for uid in to:
        db.add(Notification(user_id=uid, actor_id=commenter.id, kind="comment", memory_id=memory.id))
    for uid in replied:
        db.add(Notification(user_id=uid, actor_id=commenter.id, kind="reply", memory_id=memory.id))
    db.commit()
    text = (body if len(body) <= 90 else body[:88] + "…") or msg("push.comentario")
    first = commenter.full_name.split(' ')[0]
    if to:
        send_push(db, to, msg("push.comento", name=first, title=memory.title), text, f"/recuerdo/{memory.id}", tag=f"comment-{memory.id}", later=later)
    if replied:
        send_push(db, replied, msg("push.respondio", name=first), text, f"/recuerdo/{memory.id}", tag=f"reply-{memory.id}", later=later)


def mark_memory_read(memory_id: int, user: User, db: Session):
    db.execute(update(Notification).where(
        Notification.user_id == user.id, Notification.memory_id == memory_id, Notification.read_at.is_(None)
    ).values(read_at=datetime.now(timezone.utc)))
    db.commit()


def _visible(user: User):
    """Solo avisos de recuerdos, ideas o enlaces de la colección que siguen existiendo y que todavía puedes ver
    (una idea que se dejó de compartir, o un enlace de alguien con quien ya no estás conectado, no sale)."""
    mine_back = select(Person.linked_user_id).where(Person.owner_id == user.id, Person.linked_user_id.is_not(None))
    shared_items = (select(CollectionItem.id).join(Person, Person.id == CollectionItem.person_id)
                    .where(Person.linked_user_id == user.id, CollectionItem.author_id.in_(mine_back)))
    return select(Notification).where(
        Notification.user_id == user.id,
        or_(Notification.memory_id.in_(select(Memory.id).where(visible_to(user))),
            Notification.idea_id.in_(select(Idea.id).where(idea_visible_to(user))),
            Notification.collection_item_id.in_(shared_items)))


@router.get("", response_model=NotificationsOut)
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = _visible(user)
    unread = db.scalar(select(func.count()).select_from(q.where(Notification.read_at.is_(None)).subquery())) or 0
    items = db.scalars(q.order_by(Notification.created_at.desc()).limit(40)
                       .options(joinedload(Notification.actor), joinedload(Notification.memory),
                                joinedload(Notification.collection_item))).all()
    # El cofre (tuyo) de cada persona que añadió algo a la colección, para abrirlo desde el aviso
    actors = {n.actor_id for n in items if n.collection_item_id}
    chest = dict(db.execute(select(Person.linked_user_id, Person.id).where(
        Person.owner_id == user.id, Person.linked_user_id.in_(actors))).all()) if actors else {}
    return NotificationsOut(unread=unread, items=[NotificationOut(
        id=n.id, kind=n.kind, created_at=n.created_at, read=n.read_at is not None,
        actor_name=n.actor.full_name, actor_avatar=n.actor.avatar_url,
        memory_id=n.memory_id, memory_title=n.memory.title if n.memory else None,
        memory_kind=n.memory.kind if n.memory else None, idea_id=n.idea_id,
        item_title=n.collection_item.title if n.collection_item else None,
        person_id=chest.get(n.actor_id) if n.collection_item_id else None) for n in items])


@router.post("/read", status_code=204)
def read_all(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None))
               .values(read_at=datetime.now(timezone.utc)))
    db.commit()
