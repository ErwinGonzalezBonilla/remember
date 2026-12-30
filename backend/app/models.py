"""Modelo de REHOMI: el recuerdo es lo primero.

- User: quien tiene cuenta.
- Person: alguien de tu vida, con o sin cuenta (tu bebé, tu pareja, tu mejor amigo).
  Cada usuario tiene su propia lista. Todo lo etiquetado con una persona forma su "cofre".
  `linked_user_id` se rellena cuando esa persona crea su cuenta y aceptas la conexión (parte 2):
  en ese momento el cofre se abre para ella.
- Memory: foto, video, audio o nota. Pertenece a quien la crea y se etiqueta con 0..n personas.
- TimeCapsule: mensaje, fotos, videos y audios para una persona, sellados hasta una fecha.
  Borrador (sealed_at vacío) → Sellada → Abierta (cuando llega open_at).
- Idea: pensamiento, experiencia o enseñanza capturada en segundos (audio y/o texto) en el cofre de una persona.
  Privada hasta que su autor la comparte (shared_at).
"""
from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Float, Integer, JSON, Date, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120))
    # @usuario público para que te encuentren (parte 2). Opcional en cuentas antiguas.
    username: Mapped[str | None] = mapped_column(String(30), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    bio: Mapped[str | None] = mapped_column(String(160))
    birth_date: Mapped[date | None] = mapped_column(Date)
    # Tu familia (todo opcional): solo lo ven las personas conectadas contigo
    relationship_status: Mapped[str | None] = mapped_column(String(20))  # soltero · relacion · comprometido · casado
    partner_name: Mapped[str | None] = mapped_column(String(80))
    partner_person_id: Mapped[int | None] = mapped_column(Integer)        # su cofre en tu lista, si lo enlazas
    # {"parents": [{"name": "Rosa", "person_id": 3}, ...], "siblings": [...], "children": [...]}
    family: Mapped[dict | None] = mapped_column(JSON)
    # Terminó el registro nuevo (False solo mientras está a medias). Las cuentas anteriores quedan en True.
    onboarding_done: Mapped[bool | None] = mapped_column()
    # Al terminar el registro queda en True: la guía de su primer cofre (Bloque B) está sin ver. Vacío = no hay guía
    onboarding_tour_pending: Mapped[bool | None] = mapped_column()
    last_name: Mapped[str | None] = mapped_column(String(120))           # apellido (opcional)
    # Preferencias (vacío = valor por defecto: preguntas diarias activadas y DD/MM/AAAA)
    daily_questions: Mapped[bool | None] = mapped_column()
    date_format: Mapped[str | None] = mapped_column(String(10))           # DD/MM/AAAA · MM/DD/AAAA · AAAA-MM-DD
    # Idioma de la app y de sus correos y avisos (es, en…). Vacío: cuenta anterior que no ha vuelto a entrar (español)
    language: Mapped[str | None] = mapped_column(String(5))
    # Verificación en dos pasos (TOTP). Los secretos van cifrados (security.encrypt) y nunca salen del servidor
    # una vez activada. totp_pending: el secreto del QR mientras se activa.
    totp_secret: Mapped[str | None] = mapped_column(Text)
    totp_pending: Mapped[str | None] = mapped_column(Text)
    totp_enabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    totp_last_timecode: Mapped[int | None] = mapped_column(Integer)      # contra la reutilización de un código
    totp_recovery: Mapped[list | None] = mapped_column(JSON)             # hashes de los códigos de recuperación sin usar
    two_factor_fails: Mapped[int | None] = mapped_column(Integer)
    two_factor_failed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Los tokens anteriores a las sesiones (sin "sid") solo valen mientras esto esté vacío: cerrar las demás
    # sesiones o cambiar la contraseña lo rellena y los invalida.
    sessions_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)

    people: Mapped[list["Person"]] = relationship(
        back_populates="owner", cascade="all, delete-orphan", foreign_keys="Person.owner_id")


