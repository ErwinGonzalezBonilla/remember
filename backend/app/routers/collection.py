"""Colección del cofre: canciones, videos y enlaces que queréis conservar ("Música y dedicatorias", "Videos",
"Aprendizaje", "Otros").

Privacidad (la misma que tenían las canciones): en el cofre de una persona ves lo que tú añadiste para ella y,
si estáis conectados, lo que ella añadió para ti. Nadie más. Solo quien lo añadió lo edita o lo borra.
La vista previa (título, miniatura, fuente) se lee en el servidor con protección SSRF (app/linkpreview.py).
"""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.orm import Session

from .. import linkpreview
from ..database import get_db
from ..deps import get_current_user, get_own_person
from ..later import Later, get_later
from ..models import CollectionItem, LinkPreviewLog, Notification, Person, Song, User
from ..plan import requires
from ..push import send_push
from ..schemas import CollectionIn, CollectionOut, CollectionUpdate, LinkPreviewIn, LinkPreviewOut

router = APIRouter(prefix="/api", tags=["colección"])

PREVIEWS_PER_HOUR = 30   # vistas previas descargadas por usuario y hora (las de la caché no cuentan)
TOO_MANY = "Espera un poco antes de añadir más enlaces: has añadido muchos en poco rato."

CATEGORY_LABEL = {"musica": "Música y dedicatorias", "videos": "Videos", "aprendizaje": "Aprendizaje", "otros": "Otros"}


def chest_items(person: Person, user: User):
    """Los tuyos para esa persona y, si estáis conectados, los suyos para ti."""
    cond = and_(CollectionItem.author_id == user.id, CollectionItem.person_id == person.id)
    if person.linked_user_id:
        theirs = and_(CollectionItem.author_id == person.linked_user_id,
                      CollectionItem.person_id.in_(select(Person.id).where(Person.owner_id == person.linked_user_id,
                                                                           Person.linked_user_id == user.id)))
        cond = or_(cond, theirs)
    return cond


def to_out(item: CollectionItem, user: User, names: dict[int, str]) -> CollectionOut:
    embed = linkpreview.player(item.url)
    return CollectionOut(
        id=item.id, url=item.url, title=item.title, category=item.category, provider=item.provider, source=item.source,
        description=item.description, artist=item.artist, thumbnail_url=item.thumbnail_url, duration=item.duration,
        note=item.note, embed_url=embed[1] if embed else None, mine=item.author_id == user.id,
        author_name=names.get(item.author_id, ""), created_at=item.created_at)


def _own_item(item_id: int, user: User, db: Session) -> CollectionItem:
    item = db.get(CollectionItem, item_id)
    if not item or item.author_id != user.id:
        raise HTTPException(404, "No encontrado.")
    return item


def check_preview_limit(url: str, user: User, db: Session):
    """Como mucho PREVIEWS_PER_HOUR descargas por usuario y hora (en la base de datos, para que valga aunque haya
    varias instancias). Lo que ya está en la caché no descarga nada y no cuenta. 429 con un mensaje amable si se pasa."""
    if linkpreview.cached(url):
        return
    hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
    db.execute(delete(LinkPreviewLog).where(LinkPreviewLog.user_id == user.id, LinkPreviewLog.created_at < hour_ago))
    recent = db.scalar(select(func.count(LinkPreviewLog.id)).where(LinkPreviewLog.user_id == user.id)) or 0
    if recent >= PREVIEWS_PER_HOUR:
        db.commit()
        raise HTTPException(429, TOO_MANY)
    db.add(LinkPreviewLog(user_id=user.id))
    db.commit()


