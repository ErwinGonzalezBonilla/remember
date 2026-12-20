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
    return "es hoy" if n == 0 else "es mañana" if n == 1 else f"es en {n} días"


# ---------- Reglas ----------
def upcoming_dates(c: Ctx) -> list[Rec]:
    """Cumpleaños, aniversario o fecha especial en los próximos 30 días: prepara una cápsula."""
    out = []
    p = c.person
    dates = []
    if p.birth_date:
        dates.append(("birthday", p.birth_date, "Su cumpleaños", "cake"))
    if p.special_date:
        label = p.special_label or ("Vuestro aniversario" if p.relation == "pareja" else "Vuestra fecha especial")
        dates.append(("special", p.special_date, label, "heart"))
    for kind, d, label, icon in dates:
        when, years = next_occurrence(d, c.today)
        days = (when - c.today).days
        if days > SOON_DAYS:
            continue
        extra = f" (cumple {years})" if kind == "birthday" and years > 0 else f" ({years} {'año' if years == 1 else 'años'})" if years > 0 else ""
        out.append(Rec(
            key=f"{kind}-{when.year}", icon=icon, tone="capsule", urgency=days,
            title=f"{label} {in_days(days)}{extra}",
            text="Prepara una cápsula que se abra ese día." if days else f"Escríbele unas palabras a {c.name} para hoy.",
            cta="Crear cápsula", to=f"/capsulas/nueva?{urlencode({'persona': p.id, 'fecha': when.isoformat()})}"))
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
                title="Hace un año…" if years == 1 else f"Hace {years} años…",
                text=f"«{m.title}». Vuelve a verlo o déjale un comentario a {c.name}.", cta="Revivirlo", to=f"/recuerdo/{m.id}")]