class PasswordReset(Base):
    """Enlaces de recuperación ANTIGUOS (ya no se crean): valen hasta que caduquen, 1 hora."""
    __tablename__ = "password_resets"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used: Mapped[bool] = mapped_column(default=False)


class RecoveryCode(Base):
    """"¿Olvidaste tu contraseña?": código de 6 dígitos enviado al correo (15 min, 5 intentos, un solo uso).
    Al acertarlo se cambia por `ticket_hash`, el permiso de un solo uso para poner la contraseña nueva."""
    __tablename__ = "recovery_codes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    done: Mapped[bool] = mapped_column(default=False)          # acertado o sustituido por otro más nuevo
    ticket_hash: Mapped[str | None] = mapped_column(String(64), index=True)


class AuthAttempt(Base):
    """Un intento que cuenta para un límite (ver ratelimit.py). `key_hash` es la huella del correo o de la IP."""
    __tablename__ = "auth_attempts"

    id: Mapped[int] = mapped_column(primary_key=True)
    key_hash: Mapped[str] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class IdempotencyKey(Base):
    """Una acción que ya se pidió (cabecera Idempotency-Key) y su respuesta, durante 24 horas: ver idempotency.py."""
    __tablename__ = "idempotency_keys"
    __table_args__ = (UniqueConstraint("user_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(80))
    route: Mapped[str] = mapped_column(String(200))             # "POST /api/memories"
    committed: Mapped[bool] = mapped_column(Boolean, default=False)   # ya guardó algo en la base de datos
    status: Mapped[int | None] = mapped_column(Integer)         # vacío: la primera petición aún no ha terminado
    body: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class UserSession(Base):
    """Un dispositivo o navegador con la sesión iniciada. Cada token lleva su id ("sid") y el servidor comprueba
    en cada petición que siga activa: cerrar una sesión la invalida al momento."""
    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    device: Mapped[str | None] = mapped_column(String(80))       # "Safari en iPhone"
    city: Mapped[str | None] = mapped_column(String(80))         # aproximada (solo en Vercel, por la IP)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    last_used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class EmailChange(Base):
    """Cambio de correo pendiente: código de 6 dígitos enviado al correo nuevo (15 min, 5 intentos)."""
    __tablename__ = "email_changes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    new_email: Mapped[str] = mapped_column(String(255))
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    done: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class MediaFile(Base):
    """Tamaño de cada archivo subido (lo que se guarda en media_url, avatar_url…). Se apunta al subir; los
    archivos antiguos se miden una vez en segundo plano (source = "measured", o "missing" si ya no existe)."""
    __tablename__ = "media_files"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(500), unique=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    size: Mapped[int] = mapped_column(Integer, default=0)      # bytes
    source: Mapped[str] = mapped_column(String(10), default="upload")   # upload | measured | missing
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class Person(Base):
    __tablename__ = "people"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    relation: Mapped[str] = mapped_column(String(30))
    relation_label: Mapped[str | None] = mapped_column(String(40))  # texto libre cuando relation = "otro"
    nickname: Mapped[str | None] = mapped_column(String(40))        # apodo cariñoso: "el Orejón"
    nickname_emoji: Mapped[str | None] = mapped_column(String(16))  # 😂
    photo_url: Mapped[str | None] = mapped_column(String(500))
    birth_date: Mapped[date | None] = mapped_column(Date)
    special_date: Mapped[date | None] = mapped_column(Date)       # aniversario, el día que os conocisteis…
    special_label: Mapped[str | None] = mapped_column(String(60))
    note: Mapped[str | None] = mapped_column(String(300))
    known_since: Mapped[int | None] = mapped_column(Integer)       # año en que os conocisteis ("Desde 2015")
    linked_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    # Cofre de un menor (solo hijo/a): nadie puede conectarse con él salvo con su invitación
    is_minor: Mapped[bool | None] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)

    owner: Mapped[User] = relationship(back_populates="people", foreign_keys=[owner_id])
    tags: Mapped[list["MemoryTag"]] = relationship(back_populates="person", cascade="all, delete-orphan")


class Memory(Base):
    __tablename__ = "memories"

    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # photo | video | audio | text
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    media_url: Mapped[str | None] = mapped_column(String(500))
    poster_url: Mapped[str | None] = mapped_column(String(500))  # miniatura de los videos (JPEG)
    location: Mapped[str | None] = mapped_column(String(160))
    lat: Mapped[float | None] = mapped_column(Float)   # coordenadas del lugar (para el mapa); vacías si no se encontró
    lng: Mapped[float | None] = mapped_column(Float)
    geo_tried: Mapped[bool | None] = mapped_column()   # ya se buscaron las coordenadas de este lugar (con o sin éxito)
    happened_on: Mapped[date | None] = mapped_column(Date)
    milestone: Mapped[str | None] = mapped_column(String(40))  # hito: "Primeros pasos", "Primer diente"…
    starred: Mapped[bool | None] = mapped_column(default=False)  # destacado por quien lo guardó (cofre)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)

    author: Mapped[User] = relationship()
    tags: Mapped[list["MemoryTag"]] = relationship(back_populates="memory", cascade="all, delete-orphan")
    comments: Mapped[list["Comment"]] = relationship(cascade="all, delete-orphan", order_by="Comment.created_at")
    reactions: Mapped[list["Reaction"]] = relationship(cascade="all, delete-orphan")
    # Álbum: varias fotos y videos. media_url/poster_url/kind del recuerdo son siempre la portada (el primero).
    # Los recuerdos antiguos no tienen filas aquí: se tratan como un álbum de un solo elemento (media_url).
    media: Mapped[list["MemoryMedia"]] = relationship(
        cascade="all, delete-orphan", order_by="MemoryMedia.position")


class MemoryMedia(Base):
    """Una foto o un video del álbum de un recuerdo."""
    __tablename__ = "memory_media"

    id: Mapped[int] = mapped_column(primary_key=True)
    memory_id: Mapped[int] = mapped_column(ForeignKey("memories.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # photo | video
    url: Mapped[str] = mapped_column(String(500))
    poster_url: Mapped[str | None] = mapped_column(String(500))  # miniatura de los videos (JPEG)
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class MemoryTag(Base):
    """Etiqueta: 'este recuerdo es con esta persona'."""
    __tablename__ = "memory_tags"
    __table_args__ = (UniqueConstraint("memory_id", "person_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    memory_id: Mapped[int] = mapped_column(ForeignKey("memories.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)

    memory: Mapped[Memory] = relationship(back_populates="tags")
    person: Mapped[Person] = relationship(back_populates="tags")


class ConnectionRequest(Base):
    """Solicitud de conexión: 'Allison (from) dice que Félix (to) es su padre'.
    Al aceptarla, Félix vincula a Allison con una persona de su lista y se abre su cofre."""
    __tablename__ = "connection_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    from_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    to_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    relation: Mapped[str] = mapped_column(String(30))            # quién es 'to' para 'from'
    from_person_id: Mapped[int | None] = mapped_column(ForeignKey("people.id", ondelete="SET NULL"))
    message: Mapped[str | None] = mapped_column(String(120))     # dedicatoria opcional de quien la envía
    status: Mapped[str] = mapped_column(String(10), default="pending")  # pending | accepted | rejected
    seen_by_sender: Mapped[bool] = mapped_column(default=False)  # ya vio "tu cofre se ha abierto"
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    from_user: Mapped[User] = relationship(foreign_keys=[from_user_id])
    to_user: Mapped[User] = relationship(foreign_keys=[to_user_id])


class Comment(Base):
    __tablename__ = "comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    memory_id: Mapped[int] = mapped_column(ForeignKey("memories.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # Respuesta a otro comentario (un solo nivel: siempre apunta a un comentario principal)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"), index=True)
    body: Mapped[str] = mapped_column(String(1000))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)

    author: Mapped[User] = relationship()
    # Al borrar un comentario se borran sus respuestas (también en bases de datos sin la FK, como SQLite)
    replies: Mapped[list["Comment"]] = relationship(cascade="all, delete")


class Reaction(Base):
    __tablename__ = "reactions"
    __table_args__ = (UniqueConstraint("memory_id", "user_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    memory_id: Mapped[int] = mapped_column(ForeignKey("memories.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    emoji: Mapped[str] = mapped_column(String(8))


class TimeCapsule(Base):
    """Cápsula del tiempo. Quien la crea la ve siempre; la persona destinataria (si tiene cuenta y está
    conectada) ve solo la portada y la cuenta atrás hasta `open_at`; después, todo el contenido."""
    __tablename__ = "time_capsules"

    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int | None] = mapped_column(ForeignKey("people.id", ondelete="SET NULL"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    message: Mapped[str | None] = mapped_column(Text)
    cover_url: Mapped[str | None] = mapped_column(String(500))
    open_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    timezone: Mapped[str] = mapped_column(String(64), default="Europe/Madrid")
    # ↑ la zona con la que se eligió la hora de apertura: open_at es el instante exacto; esta, cómo se escribió
    sealed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    open_notified: Mapped[bool] = mapped_column(default=False)
    # Primera vez que la destinataria la vio abierta (la animación de abrir sale solo esa vez, en cualquier móvil)
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)

    author: Mapped[User] = relationship()
    person: Mapped[Person | None] = relationship()
    items: Mapped[list["CapsuleItem"]] = relationship(cascade="all, delete-orphan", order_by="CapsuleItem.id")
    comments: Mapped[list["CapsuleComment"]] = relationship(cascade="all, delete-orphan",
                                                            order_by="CapsuleComment.created_at")
    reactions: Mapped[list["CapsuleReaction"]] = relationship(cascade="all, delete-orphan")


class CapsuleItem(Base):
    __tablename__ = "capsule_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("time_capsules.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # photo | video | audio
    media_url: Mapped[str] = mapped_column(String(500))
    poster_url: Mapped[str | None] = mapped_column(String(500))  # miniatura de los videos (JPEG)


class CapsuleComment(Base):
    __tablename__ = "capsule_comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("time_capsules.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(String(1000))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)

    author: Mapped[User] = relationship()


class CapsuleReaction(Base):
    __tablename__ = "capsule_reactions"
    __table_args__ = (UniqueConstraint("capsule_id", "user_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    capsule_id: Mapped[int] = mapped_column(ForeignKey("time_capsules.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    emoji: Mapped[str] = mapped_column(String(8))


class Notification(Base):
    """Aviso para un usuario: alguien le etiquetó en un recuerdo o comentó en uno que comparten."""
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(20))          # memory_tag | comment | reply | idea_shared
    # Cada aviso apunta a un recuerdo o (idea_shared) a una idea
    memory_id: Mapped[int | None] = mapped_column(ForeignKey("memories.id", ondelete="CASCADE"), index=True)
    idea_id: Mapped[int | None] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), index=True)
    # collection: "Félix añadió algo a vuestra colección"
    collection_item_id: Mapped[int | None] = mapped_column(ForeignKey("collection_items.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    actor: Mapped[User] = relationship(foreign_keys=[actor_id])
    memory: Mapped[Memory | None] = relationship()
    idea: Mapped["Idea | None"] = relationship()
    collection_item: Mapped["CollectionItem | None"] = relationship()


class PushSubscription(Base):
    """Un móvil o navegador donde el usuario activó los avisos (Web Push)."""
    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(String(800), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class AppSetting(Base):
    """Ajustes internos guardados en la base de datos (p. ej. las claves VAPID de los avisos)."""
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(50), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class ChatMessage(Base):
    """Mensaje del chat privado entre dos usuarios conectados (el de su cofre). Texto, foto o nota de voz."""
    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    recipient_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10), default="text")   # text | photo | audio
    body: Mapped[str | None] = mapped_column(String(2000))
    media_url: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, index=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))   # "visto"


class Song(Base):
    """Canción del cofre (hasta la fase 4). Ya no se usa: al arrancar, cada una se copia a la Colección
    (collection_items.song_id) en la categoría "Música y dedicatorias". La tabla se conserva como copia de seguridad."""
    __tablename__ = "songs"

    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    artist: Mapped[str | None] = mapped_column(String(120))
    url: Mapped[str] = mapped_column(String(500))
    note: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class CollectionItem(Base):
    """Un enlace de la Colección del cofre: una canción, un video, algo que aprender… Lo añade `author` para una
    persona de su lista; si están conectados, en el cofre de los dos se ven los de ambos (como las canciones)."""
    __tablename__ = "collection_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)
    url: Mapped[str] = mapped_column(String(500))
    title: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(20))            # musica | videos | aprendizaje | otros
    provider: Mapped[str] = mapped_column(String(20))            # youtube | spotify | vimeo | soundcloud | apple | web
    source: Mapped[str | None] = mapped_column(String(80))       # "YouTube", "El País"…
    description: Mapped[str | None] = mapped_column(String(300)) # de la vista previa
    artist: Mapped[str | None] = mapped_column(String(120))      # autor o artista (las canciones de antes lo tenían)
    thumbnail_url: Mapped[str | None] = mapped_column(String(500))
    duration: Mapped[int | None] = mapped_column(Integer)        # segundos, si se sabe
    note: Mapped[str | None] = mapped_column(String(300))        # dedicatoria o nota
    song_id: Mapped[int | None] = mapped_column(Integer, unique=True)  # la canción de la que viene (migración)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, index=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LinkPreviewLog(Base):
    """Cada vista previa que el servidor descargó de verdad (no las de la caché), para el límite por hora."""
    __tablename__ = "link_preview_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, index=True)


class RecommendationDismissal(Base):
    """Una recomendación concreta del cofre que no debe volver a salir ("Descartar" o "Ya lo hice")."""
    __tablename__ = "recommendation_dismissals"
    __table_args__ = (UniqueConstraint("user_id", "person_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(80))
    reason: Mapped[str] = mapped_column(String(10))              # dismissed | done
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class Idea(Base):
    """Idea capturada en segundos: un pensamiento, una experiencia, un aprendizaje o una enseñanza que quieres
    conservar en el cofre de una persona. Tiene audio, texto o los dos. Es privada (shared_at vacío) hasta que
    su autor la comparte; entonces la ve la otra persona si está conectada (Person.linked_user_id).
    Sin cofre (person_id vacío, "Solo para mí") es siempre privada: para compartirla hay que elegir antes un cofre.
    Puede convertirse después en un recuerdo o una cápsula (converted_kind/converted_id) sin borrarse."""
    __tablename__ = "ideas"

    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int | None] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)
    audio_url: Mapped[str | None] = mapped_column(String(500))
    audio_duration: Mapped[int | None] = mapped_column(Integer)          # segundos
    text: Mapped[str | None] = mapped_column(Text)
    references: Mapped[str | None] = mapped_column(Text)                 # enlaces o notas, uno por línea
    category: Mapped[str | None] = mapped_column(String(30))
    question: Mapped[str | None] = mapped_column(String(300))            # "Idea para hoy": la pregunta que responde
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))   # vacío = privada
    converted_kind: Mapped[str | None] = mapped_column(String(10))       # memory | capsule
    converted_id: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc, onupdate=now_utc)

    author: Mapped[User] = relationship()
    person: Mapped[Person | None] = relationship()


class ChestInvite(Base):
    """Invitación a un cofre de menor: el padre o la madre la comparte cuando quiere. Quien la usa
    (con su propia cuenta, y por tanto con la edad de MIN_ACCOUNT_AGE) queda conectado a ese cofre. Un solo uso."""
    __tablename__ = "chest_invites"

    id: Mapped[int] = mapped_column(primary_key=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    status: Mapped[str] = mapped_column(String(10), default="active")   # active | used | revoked
    used_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
