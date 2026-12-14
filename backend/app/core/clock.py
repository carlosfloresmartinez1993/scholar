"""La hora de la institución.

Los registros (created_at, changed_at, received_at…) se guardan en UTC sin zona,
pero el personal piensa en días de Ensenada: una baja a las 9 de la noche es «de
hoy», no de mañana. Todo «hoy», todo filtro por día y toda fecha que se muestra
a partir de un registro pasa por aquí.
"""
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
from zoneinfo import ZoneInfo

from app.core.config import settings


@lru_cache
def local_zone() -> ZoneInfo:
    return ZoneInfo(settings.LOCAL_TIMEZONE)


def local_now() -> datetime:
    return datetime.now(local_zone())


def local_today() -> date:
    """La fecha de hoy en la institución (el servidor puede estar en UTC)."""
    return local_now().date()


def local_date(moment: datetime) -> date:
    """El día local de un registro guardado en UTC sin zona."""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(local_zone()).date()


def day_start_utc(day: date) -> datetime:
    """Las 00:00 locales de ese día, en UTC sin zona (como se guardan los registros),
    para filtrar: desde day_start_utc(desde) y antes de day_start_utc(hasta + 1)."""
    local = datetime.combine(day, time.min, tzinfo=local_zone())
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def day_end_utc(day: date) -> datetime:
    """El final (exclusivo) de ese día local, en UTC sin zona."""
    return day_start_utc(day + timedelta(days=1))
