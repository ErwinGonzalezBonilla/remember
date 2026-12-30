from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from .capsules import remove_user_capsules
from .chat import remove_user_chat
from .ideas import remove_user_ideas
from ..database import get_db
from ..deps import get_current_user
from ..i18n import tr
from ..models import (ChestInvite, Comment, ConnectionRequest, EmailChange, IdempotencyKey, MediaFile, Memory, Notification, PasswordReset,
                      Person, PushSubscription, Reaction, RecoveryCode, Song, User, UserSession,
                      CollectionItem, LinkPreviewLog, RecommendationDismissal)
from ..schemas import ChangePasswordIn, UserOut, UserUpdate
from ..ratelimit import check_password
from ..security import hash_password
from ..sessions import revoke_sessions, start_session
from ..storage import media_from

router = APIRouter(prefix="/api/me", tags=["usuario"])


@router.get("", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.patch("", response_model=UserOut)
def update_me(data: UserUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.full_name = data.full_name.strip()
    if data.username is not None and data.username != user.username:
        if db.scalar(select(User.id).where(User.username == data.username, User.id != user.id)):
            raise HTTPException(409, tr("errores.usuario-en-uso", username=data.username))
        user.username = data.username
    user.bio = (data.bio or "").strip() or None
    user.birth_date = data.birth_date
    # La familia solo se toca si viene en la petición (la bienvenida no la envía)
    sent = data.model_fields_set
    if "relationship_status" in sent:
        user.relationship_status = data.relationship_status
    own = set(db.scalars(select(Person.id).where(Person.owner_id == user.id)))
    if "partner_name" in sent or "relationship_status" in sent or "partner_person_id" in sent:
        has_partner = user.relationship_status and user.relationship_status != "soltero"
        name = (data.partner_name or "").strip() or None
        user.partner_name = name if has_partner else None
        # Solo se puede enlazar a un cofre de tu propia lista
        user.partner_person_id = data.partner_person_id if has_partner and name and data.partner_person_id in own else None
    if "family" in sent:
        fam = data.family.model_dump() if data.family else {}
        for members in fam.values():
            for m in members:
                if m["person_id"] not in own:
                    m["person_id"] = None
        fam = {k: v for k, v in fam.items() if v}
        user.family = fam or None
    db.commit()
    return user


@router.post("/onboarding", response_model=UserOut)
def finish_onboarding(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Último paso del registro: desde aquí la app ya no vuelve a la bienvenida y entra al cofre recién creado,
    con su guía pendiente (se apaga en /me/tour/done)."""
    if not user.onboarding_done:
        user.onboarding_done = True
        user.onboarding_tour_pending = True
        db.commit()
    return user


@router.post("/tour/done", response_model=UserOut)
def finish_tour(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """La guía del cofre ya se ha visto ("Ir al inicio") o se ha saltado: no vuelve a salir sola."""
    if user.onboarding_tour_pending:
        user.onboarding_tour_pending = False
        db.commit()
    return user


@router.post("/avatar", response_model=UserOut)
async def upload_avatar(file: UploadFile | None = File(None), media_key: str | None = Form(None),
                        user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.avatar_url = await media_from(file, media_key, user.id, "photo", f"u{user.id}")
    db.commit()
    return user


@router.delete("/avatar", response_model=UserOut)
def remove_avatar(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.avatar_url = None
    db.commit()
    return user


@router.post("/password")
def change_password(data: ChangePasswordIn, request: Request, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    """Cambia la contraseña y cierra todas las demás sesiones (este dispositivo sigue dentro)."""
    check_password(user, data.current_password, db, tr("errores.la-contrasena-actual-no-es-correcta"))
    if data.current_password == data.new_password:
        raise HTTPException(400, tr("errores.la-nueva-contrasena-tiene-que-ser-distinta-de-la"))
    user.password_hash = hash_password(data.new_password)
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))   # un código pedido antes ya no vale
    current = request.state.session_id
    revoke_sessions(db, user, keep=current)
    db.commit()
    out = {"message": tr("errores.contrasena-actualizada-hemos-cerrado-la-sesion")}
    if current is None:   # token antiguo (sin sesión): también ha caducado, así que este dispositivo recibe uno nuevo
        out["access_token"] = start_session(db, user, request)
    return out


@router.delete("", status_code=204)
def delete_account(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Elimina la cuenta y todo lo suyo: recuerdos, ideas, personas, comentarios y reacciones.
    Si estaba vinculada al cofre de otra persona, ese cofre vuelve a quedar 'sin conectar'."""
    remove_user_capsules(user, db)
    remove_user_chat(user, db)
    remove_user_ideas(user, db)
    db.execute(delete(Song).where(Song.author_id == user.id))
    db.execute(delete(RecommendationDismissal).where(RecommendationDismissal.user_id == user.id))
    db.execute(delete(LinkPreviewLog).where(LinkPreviewLog.user_id == user.id))
    db.execute(delete(PushSubscription).where(PushSubscription.user_id == user.id))
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    db.execute(delete(IdempotencyKey).where(IdempotencyKey.user_id == user.id))
    db.execute(delete(EmailChange).where(EmailChange.user_id == user.id))
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    db.execute(delete(MediaFile).where(MediaFile.user_id == user.id))
    mine = select(Memory.id).where(Memory.author_id == user.id)
    db.execute(delete(Notification).where((Notification.user_id == user.id) | (Notification.actor_id == user.id)
                                          | Notification.memory_id.in_(mine)))
    db.execute(delete(CollectionItem).where(CollectionItem.author_id == user.id))
    db.execute(delete(Reaction).where(Reaction.user_id == user.id))
    db.execute(delete(Comment).where(Comment.author_id == user.id))
    for memory in db.scalars(select(Memory).where(Memory.author_id == user.id)):
        db.delete(memory)
    db.execute(update(Person).where(Person.linked_user_id == user.id).values(linked_user_id=None))
    db.execute(delete(ChestInvite).where(ChestInvite.owner_id == user.id))
    db.execute(update(ChestInvite).where(ChestInvite.used_by == user.id).values(used_by=None))
    db.execute(delete(ConnectionRequest).where(
        (ConnectionRequest.from_user_id == user.id) | (ConnectionRequest.to_user_id == user.id)))
    db.flush()
    db.delete(user)  # sus personas se borran en cascada
    db.commit()
