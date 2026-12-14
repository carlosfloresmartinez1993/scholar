"""La hora de Ensenada: los registros se guardan en UTC, pero «hoy», los filtros
por día y las fechas que se muestran son del día local. Una baja a las 9:30 de la
noche es de ese día, no del siguiente (en UTC ya es mañana)."""
from datetime import date, datetime

from sqlmodel import select

from app.core.clock import day_end_utc, day_start_utc, local_date
from app.models import AuditLog, StudentStatusChange
from tests.test_baja_reingreso import _student_in_group

API = "/api/v1"
# 13 de diciembre, 9:30 de la noche en Ensenada (UTC-8) = 14 de diciembre en UTC
NIGHT_UTC = datetime(2026, 12, 14, 5, 30)


def test_local_days():
    assert local_date(NIGHT_UTC) == date(2026, 12, 13)
    assert day_start_utc(date(2026, 12, 13)) == datetime(2026, 12, 13, 8, 0)
    assert day_end_utc(date(2026, 12, 13)) == datetime(2026, 12, 14, 8, 0)
    # in summer Ensenada is UTC-7
    assert day_start_utc(date(2026, 7, 1)) == datetime(2026, 7, 1, 7, 0)


async def test_a_night_baja_is_of_that_day(client, seed, session_factory):
    _, student = await _student_in_group(client, seed)
    sid = student["id"]
    await client.post(f"{API}/students/{sid}/baja", json={"reason": "Adeudo"})
    async with session_factory() as session:  # it happened at 9:30 pm on the 13th
        for change in (await session.exec(select(StudentStatusChange))).all():
            change.changed_at = NIGHT_UTC
            session.add(change)
        for log in (await session.exec(select(AuditLog))).all():
            log.created_at = NIGHT_UTC
            session.add(log)
        await session.commit()

    def bajas(day):
        return client.get(f"{API}/reports/matricula?view=bajas&date_from={day}&date_to={day}")

    on_13 = (await bajas("2026-12-13")).json()
    assert [r["leave_date"] for r in on_13] == ["2026-12-13"]
    assert (await bajas("2026-12-14")).json() == []
    # the catalog reports and the bitácora go by the same day
    react = (await client.get(f"{API}/audit?date_from=2026-12-13&date_to=2026-12-13")).json()
    assert react and (await client.get(f"{API}/audit?date_from=2026-12-14&date_to=2026-12-14")).json() == []
