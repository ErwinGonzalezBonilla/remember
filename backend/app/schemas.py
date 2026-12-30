import re
from datetime import date, datetime, timezone
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, PlainSerializer, field_validator, model_validator

from .i18n import tr
from .r2 import sign_media
from .security import password_problems

Relation = Literal["pareja", "hijo/a", "padre/madre", "hermano/a", "abuelo/a", "familia",
                   "amistad", "compañero/a", "otro"]


def _check_password(v: str) -> str:
    problems = password_problems(v)
    if problems:
        raise ValueError(tr("errores.contrasena-debe-tener", rules=", ".join(problems)))
    return v


Password = Annotated[str, AfterValidator(_check_password)]

# URL de un archivo (foto, video, audio, avatar…). En la base de datos los archivos de R2 son "r2:<clave>";
# al responder en JSON se convierten en una URL firmada de corta duración. Las URLs antiguas salen tal cual.
MediaURL = Annotated[str | None, PlainSerializer(sign_media, return_type=str | None, when_used="json")]

MILESTONE_MAX = 40
Language = Literal["es", "en"]     # los de app/i18n


def clean_milestone(v: str | None) -> str | None:
    """Hito de un recuerdo: sin espacios a los lados, vacío = None y como mucho 40 caracteres."""
    v = (v or "").strip()
    if len(v) > MILESTONE_MAX:
        raise ValueError(tr("errores.hito-largo", max=MILESTONE_MAX))
    return v or None


# ---------- Auth ----------
class RegisterIn(BaseModel):
    # Se pide después de crear la cuenta ("Completa tus datos personales"): si no viene, sale del correo
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    email: EmailStr
    password: Password
    accept_terms: bool
    birth_date: date                   # se comprueba la edad mínima (MIN_ACCOUNT_AGE) y se guarda
    language: Language | None = None      # en el que se está registrando: también el de sus correos

    @field_validator("birth_date")
    @classmethod
    def _old_enough(cls, v: date) -> date:
        from .ages import is_account_age
        if v > date.today() or v.year < 1900:
            raise ValueError(tr("errores.revisa-tu-fecha-de-nacimiento"))
        if not is_account_age(v):
            raise ValueError(tr("errores.para-crear-una-cuenta-en-rehomi-tienes-que"))
        return v

    @field_validator("accept_terms")
    @classmethod
    def terms(cls, v: bool) -> bool:
        if not v:
            raise ValueError(tr("errores.debes-aceptar-los-terminos-y-condiciones"))
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class TwoFactorLoginIn(BaseModel):
    """Segundo paso del login: el código de la app de autenticación (6 cifras) o un código de recuperación."""
    challenge: str
    code: str = Field(min_length=6, max_length=20)


class TwoFactorRequired(BaseModel):
    two_factor_required: bool = True
    challenge: str


class ForgotIn(BaseModel):
    email: EmailStr


class RecoveryCodeIn(BaseModel):
    email: EmailStr
    code: Annotated[str, AfterValidator(lambda v: re.sub(r"\s", "", v)), Field(max_length=20)]


class ResetIn(BaseModel):
    token: str
    password: Password


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: Password


RelationshipStatus = Literal["soltero", "relacion", "comprometido", "casado"]
class FamilyMember(BaseModel):
    """Un familiar: su nombre y, si quieres, el cofre de tu lista que le corresponde."""
    name: Annotated[str, AfterValidator(lambda v: v.strip()), Field(min_length=1, max_length=60)]
    person_id: int | None = None

    @model_validator(mode="before")
    @classmethod
    def _from_text(cls, v):
        return {"name": v} if isinstance(v, str) else v   # versión anterior: solo nombres


class Family(BaseModel):
    parents: list[FamilyMember] = Field(default_factory=list, max_length=4)
    siblings: list[FamilyMember] = Field(default_factory=list, max_length=15)
    children: list[FamilyMember] = Field(default_factory=list, max_length=15)


