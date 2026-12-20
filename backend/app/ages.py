"""Edades: cuenta mínima y apertura del cofre de un menor. Los números están en config
(MIN_ACCOUNT_AGE y MINOR_ACCESS_AGE); aquí solo se calculan."""
from datetime import date

from .config import settings


def age_on(birth: date, today: date | None = None) -> int:
    today = today or date.today()
    return today.year - birth.year - ((today.month, today.day) < (birth.month, birth.day))


def add_years(birth: date, years: int) -> date:
    """El día en que se cumplen `years` años (los nacidos un 29 de febrero, el 28 si no es bisiesto)."""
    try:
        return birth.replace(year=birth.year + years)
    except ValueError:
        return birth.replace(year=birth.year + years, day=28)


def is_account_age(birth: date) -> bool:
    return age_on(birth) >= settings.min_account_age


def minor_by_birth(birth: date | None) -> bool:
    """Un cofre de hijo/a es de menor si no sabemos su fecha de nacimiento o si aún no tiene la edad de acceso."""
    return birth is None or age_on(birth) < settings.minor_access_age


def minor_opens_at(birth: date | None) -> date | None:
    return add_years(birth, settings.minor_access_age) if birth else None