@router.post("/collection/preview", response_model=LinkPreviewOut)
async def link_preview(data: LinkPreviewIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Título, miniatura y fuente de un enlace, para rellenar "Agregar un enlace". Si no se puede leer, found=False."""
    await run_in_threadpool(check_preview_limit, data.url, user, db)
    return await run_in_threadpool(linkpreview.preview, data.url)


@router.get("/people/{person_id}/collection", response_model=list[CollectionOut])
def list_collection(person_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    person = get_own_person(person_id, user, db)
    items = db.scalars(select(CollectionItem).where(chest_items(person, user))
                       .order_by(CollectionItem.created_at.desc(), CollectionItem.id.desc())).all()
    ids = {i.author_id for i in items}
    names = dict(db.execute(select(User.id, User.full_name).where(User.id.in_(ids))).all()) if ids else {}
    return [to_out(i, user, names) for i in items]


@router.post("/people/{person_id}/collection", response_model=CollectionOut, status_code=201,
             dependencies=[requires("coleccion")])
def add_item(person_id: int, data: CollectionIn, later: Later = Depends(get_later),
             user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    person = get_own_person(person_id, user, db)
    check_preview_limit(data.url, user, db)
    # La vista previa se lee aquí (o sale de la caché de "Agregar un enlace"): la miniatura nunca la pone el navegador
    info = linkpreview.preview(data.url)
    item = CollectionItem(
        author_id=user.id, person_id=person.id, url=data.url, category=data.category,
        title=(data.title or "").strip() or info["title"], provider=info["provider"], source=info["source"],
        description=info["description"], artist=info["artist"], thumbnail_url=info["thumbnail_url"],
        duration=info["duration"], note=(data.note or "").strip() or None)
    db.add(item)
    db.commit()
    db.refresh(item)
    notify_added(item, person, user, db, later)
    return to_out(item, user, {user.id: user.full_name})


def notify_added(item: CollectionItem, person: Person, user: User, db: Session, later: Later):
    """Si estáis conectados, la otra persona lo verá en su cofre: aviso en la app y en el móvil (después de responder)."""
    if not person.linked_user_id:
        return
    theirs = db.scalar(select(Person.id).where(Person.owner_id == person.linked_user_id, Person.linked_user_id == user.id))
    if not theirs:
        return
    db.add(Notification(user_id=person.linked_user_id, actor_id=user.id, kind="collection", collection_item_id=item.id))
    db.commit()
    first = user.full_name.split(" ")[0]
    emoji = " 🎵" if item.category == "musica" else ""
    send_push(db, [person.linked_user_id], f"{first} añadió algo a vuestra colección{emoji}",
              " · ".join(x for x in (item.title, CATEGORY_LABEL[item.category]) if x), f"/personas/{theirs}/coleccion",
              tag=f"collection-{user.id}", later=later)


@router.patch("/collection/{item_id}", response_model=CollectionOut)
def update_item(item_id: int, data: CollectionUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = _own_item(item_id, user, db)
    sent = data.model_fields_set
    if "title" in sent and data.title:
        item.title = data.title.strip() or item.title
    if "category" in sent and data.category:
        item.category = data.category
    if "note" in sent:
        item.note = (data.note or "").strip() or None
    item.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(item)
    return to_out(item, user, {user.id: user.full_name})


@router.delete("/collection/{item_id}", status_code=204)
def delete_item(item_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = _own_item(item_id, user, db)
    db.query(Notification).filter(Notification.collection_item_id == item.id).delete()
    db.delete(item)
    db.commit()


def migrate_songs(db: Session) -> int:
    """Copia a la Colección ("Música y dedicatorias") las canciones que aún no estén. Sin perder nada: título,
    artista, enlace, nota, autor, cofre y fecha. Se puede ejecutar las veces que haga falta (song_id es único).
    La tabla de canciones se deja tal cual, como copia de seguridad."""
    done = select(CollectionItem.song_id).where(CollectionItem.song_id.is_not(None))
    songs = db.scalars(select(Song).where(Song.id.not_in(done)).order_by(Song.id)).all()
    for s in songs:
        provider = linkpreview.provider_of(s.url)
        vid = linkpreview.youtube_id(s.url) if provider == "youtube" else None
        db.add(CollectionItem(
            author_id=s.author_id, person_id=s.person_id, url=s.url, title=s.title, category="musica",
            provider=provider, source=linkpreview.SOURCES.get(provider), artist=s.artist, note=s.note,
            thumbnail_url=f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if vid else None,
            song_id=s.id, created_at=s.created_at))
    if songs:
        db.commit()
    return len(songs)