class AboutMember(BaseModel):
    """Un familiar visto por otra persona: enlaza a SU propio cofre de esa persona, si lo tiene."""
    name: str
    person_id: int | None = None     # id en la lista de quien mira (nunca el del dueño del perfil)
    is_you: bool = False             # el familiar eres tú


class AboutFamily(BaseModel):
    parents: list[AboutMember] = []
    siblings: list[AboutMember] = []
    children: list[AboutMember] = []


class AboutOut(BaseModel):
    """Lo que ve de ti una persona conectada contigo."""
    full_name: str
    username: str | None = None
    avatar_url: MediaURL = None
    birth_date: date | None = None
    bio: str | None = None
    relationship_status: str | None = None
    partner: AboutMember | None = None
    family: AboutFamily | None = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    full_name: str
    email: EmailStr
    username: str | None = None
    avatar_url: MediaURL = None
    bio: str | None = None
    birth_date: date | None = None
    relationship_status: str | None = None
    partner_name: str | None = None
    partner_person_id: int | None = None
    family: Family | None = None
    onboarding_done: bool = True       # False solo mientras el registro nuevo está a medias
    onboarding_tour_pending: bool = False   # la guía del primer cofre está sin ver
    last_name: str | None = None
    daily_questions: bool = True       # "Idea para hoy"
    date_format: str = "DD/MM/AAAA"
    language: str | None = None        # null: aún no se sabe (la app guarda entonces el del móvil)
    two_factor_enabled: bool = False

    @field_validator("onboarding_done", "daily_questions", mode="before")
    @classmethod
    def _default_true(cls, v):
        return True if v is None else v   # cuentas anteriores (onboarding) o sin preferencia guardada

    @field_validator("onboarding_tour_pending", mode="before")
    @classmethod
    def _default_false(cls, v):
        return bool(v)

    @field_validator("date_format", mode="before")
    @classmethod
    def _default_format(cls, v):
        return v or "DD/MM/AAAA"

    @model_validator(mode="before")
    @classmethod
    def _two_factor(cls, v):
        if hasattr(v, "totp_enabled_at"):
            # Desde el modelo: solo se dice si está activa (el secreto nunca sale del servidor)
            data = {k: getattr(v, k, None) for k in cls.model_fields if k != "two_factor_enabled"}
            data["two_factor_enabled"] = getattr(v, "totp_enabled_at", None) is not None
            return data
        return v


def check_birthday(v: date | None) -> date | None:
    """Cumpleaños de la cuenta: opcional, pero nunca por debajo de la edad mínima (MIN_ACCOUNT_AGE)."""
    if v is None:
        return None
    from .ages import is_account_age
    if v > date.today() or v.year < 1900:
        raise ValueError(tr("errores.revisa-la-fecha-de-cumpleanos"))
    if not is_account_age(v):
        raise ValueError(tr("errores.con-esa-fecha-no-cumplirias-los-requisitos-de"))
    return v


Birthday = Annotated[date | None, AfterValidator(check_birthday)]
DateFormat = Literal["DD/MM/AAAA", "MM/DD/AAAA", "AAAA-MM-DD"]


def _check_username(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip().lstrip("@").lower()
    if not re.fullmatch(r"[a-z0-9_.]{3,30}", v):
        raise ValueError(tr("errores.el-usuario-debe-tener-de-3-a-30-caracteres"))
    return v


class UserUpdate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    username: Annotated[str | None, AfterValidator(_check_username)] = None
    bio: str | None = Field(default=None, max_length=160)
    birth_date: Birthday = None
    relationship_status: RelationshipStatus | None = None
    partner_name: str | None = Field(default=None, max_length=80)
    partner_person_id: int | None = None
    family: Family | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ---------- Ajustes: datos personales, preferencias y seguridad ----------
class PersonalIn(BaseModel):
    """Ajustes → Datos personales."""
    full_name: str = Field(min_length=2, max_length=120)
    last_name: str | None = Field(default=None, max_length=120)
    username: Annotated[str, AfterValidator(_check_username)]
    birth_date: Birthday = None


class PreferencesIn(BaseModel):
    daily_questions: bool | None = None
    date_format: DateFormat | None = None
    language: Language | None = None


class EmailChangeIn(BaseModel):
    new_email: EmailStr
    password: str


class EmailConfirmIn(BaseModel):
    code: str = Field(min_length=6, max_length=6)


class PasswordConfirmIn(BaseModel):
    password: str


class TwoFactorCodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=6)


