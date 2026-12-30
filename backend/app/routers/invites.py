"""Invitación al cofre de un menor. El padre o la madre la prepara desde el cofre y la comparte cuando
quiera (enlace o código). Quien la usa necesita su propia cuenta (y por tanto la edad mínima):
al aceptarla queda conectado a ESE cofre, que deja de ser de menor. Un solo uso; se puede anular.

Reutiliza la conexión de siempre: se guarda como una solicitud aceptada, así el padre o la madre ve
"¡Tu cofre se ha abierto!" y el "Desde" del cofre sale del año de la conexión."""
import secrets
from datetime import datetime, timezone
from html import escape

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..ages import is_account_age
from ..config import settings
from ..database import get_db
from ..deps import get_current_user, get_own_person
from ..i18n import lang_of, msg, tr
from ..later import Later, get_later
from ..mailer import first_name, send_email
from ..models import ChestInvite, ConnectionRequest, Person, User
from ..push import send_push
from ..ratelimit import INVITE_IP, attempt, client_ip, forget
from ..schemas import InviteAcceptedOut, InviteOut, InvitePreview

router = APIRouter(prefix="/api", tags=["invitaciones"])

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # sin 0/O ni 1/I: se dicta y se copia sin errores
CODE_LEN = 8


def normalize(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch in ALPHABET)


def _new_code(db: Session) -> str:
    while True:
        code = "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))
        if not db.scalar(select(ChestInvite.id).where(ChestInvite.code == code)):
            return code


def _out(inv: ChestInvite) -> InviteOut:
    return InviteOut(code=f"{inv.code[:4]}-{inv.code[4:]}", url=f"{settings.public_url}/invitacion/{inv.code}",
                     created_at=inv.created_at)


def _active(person_id: int, db: Session) -> ChestInvite | None:
    return db.scalar(select(ChestInvite).where(ChestInvite.person_id == person_id, ChestInvite.status == "active"))


def _revoke_all(person_id: int, db: Session):
    for inv in db.scalars(select(ChestInvite).where(ChestInvite.person_id == person_id, ChestInvite.status == "active")):
        inv.status = "revoked"


@router.get("/people/{person_id}/invite", response_model=InviteOut | None)
def get_invite(person_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    person = get_own_person(person_id, user, db)
    inv = _active(person.id, db)
    return _out(inv) if inv else None


@router.post("/people/{person_id}/invite", response_model=InviteOut, status_code=201)
def create_invite(person_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Prepara la invitación. Si ya había una, la anula y crea otra (volver a generar)."""
    person = get_own_person(person_id, user, db)
    if not person.is_minor:
        raise HTTPException(400, tr("errores.la-invitacion-es-para-el-cofre-de-un-menor-para"))
    if person.linked_user_id:
        raise HTTPException(409, tr("errores.este-cofre-ya-esta-conectado"))
    _revoke_all(person.id, db)
    inv = ChestInvite(person_id=person.id, owner_id=user.id, code=_new_code(db))
    db.add(inv)
    db.commit()
    return _out(inv)


@router.delete("/people/{person_id}/invite", status_code=204)
def revoke_invite(person_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    person = get_own_person(person_id, user, db)
    _revoke_all(person.id, db)
    db.commit()


def _usable(code: str, db: Session) -> tuple[ChestInvite, Person, User]:
    inv = db.scalar(select(ChestInvite).where(ChestInvite.code == normalize(code)))
    person = db.get(Person, inv.person_id) if inv else None
    owner = db.get(User, inv.owner_id) if inv else None
    if not inv or inv.status != "active" or not person or not owner or person.linked_user_id:
        raise HTTPException(404, tr("errores.esta-invitacion-ya-no-es-valida-pide-a-quien-te"))
    return inv, person, owner


def _guarded(code: str, request: Request, db: Session) -> tuple[ChestInvite, Person, User]:
    """Como _usable, pero probar códigos al azar tiene un límite por IP."""
    tried = attempt(db, "invite", client_ip(request), INVITE_IP)
    found = _usable(code, db)
    forget(db, tried)
    return found


@router.get("/invites/{code}", response_model=InvitePreview)
def preview(code: str, request: Request, db: Session = Depends(get_db)):
    """Sin sesión: quien abre el enlace ve quién le invita antes de crear su cuenta."""
    _, person, owner = _guarded(code, request, db)
    return InvitePreview(from_name=first_name(owner.full_name), from_avatar=owner.avatar_url,
                         person_name=person.name, photo_url=person.photo_url)


@router.post("/invites/{code}/accept", response_model=InviteAcceptedOut)
def accept(code: str, request: Request, later: Later = Depends(get_later), user: User = Depends(get_current_user),
           db: Session = Depends(get_db)):
    inv, person, owner = _guarded(code, request, db)
    if owner.id == user.id:
        raise HTTPException(400, tr("errores.esta-invitacion-es-tuya-compartela-con-tu-hijo-o"))
    if user.birth_date and not is_account_age(user.birth_date):
        raise HTTPException(403, tr("errores.para-abrir-tu-cofre-tienes-que-cumplir-los"))
    if db.scalar(select(Person.id).where(Person.owner_id == owner.id, Person.linked_user_id == user.id)):
        raise HTTPException(409, tr("errores.ya-conectado", name=owner.full_name))

    now = datetime.now(timezone.utc)
    person.linked_user_id = user.id
    person.is_minor = False
    mine = db.scalar(select(Person).where(Person.owner_id == user.id, Person.linked_user_id == owner.id))
    if not mine:
        mine = Person(owner_id=user.id, name=owner.full_name, relation="padre/madre", photo_url=owner.avatar_url,
                      linked_user_id=owner.id)
        db.add(mine)
    req = ConnectionRequest(from_user_id=owner.id, to_user_id=user.id, relation=person.relation,
                            from_person_id=person.id, status="accepted", created_at=inv.created_at, responded_at=now)
    db.add(req)
    inv.status, inv.used_by, inv.used_at = "used", user.id, now
    db.commit()

    lang = lang_of(owner)
    later.add(send_email,
        owner.email, tr("correo.invitacion-asunto", lang, name=user.full_name.split(" ")[0]), tr("correo.invitacion-titulo", lang),
        [tr("correo.invitacion-texto", lang, name=first_name(owner.full_name), from_name=first_name(user.full_name),
            person=escape(person.name)),
         tr("correo.invitacion-desde-ahora", lang)],
        button=(tr("correo.abrir-rehomi", lang), f"{settings.public_url}/cofre-abierto/{req.id}"), lang=lang,
    )
    send_push(db, [owner.id], msg("push.invitacion", name=user.full_name.split(" ")[0]), msg("push.el-cofre-de", name=person.name),
              f"/cofre-abierto/{req.id}", tag=f"opened-{req.id}", later=later)
    return InviteAcceptedOut(person_id=mine.id)