# Hitos de la infancia: (hito tal como se guarda, desde, hasta en meses de edad, la pregunta tras los dos puntos)
MILESTONES = [
    ("Primer diente", 4, 14, "¿le ha salido ya su primer diente?"),
    ("Primeros pasos", 9, 20, "¿ya ha dado sus primeros pasos?"),
    ("Primera palabra", 9, 24, "¿ya ha dicho su primera palabra?"),
    ("Primer día de cole", 30, 72, "¿cómo fue su primer día de cole?"),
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
        return f"{months} {'mes' if months == 1 else 'meses'}"
    years = months // 12
    return f"{years} años"


def child_milestones(c: Ctx) -> list[Rec]:
    """Cofres de hijo/hija con fecha de nacimiento: los hitos que tocan por edad y que aún no están guardados."""
    p = c.person
    if p.relation != CHILD or not p.birth_date or p.birth_date > c.today:
        return []
    months = months_old(p.birth_date, c.today)
    saved = {(m.milestone or "").strip().lower() for m in c.memories}
    out = []
    for i, (label, start, end, ask) in enumerate(MILESTONES):
        if start <= months <= end and label.lower() not in saved:
            out.append(Rec(key=f"milestone-{slug(label)}", icon="star", tone="milestone",
                           urgency=40 + i, title=f"{c.name} tiene {age_text(months)}: {ask}",
                           text="Guárdalo como hito para que salga entre sus momentos destacados.",
                           cta="Guardar el hito", to=c.new_memory(hito=label)))
    return out


def quiet_time(c: Ctx) -> list[Rec]:
    """Mucho tiempo sin guardar nada en el cofre (o el cofre vacío)."""
    if not c.memories:
        return [Rec(key="empty", icon="gift", tone="new", urgency=45, title=f"Aún no has guardado nada con {c.name}",
                    text="Empieza por una foto, un audio o unas palabras.", cta="Nuevo recuerdo", to=c.new_memory())]
    last = max(c.memories, key=lambda m: (m.created_at, m.id))
    days = (c.today - _created(last)).days
    if days < QUIET_DAYS:
        return []
    months = days // 30
    return [Rec(key=f"quiet-{last.id}", icon="clock", tone="new", urgency=50,
                title=f"Hace {months} meses que no guardas nada con {c.name}",
                text="Un momento de esta semana, una foto antigua o unas palabras.", cta="Nuevo recuerdo", to=c.new_memory())]


MISSING = [
    ("audio", "mic", "ningún audio", "graba su voz", "Grabar un audio"),
    ("video", "video", "ningún video", "grábale un momento juntos", "Grabar un video"),
    ("text", "note", "ninguna carta", "escríbele unas palabras", "Escribir una carta"),
]


def missing_kinds(c: Ctx) -> list[Rec]:
    """Tipos de recuerdo que aún no hay en el cofre (solo si ya hay alguno: si está vacío basta con "empty")."""
    if not c.memories:
        return []
    have = {m.kind for m in c.memories}
    return [Rec(key=f"missing-{kind}", icon=icon, tone="new", urgency=60 + i,
                title=f"Aún no tienes {what} con {c.name}: {do}", text="Así su historia también tendrá su voz y sus gestos."
                if kind != "text" else "Algo que quieras que lea ahora o dentro de muchos años.",
                cta=cta, to=c.new_memory(tipo=kind))
            for i, (kind, icon, what, do, cta) in enumerate(MISSING) if kind not in have]


# Preguntas de "Idea para hoy" pensadas para cada relación ({name}: su nombre). Se elige según el día.
QUESTIONS = {
    "pareja": ["¿Qué fue lo primero que te enamoró de {name}?", "¿Qué día con {name} te gustaría volver a vivir?",
               "¿Qué sueño queréis cumplir juntos?", "¿Qué gesto pequeño de {name} te hace sentir en casa?"],
    "hijo/a": ["¿Qué te gustaría que {name} supiera de ti cuando sea mayor?", "¿Qué te hizo reír de {name} esta semana?",
               "¿Qué deseas para {name} en su próximo cumpleaños?", "¿Cómo fue el día en que conociste a {name}?"],
    "padre/madre": ["¿Qué te enseñó {name} que todavía haces?", "¿Qué receta o costumbre de {name} no quieres perder?",
                    "¿Qué te gustaría preguntarle a {name} sobre su infancia?", "¿Qué le agradecerías hoy a {name}?"],
    "abuelo/a": ["¿Qué historia te contaba {name}?", "¿Qué olor o sabor te recuerda a {name}?",
                 "¿Qué te gustaría preguntarle a {name} sobre su juventud?", "¿Qué aprendiste de {name}?"],
    "hermano/a": ["¿Cuál es tu recuerdo de infancia favorito con {name}?", "¿Qué broma solo entendéis {name} y tú?",
                  "¿En qué os parecéis {name} y tú?", "¿Qué te gustaría hacer con {name} este año?"],
    "amistad": ["¿Cómo os conocisteis {name} y tú?", "¿Qué aventura con {name} no quieres olvidar?",
                "¿Qué admiras de {name}?", "¿Qué canción te recuerda a {name}?"],
}
GENERAL = ["¿Qué recuerdo con {name} te saca una sonrisa?", "¿Qué te gustaría decirle a {name} hoy?",
           "¿Qué has aprendido de {name}?", "¿Qué momento con {name} quieres guardar para siempre?"]


def questions(c: Ctx) -> list[Rec]:
    """1 o 2 preguntas para el cofre, adaptadas a la relación. Se van turnando cada día."""
    bank = QUESTIONS.get(c.person.relation, GENERAL)
    start = c.today.toordinal() % len(bank)
    out = []
    for i in range(len(bank)):
        idx = (start + i) % len(bank)
        q = bank[idx].format(name=c.name)
        if q in c.asked:
            continue
        out.append(Rec(key=f"question-{slug(c.person.relation)}-{idx}", icon="bulb", tone="idea", urgency=70 + len(out),
                       title=q, text="Respóndela con tu voz o por escrito: se guarda como idea en su cofre.",
                       cta="Responder", question=q))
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