class SessionOut(BaseModel):
    id: int
    device: str | None
    city: str | None
    created_at: datetime
    last_used_at: datetime
    current: bool


# ---------- Personas ----------
class PersonIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    relation: Relation
    relation_label: str | None = Field(default=None, max_length=40)   # "primo", "mejor amigo"… si es "otro"
    nickname: str | None = Field(default=None, max_length=40)         # apodo cariñoso
    nickname_emoji: str | None = Field(default=None, max_length=16)
    birth_date: date | None = None
    special_date: date | None = None
    special_label: str | None = Field(default=None, max_length=60)
    note: str | None = Field(default=None, max_length=300)
    known_since: int | None = Field(default=None, ge=1900, le=2100)   # año en que os conocisteis (opcional)
    is_minor: bool | None = None      # cofre de un menor (solo hijo/a). Al crear se calcula solo; al editar se puede cambiar


class SeenAs(BaseModel):
    """Cómo te tiene guardado la otra persona (solo si estáis conectados)."""
    name: str
    relation: str
    relation_label: str | None
    nickname: str | None
    nickname_emoji: str | None


class PersonOut(BaseModel):
    id: int
    name: str
    relation: str
    relation_label: str | None = None
    nickname: str | None = None
    nickname_emoji: str | None = None
    seen_as: SeenAs | None = None       # solo en el detalle de una persona conectada
    about: AboutOut | None = None       # su perfil (bio y familia), solo si estáis conectados
    photo_url: MediaURL
    birth_date: date | None
    special_date: date | None
    special_label: str | None
    note: str | None
    is_linked: bool          # ya tiene cuenta y está conectada (parte 2)
    known_since: int | None = None     # año en que os conocisteis, si lo anotaste
    since_year: int | None = None      # "Desde": known_since, o el año de la conexión, o el año en que la añadiste
    memory_count: int
    last_memory_at: datetime | None
    created_at: datetime
    is_minor: bool = False             # cofre de un menor: solo se conecta con su invitación
    minor_access_age: int | None = None   # edad a la que podrá abrirlo (solo si is_minor)
    minor_opens_at: date | None = None    # día en que la cumple (si sabemos su fecha de nacimiento)


class InviteOut(BaseModel):
    code: str
    url: str
    created_at: datetime


class InvitePreview(BaseModel):
    """Lo que ve quien abre el enlace: quién le invita y a qué cofre."""
    from_name: str
    from_avatar: MediaURL = None
    person_name: str
    photo_url: MediaURL = None
    valid: bool = True


class InviteAcceptedOut(BaseModel):
    person_id: int                     # el cofre de quien le invitó, en la lista de quien acepta


class PersonTag(BaseModel):
    id: int
    name: str
    relation: str
    relation_label: str | None = None
    photo_url: MediaURL
    birth_date: date | None = None     # solo para el autor o para la propia persona etiquetada


# ---------- Recuerdos ----------
class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=1000)
    parent_id: int | None = None       # responder a un comentario del mismo recuerdo


class CommentOut(BaseModel):
    id: int
    body: str
    author_id: int
    author_name: str
    author_avatar: MediaURL = None
    created_at: datetime
    parent_id: int | None = None


# Las seis de la app y, para que sigan siendo válidas las ya guardadas, las antiguas 😀 y 😢
REACTIONS = ("❤️", "😍", "😂", "🥰", "😮", "👏")


