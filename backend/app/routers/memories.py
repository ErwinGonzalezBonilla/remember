from collections import Counter
from datetime import date

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from ..i18n import msg, tr
from ..later import Later, get_later
from ..database import get_db
from ..deps import get_current_user, get_own_person, get_visible_memory, visible_to
from ..on_this_day import memory_day, on_this_day, utc_today
from ..plan import check_feature, has_feature
from pydantic import TypeAdapter, ValidationError

from ..models import Comment, Memory, MemoryMedia, MemoryTag, Notification, Person, Reaction, User
from ..schemas import (MEDIA_MAX, ChestMediaOut, CommentIn, MapPointOut, CommentOut, MediaAddIn, MediaItemOut, MediaKeyIn, MediaOrderIn,
                       MemoryDetailOut, MemoryOut, MemoryUpdate, PersonTag, ReactionIn, StarIn, clean_milestone)
from ..geocode import geocode
from ..push import send_push
from ..storage import media_from, poster_from
from .ideas import idea_audio_for
from .notifications import mark_memory_read, notify_comment, notify_tagged

router = APIRouter(prefix="/api", tags=["recuerdos"])

KINDS = {"photo", "video", "audio", "text"}
ALBUM_KINDS = {"photo", "video"}

# Carga en bloque lo que necesita to_out(): ~6 consultas en total en vez de 4-5 por recuerdo
EAGER = (joinedload(Memory.author), selectinload(Memory.tags).joinedload(MemoryTag.person),
         selectinload(Memory.reactions), selectinload(Memory.comments), selectinload(Memory.media))


# El detalle, además, con quién escribió cada comentario
DETAIL = (*EAGER[:3], selectinload(Memory.comments).joinedload(Comment.author), selectinload(Memory.media))


def media_items(memory: Memory) -> list[MediaItemOut]:
    """El álbum. Un recuerdo antiguo de foto o video, sin filas en memory_media, es un álbum de un elemento."""
    if memory.media:
        return [MediaItemOut(id=m.id, kind=m.kind, url=m.url, poster_url=m.poster_url, position=i)
                for i, m in enumerate(memory.media)]
    if memory.kind in ALBUM_KINDS and memory.media_url:
        return [MediaItemOut(id=None, kind=memory.kind, url=memory.media_url, poster_url=memory.poster_url, position=0)]
    return []


def _media_count(memory: Memory) -> int:
    return len(memory.media) or (1 if memory.kind in ALBUM_KINDS and memory.media_url else 0)


def _sync_cover(memory: Memory):
    """Numera el álbum de nuevo y copia el primer elemento a la portada (media_url, poster_url y kind)."""
    for i, m in enumerate(memory.media):
        m.position = i
    if memory.media:
        first = memory.media[0]
        memory.media_url, memory.poster_url, memory.kind = first.url, first.poster_url, first.kind


async def _resolve_items(items: list[MediaKeyIn], user: User) -> list[MemoryMedia]:
    """Comprueba cada archivo como media_key: que sea tuyo, que exista y que su tamaño y tipo sean válidos."""
    out = []
    for it in items:
        url = await media_from(None, it.key, user.id, it.kind, f"u{user.id}")
        poster = await poster_from(it.poster_key, user.id) if it.kind == "video" else None
        out.append(MemoryMedia(kind=it.kind, url=url, poster_url=poster))
    return out


def _parse_media_keys(raw: str) -> list[MediaKeyIn]:
    try:
        items = TypeAdapter(list[MediaKeyIn]).validate_json(raw)
    except ValidationError:
        raise HTTPException(422, tr("errores.la-lista-de-archivos-no-es-valida"))
    if not items:
        raise HTTPException(422, tr("errores.adjunta-al-menos-una-foto-o-un-video"))
    if len(items) > MEDIA_MAX:
        raise HTTPException(422, tr("errores.album-lleno", max=MEDIA_MAX))
    return items


def _tag(person: Person, memory: Memory, user: User) -> PersonTag:
    """La fecha de nacimiento solo la ve quien guardó el recuerdo, o la propia persona etiquetada:
    el resto de etiquetados no recibe el cumpleaños que el autor guardó de otras personas."""
    own_birthday = memory.author_id == user.id or person.linked_user_id == user.id
    return PersonTag(id=person.id, name=person.name, relation=person.relation, relation_label=person.relation_label,
                     photo_url=person.photo_url, birth_date=person.birth_date if own_birthday else None)


