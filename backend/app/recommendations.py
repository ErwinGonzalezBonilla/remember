"""Recomendaciones del cofre: ideas para seguir guardando la historia de una persona.

Salen de REGLAS sencillas con los datos reales del cofre (sin IA ni servicios externos). Cada regla es una función
que recibe el contexto (`Ctx`) y devuelve recomendaciones; para añadir una, escríbela y ponla en RULES; para quitar
una, sácala de la lista.

Cada recomendación tiene una `key` estable: "Descartar" o "Ya lo hice" guardan esa key y esa recomendación
concreta no vuelve a salir (p. ej. "birthday-2027" no tapa el cumpleaños de 2028). `urgency`: cuanto más baja,
antes sale (las fechas próximas, primero). Como mucho salen LIMIT a la vez.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from urllib.parse import urlencode

from sqlalchemy import select
from sqlalchemy.orm import Session

from .ages import add_years
from .i18n import LANGUAGES, tr
from .models import Idea, Memory, Person, RecommendationDismissal, User

LIMIT = 6
SOON_DAYS = 30          # fechas que se avisan con antelación
QUIET_DAYS = 60         # "Hace 2 meses que no guardas nada"
CHILD = "hijo/a"


@dataclass
class Rec:
    key: str
    icon: str
    tone: str            # capsule | memory | new | milestone | idea (color del icono)
    title: str
    text: str
    cta: str
    urgency: float
    to: str | None = None
    question: str | None = None


@dataclass
class Ctx:
    person: Person
    name: str                                  # nombre de pila
    today: date
    memories: list[Memory]                     # lo que se ve en el cofre (tuyo y, si estáis conectados, suyo)
    asked: set[str] = field(default_factory=set)   # preguntas ya respondidas como idea en este cofre

    def new_memory(self, **params) -> str:
        return f"/recuerdos/nuevo?{urlencode({'persona': self.person.id, **params})}"


def memory_day(m: Memory) -> date:
    return m.happened_on or m.created_at.date()


def _created(m: Memory) -> date:
    c = m.created_at
    return c.date() if isinstance(c, datetime) else c


def next_occurrence(d: date, today: date) -> tuple[date, int]:
    """La próxima vez (hoy incluido) que se cumple esa fecha, y cuántos años hace de la original."""
    years = today.year - d.year
    when = add_years(d, years)
    if when < today:
        years += 1
        when = add_years(d, years)
    return when, years


def in_days(n: int) -> str:
    return tr("recomendaciones.es-hoy" if n == 0 else "recomendaciones.es-manana" if n == 1 else "recomendaciones.es-en", n=n)


# ---------- Reglas ----------
def upcoming_dates(c: Ctx) -> list[Rec]:
    """Cumpleaños, aniversario o fecha especial en los próximos 30 días: prepara una cápsula."""
    out = []
    p = c.person
    dates = []
    if p.birth_date:
        dates.append(("birthday", p.birth_date, tr("recomendaciones.su-cumpleanos"), "cake"))
    if p.special_date:
        label = p.special_label or tr("recomendaciones.vuestro-aniversario" if p.relation == "pareja" else "recomendaciones.vuestra-fecha")
        dates.append(("special", p.special_date, label, "heart"))
    for kind, d, label, icon in dates:
        when, years = next_occurrence(d, c.today)
        days = (when - c.today).days
        if days > SOON_DAYS:
            continue
        extra = "" if years <= 0 else tr("recomendaciones.cumple" if kind == "birthday" else "recomendaciones.anos", n=years)
        out.append(Rec(
            key=f"{kind}-{when.year}", icon=icon, tone="capsule", urgency=days,
            title=f"{label} {in_days(days)}{extra}",
            text=tr("recomendaciones.prepara-capsula") if days else tr("recomendaciones.escribele-hoy", name=c.name),
            cta=tr("recomendaciones.crear-capsula"), to=f"/capsulas/nueva?{urlencode({'persona': p.id, 'fecha': when.isoformat()})}"))
    return out


def a_year_ago(c: Ctx) -> list[Rec]:
    """"Hace un año…": un recuerdo de esta misma fecha de otro año, para revivirlo o comentarlo."""
    same = [m for m in c.memories
            if (d := memory_day(m)).month == c.today.month and d.day == c.today.day and d.year < c.today.year]
    if not same:
        return []
    m = max(same, key=memory_day)          # el más reciente
    years = c.today.year - memory_day(m).year
    return [Rec(key=f"otd-{m.id}-{c.today.year}", icon="sparkle", tone="memory", urgency=0.5,
                title=tr("recomendaciones.hace-un-ano") if years == 1 else tr("recomendaciones.hace-anos", n=years),
                text=tr("recomendaciones.vuelve-a-verlo", title=m.title, name=c.name), cta=tr("recomendaciones.revivirlo"), to=f"/recuerdo/{m.id}")]


# Hitos de la infancia: (hito tal como se guarda, desde, hasta en meses de edad). La pregunta: "recomendaciones.hito-…"
MILESTONES = [
    ("Primer diente", 4, 14),
    ("Primeros pasos", 9, 20),
    ("Primera palabra", 9, 24),
    ("Primer día de cole", 30, 72),
]


def slug(text: str) -> str:
    """"Primer día de cole" → "primer-dia-de-cole" (las keys solo llevan a-z, 0-9 y guiones)."""
    import unicodedata
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return "-".join("".join(ch if ch.isalnum() else " " for ch in plain).split())


def months_old(birth: date, today: date) -> int:
    return (today.year - birth.year) * 12 + today.month - birth.month - (today.day < birth.day)


def age_text(months: int) -> str:
    if months < 24:
        return tr("recomendaciones.edad-meses", n=months)
    return tr("recomendaciones.edad-anos", n=months // 12)


def child_milestones(c: Ctx) -> list[Rec]:
    """Cofres de hijo/hija con fecha de nacimiento: los hitos que tocan por edad y que aún no están guardados."""
    p = c.person
    if p.relation != CHILD or not p.birth_date or p.birth_date > c.today:
        return []
    months = months_old(p.birth_date, c.today)
    saved = {(m.milestone or "").strip().lower() for m in c.memories}
    out = []
    for i, (label, start, end) in enumerate(MILESTONES):
        if start <= months <= end and label.lower() not in saved:
            out.append(Rec(key=f"milestone-{slug(label)}", icon="star", tone="milestone",
                           urgency=40 + i, title=tr(f"recomendaciones.hito-{slug(label)}", name=c.name, age=age_text(months)),
                           text=tr("recomendaciones.guardalo-hito"),
                           cta=tr("recomendaciones.guardar-hito"), to=c.new_memory(hito=label)))
    return out


def quiet_time(c: Ctx) -> list[Rec]:
    """Mucho tiempo sin guardar nada en el cofre (o el cofre vacío)."""
    if not c.memories:
        return [Rec(key="empty", icon="gift", tone="new", urgency=45, title=tr("recomendaciones.vacio", name=c.name),
                    text=tr("recomendaciones.empieza-por"), cta=tr("recomendaciones.nuevo-recuerdo"), to=c.new_memory())]
    last = max(c.memories, key=lambda m: (m.created_at, m.id))
    days = (c.today - _created(last)).days
    if days < QUIET_DAYS:
        return []
    months = days // 30
    return [Rec(key=f"quiet-{last.id}", icon="clock", tone="new", urgency=50,
                title=tr("recomendaciones.hace-meses", n=months, name=c.name),
                text=tr("recomendaciones.un-momento"), cta=tr("recomendaciones.nuevo-recuerdo"), to=c.new_memory())]


MISSING = [
    ("audio", "mic", "recomendaciones.grabar-audio"),
    ("video", "video", "recomendaciones.grabar-video"),
    ("text", "note", "recomendaciones.escribir-text"),
]


def missing_kinds(c: Ctx) -> list[Rec]:
    """Tipos de recuerdo que aún no hay en el cofre (solo si ya hay alguno: si está vacío basta con "empty")."""
    if not c.memories:
        return []
    have = {m.kind for m in c.memories}
    return [Rec(key=f"missing-{kind}", icon=icon, tone="new", urgency=60 + i,
                title=tr(f"recomendaciones.falta-{kind}", name=c.name),
                text=tr("recomendaciones.su-historia" if kind != "text" else "recomendaciones.algo-que-lea"),
                cta=tr(cta), to=c.new_memory(tipo=kind))
            for i, (kind, icon, cta) in enumerate(MISSING) if kind not in have]


# Preguntas pensadas para cada relación (en app/i18n: "preguntas.<relación>-0…3"). Se elige según el día.
WITH_QUESTIONS = {"pareja", "hijo/a", "padre/madre", "abuelo/a", "hermano/a", "amistad"}
PER_BANK = 4


def questions(c: Ctx) -> list[Rec]:
    """1 o 2 preguntas para el cofre, adaptadas a la relación. Se van turnando cada día."""
    bank = slug(c.person.relation) if c.person.relation in WITH_QUESTIONS else "general"
    start = c.today.toordinal() % PER_BANK
    out = []
    for i in range(PER_BANK):
        idx = (start + i) % PER_BANK
        key = f"preguntas.{bank}-{idx}"
        if any(tr(key, lang, name=c.name) in c.asked for lang in LANGUAGES):   # la respondió quizá en otro idioma
            continue
        q = tr(key, name=c.name)
        out.append(Rec(key=f"question-{slug(c.person.relation)}-{idx}", icon="bulb", tone="idea", urgency=70 + len(out),
                       title=q, text=tr("recomendaciones.respondela"),
                       cta=tr("recomendaciones.responder"), question=q))
        if len(out) == 2:
            break
    return out


RULES = [upcoming_dates, a_year_ago, child_milestones, quiet_time, missing_kinds, questions]


def build_context(db: Session, user: User, person: Person, today: date) -> Ctx:
    from .deps import visible_to
    from .routers.memories import chest_condition
    memories = db.scalars(select(Memory).where(visible_to(user), chest_condition(person.id, user, db))).all()
    asked = set(db.scalars(select(Idea.question).where(Idea.person_id == person.id, Idea.author_id == user.id,
                                                       Idea.question.is_not(None))))
    return Ctx(person=person, name=person.name.split(" ")[0], today=today, memories=list(memories), asked=asked)


def all_recommendations(ctx: Ctx) -> list[Rec]:
    return [r for rule in RULES for r in rule(ctx)]


def for_person(db: Session, user: User, person: Person, today: date) -> list[Rec]:
    dismissed = set(db.scalars(select(RecommendationDismissal.key).where(
        RecommendationDismissal.user_id == user.id, RecommendationDismissal.person_id == person.id)))
    recs = [r for r in all_recommendations(build_context(db, user, person, today)) if r.key not in dismissed]
    return sorted(recs, key=lambda r: r.urgency)[:LIMIT]