class ReactionIn(BaseModel):
    emoji: Literal["❤️", "😍", "😂", "🥰", "😮", "👏", "😀", "😢"]


MEDIA_MAX = 20   # fotos y videos por recuerdo


class MediaKeyIn(BaseModel):
    """Un archivo ya subido con /api/uploads para el álbum de un recuerdo."""
    key: str = Field(min_length=1, max_length=500)
    kind: Literal["photo", "video"]
    poster_key: str | None = Field(default=None, max_length=500)


class MediaAddIn(BaseModel):
    items: list[MediaKeyIn] = Field(min_length=1, max_length=MEDIA_MAX)


class MediaOrderIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=MEDIA_MAX)


class MediaItemOut(BaseModel):
    id: int | None                     # None: recuerdo antiguo sin álbum (su único elemento es media_url)
    kind: str
    url: MediaURL
    poster_url: MediaURL = None
    position: int


class MemoryOut(BaseModel):
    id: int
    kind: str
    title: str
    description: str | None
    media_url: MediaURL
    poster_url: MediaURL = None        # miniatura de los videos
    location: str | None
    happened_on: date | None
    milestone: str | None = None
    created_at: datetime
    author_id: int
    author_name: str
    people: list[PersonTag]
    reactions: dict[str, int]
    my_reaction: str | None
    comment_count: int
    can_edit: bool
    starred: bool = False              # destacado en el cofre (lo marca quien lo guardó)
    media_count: int = 0               # fotos y videos del álbum (1 en los recuerdos antiguos de foto o video)


class MemoryDetailOut(MemoryOut):
    comments: list[CommentOut]
    media: list[MediaItemOut] = []


class ChestMediaOut(BaseModel):
    """Una foto o un video de la galería de un cofre."""
    memory_id: int
    title: str
    happened_on: date
    kind: str
    url: MediaURL
    poster_url: MediaURL = None
    position: int
    starred: bool = False              # el recuerdo está destacado en el cofre
    milestone: str | None = None       # o es un hito


class StarIn(BaseModel):
    starred: bool


class MemoryUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str | None = None
    location: str | None = None
    happened_on: date | None = None
    person_ids: list[int] = []
    milestone: str | None = None

    @field_validator("milestone")
    @classmethod
    def _clean_milestone(cls, v: str | None) -> str | None:
        return clean_milestone(v)


# ---------- Conectar ----------
class PublicUser(BaseModel):
    id: int
    full_name: str
    username: str | None
    avatar_url: MediaURL


class RequestIn(BaseModel):
    to_user_id: int
    relation: Relation                 # quién es esa persona para mí
    person_id: int | None = None       # si ya la tenía guardada en mi lista
    message: str | None = Field(default=None, max_length=120)  # dedicatoria opcional

    @field_validator("message")
    @classmethod
    def _clean_message(cls, v: str | None) -> str | None:
        return (v or "").strip() or None


class AcceptIn(BaseModel):
    relation: Relation                 # quién es para mí quien me lo pide
    person_id: int | None = None       # persona de mi lista a vincular; None = crear una nueva


class RequestOut(BaseModel):
    id: int
    status: str
    relation: str
    created_at: datetime
    from_user: PublicUser
    to_user: PublicUser
    message: str | None = None


class RequestsOut(BaseModel):
    incoming: list[RequestOut]
    outgoing: list[RequestOut]
    opened: list[RequestOut]           # aceptadas que aún no has visto: "tu cofre se ha abierto"


class OpenedOut(BaseModel):
    request: RequestOut
    shared_count: int
    person_id: int | None              # tu persona vinculada con quien te abrió el cofre
    seen_as: SeenAs | None = None      # cómo te tiene guardado quien te abrió el cofre