def to_out(memory: Memory, user: User) -> MemoryOut:
    counts = Counter(r.emoji for r in memory.reactions)
    mine = next((r.emoji for r in memory.reactions if r.user_id == user.id), None)
    return MemoryOut(
        id=memory.id, kind=memory.kind, title=memory.title, description=memory.description,
        media_url=memory.media_url, poster_url=memory.poster_url, location=memory.location, happened_on=memory.happened_on,
        milestone=memory.milestone, created_at=memory.created_at, author_id=memory.author_id, author_name=memory.author.full_name,
        people=[_tag(t.person, memory, user) for t in memory.tags],
        reactions=dict(counts), my_reaction=mine, comment_count=len(memory.comments),
        can_edit=memory.author_id == user.id, media_count=_media_count(memory), starred=bool(memory.starred),
    )


def to_detail(memory: Memory, user: User) -> MemoryDetailOut:
    return MemoryDetailOut(
        **to_out(memory, user).model_dump(),
        comments=[CommentOut(id=c.id, body=c.body, author_id=c.author_id, author_name=c.author.full_name,
                             author_avatar=c.author.avatar_url, created_at=c.created_at, parent_id=c.parent_id)
                  for c in memory.comments],
        media=media_items(memory),
    )


def _own_people(person_ids: list[int], user: User, db: Session) -> list[Person]:
    """Solo puedes etiquetar a personas de tu propia lista."""
    ids = set(person_ids)
    if not ids:
        return []
    people = db.scalars(select(Person).where(Person.id.in_(ids), Person.owner_id == user.id)).all()
    if len(people) != len(ids):
        raise HTTPException(422, tr("errores.alguna-de-las-personas-etiquetadas-no-esta-en-tu"))
    return list(people)


def _parse_ids(raw: str | None) -> list[int]:
    if not raw:
        return []
    try:
        return [int(x) for x in raw.split(",") if x.strip()]
    except ValueError:
        raise HTTPException(422, tr("errores.etiquetas-no-validas"))


def _require_author(memory: Memory, user: User):
    if memory.author_id != user.id:
        raise HTTPException(403, tr("errores.solo-quien-guardo-este-recuerdo-puede-cambiarlo"))


def locate_memory(memory_id: int, location: str):
    """Coordenadas del lugar (Nominatim), después de responder. Con su propia sesión: la de la petición ya se cerró.
    Si mientras tanto cambiaron el lugar, no se toca."""
    from ..database import SessionLocal
    coords = geocode(location)
    with SessionLocal() as db:
        memory = db.get(Memory, memory_id)
        if memory and memory.location == location:
            if coords:
                memory.lat, memory.lng = coords
            memory.geo_tried = True
            db.commit()


LOCATE_ON_MAP = 2   # lugares sin coordenadas que el mapa completa en cada visita (Nominatim: 1 por segundo)

def chest_condition(person_id: int, user: User, db: Session):
    """El cofre de una persona: lo que tú etiquetaste con ella y, si está conectada,
    también lo que ella guardó y etiquetó contigo (lo que compartís). Siempre junto a visible_to(user)."""
    person = get_own_person(person_id, user, db)
    cond = Memory.tags.any(MemoryTag.person_id == person.id)
    if person.linked_user_id:
        from_them = and_(Memory.author_id == person.linked_user_id,
                         Memory.tags.any(MemoryTag.person.has(Person.linked_user_id == user.id)))
        cond = or_(cond, from_them)
    return cond