# ---------- Cápsula del tiempo ----------
class CapsuleIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    message: str | None = Field(default=None, max_length=5000)
    person_id: int
    open_at: datetime                      # con zona horaria (ISO 8601)
    timezone: str = Field(min_length=1, max_length=64)   # la zona en la que se eligió la hora ("Europe/Madrid")

    @field_validator("open_at")
    @classmethod
    def aware(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise ValueError(tr("errores.la-fecha-de-apertura-debe-incluir-la-zona"))
        try:
            return v.astimezone(timezone.utc)   # SQLite no guarda el desfase: siempre el instante en UTC
        except OverflowError:
            raise ValueError(tr("errores.la-fecha-de-apertura-no-es-valida"))


class CapsuleItemOut(BaseModel):
    id: int
    kind: str
    media_url: MediaURL
    poster_url: MediaURL = None


class CapsuleOut(BaseModel):
    id: int
    title: str
    status: Literal["draft", "sealed", "open"]
    locked: bool                           # True: el contenido aún no se puede ver (solo destinataria antes de la fecha)
    open_at: datetime
    timezone: str
    sealed_at: datetime | None
    created_at: datetime
    is_author: bool
    author_id: int                         # para agrupar las recibidas por quien las creó
    author_name: str
    author_avatar: MediaURL
    person: PersonTag | None               # destinataria (solo la ve quien la creó)
    message: str | None
    cover_url: MediaURL
    items: list[CapsuleItemOut]
    item_counts: dict[str, int]            # p. ej. {"photo": 3, "audio": 1}: se muestra aunque esté cerrada
    reactions: dict[str, int]
    my_reaction: str | None
    comment_count: int
    seen_by_recipient: bool = False      # la destinataria ya la vio abierta ("lista para abrir" = abierta y sin ver)


class CapsuleDetailOut(CapsuleOut):
    comments: list[CommentOut]


class CapsulesOut(BaseModel):
    received: list[CapsuleOut]
    sent: list[CapsuleOut]


# ---------- Avisos ----------
class NotificationOut(BaseModel):
    id: int
    kind: str
    created_at: datetime
    read: bool
    actor_name: str
    actor_avatar: MediaURL
    memory_id: int | None = None
    memory_title: str | None = None
    memory_kind: str | None = None
    idea_id: int | None = None         # idea_shared: "Félix compartió una idea contigo"
    item_title: str | None = None      # collection: "Félix añadió «…» a vuestra colección"
    person_id: int | None = None       # collection: el cofre (tuyo) donde se ve


class NotificationsOut(BaseModel):
    unread: int
    items: list[NotificationOut]


# ---------- Chat privado ----------
class ChatIn(BaseModel):
    kind: Literal["text", "photo", "audio"] = "text"
    body: str | None = Field(default=None, max_length=2000)
    media_key: str | None = None       # foto o nota de voz ya subida con /api/uploads


class ChatMessageOut(BaseModel):
    id: int
    kind: str
    body: str | None
    media_url: MediaURL = None
    mine: bool
    created_at: datetime
    read_at: datetime | None


class ChatOut(BaseModel):
    can_chat: bool                     # False si la persona aún no tiene cuenta o no estáis conectados
    name: str
    avatar_url: MediaURL = None
    messages: list[ChatMessageOut]
    # Con ?after=<id>: solo los mensajes nuevos, y hasta qué id de los tuyos ha visto la otra persona ("Visto")
    partial: bool = False
    seen_upto: int | None = None


# ---------- Canciones del cofre ----------
Category = Literal["musica", "videos", "aprendizaje", "otros"]


def _check_link(v: str) -> str:
    from urllib.parse import urlparse
    v = v.strip()
    try:
        u = urlparse(v)
    except ValueError:
        u = None
    if not u or u.scheme not in ("http", "https") or not u.hostname or " " in v:
        raise ValueError(tr("errores.pega-un-enlace-que-empiece-por-http-o-https"))
    return v


Link = Annotated[str, Field(min_length=8, max_length=500), AfterValidator(_check_link)]


class LinkPreviewIn(BaseModel):
    url: Link


class LinkPreviewOut(BaseModel):
    url: str
    title: str
    description: str | None
    thumbnail_url: str | None
    artist: str | None
    duration: int | None
    provider: str
    source: str | None
    category: Category
    embed_url: str | None
    found: bool                        # False: no se pudo leer la página (el título es la URL)


class CollectionIn(BaseModel):
    url: Link
    category: Category
    title: str | None = Field(default=None, max_length=160)   # vacío: el de la vista previa
    note: str | None = Field(default=None, max_length=300)


class CollectionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    category: Category | None = None
    note: str | None = Field(default=None, max_length=300)


class CollectionOut(BaseModel):
    id: int
    url: str
    title: str
    category: Category
    provider: str
    source: str | None
    description: str | None
    artist: str | None
    thumbnail_url: str | None
    duration: int | None
    note: str | None
    embed_url: str | None              # reproductor oficial (iframe) si el servicio lo tiene
    mine: bool
    author_name: str
    created_at: datetime


# ---------- Recomendaciones del cofre ----------
class RecommendationOut(BaseModel):
    key: str
    icon: str
    tone: str
    title: str
    text: str
    cta: str
    to: str | None = None              # adónde lleva la acción (ya rellenado)
    question: str | None = None        # o: abrir la captura de idea con esta pregunta


class DismissIn(BaseModel):
    done: bool = False                 # True: "Ya lo hice"; False: "Descartar"


# ---------- Mapa del cofre ----------
class MapPointOut(BaseModel):
    memory_id: int
    title: str
    kind: str
    location: str
    lat: float
    lng: float
    happened_on: date
    thumb_url: MediaURL = None         # foto o miniatura del video, si la hay


# ---------- Ideas ----------
IDEA_TEXT_MAX = 10000
IDEA_REFS_MAX = 4000
IDEA_QUESTION_MAX = 300


def _clean_text(v: str | None) -> str | None:
    return (v or "").strip() or None


class _IdeaFields(BaseModel):
    text: str | None = Field(default=None, max_length=IDEA_TEXT_MAX)
    references: str | None = Field(default=None, max_length=IDEA_REFS_MAX)   # enlaces o notas, uno por línea
    category: str | None = Field(default=None, max_length=30)               # sugeridas: Pensamiento, Experiencia…
    question: str | None = Field(default=None, max_length=IDEA_QUESTION_MAX)  # la "Idea para hoy" que responde
    audio_key: str | None = Field(default=None, max_length=600)             # nota de voz ya subida con /api/uploads
    audio_duration: int | None = Field(default=None, ge=0, le=6 * 3600)

    @field_validator("text", "references", "category", "question")
    @classmethod
    def _strip(cls, v: str | None) -> str | None:
        return _clean_text(v)


class IdeaIn(_IdeaFields):
    person_id: int | None = None       # sin cofre = "Solo para mí"


class IdeaUpdate(_IdeaFields):
    """Solo cambia lo que se envía. remove_audio=true quita la nota de voz; person_id=null la deja sin cofre."""
    remove_audio: bool = False
    person_id: int | None = None


class IdeaConvertedIn(BaseModel):
    kind: Literal["memory", "capsule"]
    id: int


class IdeaPerson(BaseModel):
    id: int
    name: str
    photo_url: MediaURL = None
    is_linked: bool


class IdeaOut(BaseModel):
    id: int
    mine: bool
    author_id: int
    author_name: str
    author_avatar: MediaURL = None
    person: IdeaPerson | None = None   # el cofre (solo para su autor: es su ficha de esa persona); null = sin cofre
    text: str | None
    references: str | None
    category: str | None
    question: str | None = None        # la pregunta del día que responde (si la hay)
    audio_url: MediaURL = None
    audio_duration: int | None
    shared: bool
    shared_at: datetime | None
    converted_kind: str | None = None  # solo para su autor
    converted_id: int | None = None
    created_at: datetime
    updated_at: datetime | None