@router.get("/memories/media", response_model=list[ChestMediaOut])
def chest_media(
    person_id: int = Query(..., description="El cofre de esta persona"),
    kind: str = Query("photo", pattern="^(photo|video)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Galería del cofre: cada foto (o video) de los álbumes compartidos con esa persona, del recuerdo más reciente al
    más antiguo. Misma regla que el cofre: solo lo que ves y lo que compartís."""
    q = (select(Memory).where(visible_to(user), chest_condition(person_id, user, db))
         .order_by(Memory.happened_on.desc().nulls_last(), Memory.created_at.desc()).limit(500)
         .options(selectinload(Memory.media)))
    out = []
    for m in db.scalars(q).unique():
        for it in media_items(m):
            if it.kind == kind:
                out.append(ChestMediaOut(memory_id=m.id, title=m.title, happened_on=m.happened_on or m.created_at.date(),
                                         kind=it.kind, url=it.url, poster_url=it.poster_url, position=it.position,
                                         starred=bool(m.starred), milestone=m.milestone))
    return out


@router.get("/memories/map", response_model=list[MapPointOut])
def chest_map(person_id: int = Query(..., description="El cofre de esta persona"),
              user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Mapa del cofre: los recuerdos compartidos con esa persona que tienen lugar con coordenadas.
    Antes completa unos pocos lugares que aún no se buscaron (p. ej. si en Vercel la búsqueda no llegó a terminar)."""
    pending = db.execute(select(Memory.id, Memory.location).where(
        visible_to(user), chest_condition(person_id, user, db), Memory.author_id == user.id,
        Memory.location.is_not(None), Memory.lat.is_(None), Memory.geo_tried.is_not(True))
        .order_by(Memory.id.desc()).limit(LOCATE_ON_MAP)).all()
    if pending:
        for memory_id, location in pending:
            locate_memory(memory_id, location)
        db.expire_all()
    q = (select(Memory).where(visible_to(user), chest_condition(person_id, user, db),
                              Memory.lat.is_not(None), Memory.lng.is_not(None))
         .order_by(Memory.happened_on.desc().nulls_last(), Memory.created_at.desc()).limit(500))
    out = []
    for m in db.scalars(q):
        thumb = m.media_url if m.kind == "photo" else m.poster_url if m.kind == "video" else None
        out.append(MapPointOut(memory_id=m.id, title=m.title, kind=m.kind, location=m.location, lat=m.lat, lng=m.lng,
                               happened_on=m.happened_on or m.created_at.date(), thumb_url=thumb))
    return out


@router.get("/memories", response_model=list[MemoryOut])
def list_memories(
    person_id: int | None = Query(None),
    kind: str | None = Query(None),
    untagged: bool = Query(False, description="Solo los que no tienen a nadie etiquetado"),
    tagged: bool = Query(False, description="Solo los que son con alguien (sin los \"Solo para mí\")"),
    limit: int = Query(200, le=500),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = select(Memory).where(visible_to(user))
    if person_id is not None:
        q = q.where(chest_condition(person_id, user, db))
    if untagged:
        q = q.where(~Memory.tags.any())
    if tagged:
        q = q.where(Memory.tags.any())
    if kind in KINDS:
        q = q.where(Memory.kind == kind)
    q = q.order_by(Memory.happened_on.desc().nulls_last(), Memory.created_at.desc()).limit(limit).options(*EAGER)
    return [to_out(m, user) for m in db.scalars(q).unique()]


@router.post("/memories", response_model=MemoryOut, status_code=201)
async def create_memory(
    kind: str = Form(...),
    title: str = Form(..., min_length=1, max_length=120),
    description: str | None = Form(None),
    location: str | None = Form(None),
    happened_on: date | None = Form(None),
    person_ids: str | None = Form(None, description="IDs separados por coma: 3,7"),
    milestone: str | None = Form(None, description="Momento especial: 'Primeros pasos'…"),
    file: UploadFile | None = File(None),
    media_key: str | None = Form(None, description="Clave del archivo ya subido con /api/uploads"),
    poster_key: str | None = Form(None, description="Miniatura del video (JPEG) ya subida"),
    media_keys: str | None = Form(None, description='Álbum: lista JSON [{"key", "kind", "poster_key"}]'),
    idea_audio: int | None = Form(None, description="Audio: reutilizar la nota de voz de esta idea tuya"),
    later: Later = Depends(get_later), user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if kind not in KINDS:
        raise HTTPException(422, tr("errores.tipo-de-recuerdo-no-valido"))
    if kind == "audio":
        check_feature(user, "notas_de_voz")
    try:
        milestone = clean_milestone(milestone)
    except ValueError as e:
        raise HTTPException(422, str(e))
    people = _own_people(_parse_ids(person_ids), user, db)
    media_url = poster_url = None
    album: list[MemoryMedia] = []
    if media_keys:
        album = await _resolve_items(_parse_media_keys(media_keys), user)
    elif kind == "text":
        if not (description or "").strip():
            raise HTTPException(422, tr("errores.escribe-el-texto-de-tu-nota"))
    elif kind == "audio" and idea_audio and not file and not media_key:
        media_url = idea_audio_for(idea_audio, user, db)   # la idea convertida en recuerdo (la idea se queda)
    else:
        if not file and not media_key:
            raise HTTPException(422, tr("errores.adjunta-el-archivo-del-recuerdo"))
        media_url = await media_from(file, media_key, user.id, kind, f"u{user.id}")
        if kind == "video":
            poster_url = await poster_from(poster_key, user.id)
        if kind in ALBUM_KINDS:
            album = [MemoryMedia(kind=kind, url=media_url, poster_url=poster_url)]

    memory = Memory(
        author_id=user.id, kind=kind, title=title.strip(),
        description=(description or "").strip() or None, location=(location or "").strip() or None,
        happened_on=happened_on, media_url=media_url, poster_url=poster_url, milestone=milestone,
        tags=[MemoryTag(person_id=p.id) for p in people], media=album,
    )
    _sync_cover(memory)  # con álbum, el tipo y la portada son los del primer elemento
    db.add(memory)
    db.commit()
    db.refresh(memory)
    if memory.location:
        # Para el mapa del cofre, después de responder. Si no se encuentra, el recuerdo se queda sin punto.
        later.add_nowait(locate_memory, memory.id, memory.location)
    notify_tagged(memory, {p.id for p in people}, user, db, later=later)
    return to_out(memory, user)


# Declarada antes de /memories/{memory_id} para que "on-this-day" no se lea como un id
@router.get("/memories/on-this-day", response_model=list[MemoryOut])
def memories_on_this_day(
    today: date | None = Query(None, description="Fecha local del móvil (AAAA-MM-DD)"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Un día como hoy: recuerdos visibles de años anteriores con el mismo día y mes, del más antiguo al más reciente.
    `today` es la fecha local de quien mira; si se aleja más de un día de la fecha UTC, se usa la UTC."""
    utc = utc_today()
    if today is None or abs((today - utc).days) > 1:
        today = utc
    if not has_feature(user, "recuerdos_anteriores"):
        return []
    memories = db.scalars(on_this_day(user, today).options(*EAGER)).unique().all()
    return [to_out(m, user) for m in sorted(memories, key=memory_day)]


@router.get("/memories/{memory_id}", response_model=MemoryDetailOut)
def get_memory(memory_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memory = get_visible_memory(memory_id, user, db, DETAIL)
    mark_memory_read(memory.id, user, db)
    return to_detail(memory, user)


@router.put("/memories/{memory_id}", response_model=MemoryDetailOut)
def update_memory(memory_id: int, data: MemoryUpdate, later: Later = Depends(get_later), user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    memory = get_visible_memory(memory_id, user, db)
    _require_author(memory, user)
    people = _own_people(data.person_ids, user, db)
    memory.title = data.title.strip()
    memory.description = (data.description or "").strip() or None
    location = (data.location or "").strip() or None
    relocate = location != memory.location or (location and memory.lat is None)
    if relocate:
        memory.lat = memory.lng = memory.geo_tried = None
    memory.location = location
    memory.happened_on = data.happened_on
    if "milestone" in data.model_fields_set:  # si no lo envían, se queda como estaba
        memory.milestone = data.milestone
    wanted = {p.id for p in people}
    added = wanted - {t.person_id for t in memory.tags}
    memory.tags = [t for t in memory.tags if t.person_id in wanted] + [MemoryTag(person_id=pid) for pid in added]
    db.commit()
    db.refresh(memory)
    if relocate and location:
        later.add_nowait(locate_memory, memory.id, location)
    notify_tagged(memory, added, user, db, later=later)
    return to_detail(memory, user)


@router.delete("/memories/{memory_id}", status_code=204)
def delete_memory(memory_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memory = get_visible_memory(memory_id, user, db)
    _require_author(memory, user)
    db.execute(delete(Notification).where(Notification.memory_id == memory.id))
    db.delete(memory)
    db.commit()


# ---------- Álbum ----------
def _album_memory(memory_id: int, user: User, db: Session) -> Memory:
    memory = get_visible_memory(memory_id, user, db)
    _require_author(memory, user)
    if memory.kind not in ALBUM_KINDS:
        raise HTTPException(422, tr("errores.solo-los-recuerdos-de-fotos-y-videos-tienen"))
    if not memory.media and memory.media_url:  # recuerdo antiguo: su foto pasa a ser la primera fila
        memory.media.append(MemoryMedia(kind=memory.kind, url=memory.media_url, poster_url=memory.poster_url))
        db.flush()
    return memory


def _album_saved(memory: Memory, user: User, db: Session) -> MemoryDetailOut:
    _sync_cover(memory)
    db.commit()
    db.refresh(memory)
    return to_detail(memory, user)


@router.post("/memories/{memory_id}/media", response_model=MemoryDetailOut, status_code=201)
async def add_media(memory_id: int, data: MediaAddIn, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    memory = _album_memory(memory_id, user, db)
    if len(memory.media) + len(data.items) > MEDIA_MAX:
        raise HTTPException(422, tr("errores.album-lleno", max=MEDIA_MAX))
    memory.media.extend(await _resolve_items(data.items, user))
    return _album_saved(memory, user, db)


@router.delete("/memories/{memory_id}/media/{media_id}", response_model=MemoryDetailOut)
def remove_media(memory_id: int, media_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memory = _album_memory(memory_id, user, db)
    item = next((m for m in memory.media if m.id == media_id), None)
    if not item:
        raise HTTPException(404, tr("errores.esa-foto-no-esta-en-el-recuerdo"))
    if len(memory.media) == 1:
        raise HTTPException(422, tr("errores.el-recuerdo-necesita-al-menos-una-foto-o-un"))
    memory.media.remove(item)
    return _album_saved(memory, user, db)


@router.put("/memories/{memory_id}/media/order", response_model=MemoryDetailOut)
def reorder_media(memory_id: int, data: MediaOrderIn, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    memory = _album_memory(memory_id, user, db)
    by_id = {m.id: m for m in memory.media}
    if len(data.ids) != len(by_id) or set(data.ids) != set(by_id):
        raise HTTPException(422, tr("errores.el-orden-debe-incluir-todas-las-fotos-del"))
    memory.media = [by_id[i] for i in data.ids]
    return _album_saved(memory, user, db)


# ---------- Reacciones ----------
@router.put("/memories/{memory_id}/star", response_model=MemoryOut)
def star(memory_id: int, data: StarIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Destacar un recuerdo en el cofre ("Momentos destacados"). Solo quien lo guardó."""
    memory = get_visible_memory(memory_id, user, db)
    _require_author(memory, user)
    memory.starred = data.starred
    db.commit()
    return to_out(memory, user)


@router.put("/memories/{memory_id}/reaction", response_model=MemoryOut)
def react(memory_id: int, data: ReactionIn, later: Later = Depends(get_later), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memory = get_visible_memory(memory_id, user, db)
    existing = next((r for r in memory.reactions if r.user_id == user.id), None)
    if existing:
        existing.emoji = data.emoji
    else:
        memory.reactions.append(Reaction(user_id=user.id, emoji=data.emoji))
    db.commit()
    if memory.author_id != user.id:
        send_push(db, [memory.author_id], msg("push.reaccion", name=user.full_name.split(" ")[0], emoji=data.emoji),
                  msg("push.entre-comillas", text=memory.title), f"/recuerdo/{memory.id}", tag=f"reaction-{memory.id}", later=later)
    return to_out(memory, user)


@router.delete("/memories/{memory_id}/reaction", response_model=MemoryOut)
def unreact(memory_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memory = get_visible_memory(memory_id, user, db)
    existing = next((r for r in memory.reactions if r.user_id == user.id), None)
    if existing:
        memory.reactions.remove(existing)
        db.commit()
    return to_out(memory, user)


# ---------- Comentarios ----------
@router.post("/memories/{memory_id}/comments", response_model=MemoryDetailOut, status_code=201)
def add_comment(memory_id: int, data: CommentIn, later: Later = Depends(get_later), user: User = Depends(get_current_user),
                db: Session = Depends(get_db)):
    memory = get_visible_memory(memory_id, user, db)
    parent = None
    if data.parent_id is not None:
        parent = db.get(Comment, data.parent_id)
        if not parent or parent.memory_id != memory.id:
            raise HTTPException(422, tr("errores.ese-comentario-no-es-de-este-recuerdo"))
        if parent.parent_id:  # responder a una respuesta la cuelga del mismo comentario principal
            parent = db.get(Comment, parent.parent_id)
    memory.comments.append(Comment(author_id=user.id, body=data.body.strip(), parent_id=parent.id if parent else None))
    db.commit()
    db.refresh(memory)
    notify_comment(memory, user, db, data.body.strip(), reply_to=parent, later=later)
    return to_detail(memory, user)


@router.delete("/comments/{comment_id}", status_code=204)
def delete_comment(comment_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    comment = db.get(Comment, comment_id)
    if not comment:
        raise HTTPException(404, tr("errores.comentario-no-encontrado"))
    memory = get_visible_memory(comment.memory_id, user, db)
    if comment.author_id != user.id and memory.author_id != user.id:
        raise HTTPException(403, tr("errores.no-puedes-eliminar-este-comentario"))
    db.delete(comment)
    db.commit()
