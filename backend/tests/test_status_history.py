"""Historial de estatus: every baja, reingreso and cambio de estatus is recorded with
its date, motivo and ciclo, and the reports and the Historia read it from there."""
import importlib.util
from datetime import date
from pathlib import Path

from tests.test_baja_reingreso import _student_in_group

API = "/api/v1"


async def test_baja_reingreso_and_egreso_are_recorded(client, seed):
    catalog, student = await _student_in_group(client, seed)
    sid = student["id"]
    today = date.today().isoformat()

    await client.post(f"{API}/students/{sid}/baja", json={"kind": "temporal", "reason": "Cambio de ciudad"})
    bajas = (await client.get(
        f"{API}/reports/matricula?view=bajas&date_from={today}&date_to={today}")).json()
    assert [(r["leave_kind"], r["reason"]) for r in bajas] == [("baja_temporal", "Cambio de ciudad")]

    back = await client.post(f"{API}/students/{sid}/reingreso", json={"note": "Regresa a clases"})
    assert back.status_code == 200, back.text
    returns = (await client.get(
        f"{API}/reports/r/reingresos?date_from={today}&date_to={today}")).json()["rows"]
    assert len(returns) == 1
    assert returns[0]["from"] == "Baja temporal"
    assert returns[0]["detail"] == "reingreso en su grupo LD-1A · Regresa a clases"

    # a change of estatus made by hand in the ficha is recorded too; the same estatus is not
    await client.patch(f"{API}/students/{sid}", json={"status": "activo", "phone": "6461234567"})
    await client.patch(f"{API}/students/{sid}", json={"status": "egresado"})
    events = (await client.get(f"{API}/students/{sid}/history")).json()["events"]
    titles = [e["title"] for e in events if e["kind"] in ("baja", "estatus")]
    assert titles == ["Baja temporal", "Activo de nuevo (antes: Baja temporal)", "Egresado"]


def test_migration_reads_the_old_bitacora_lines():
    path = Path(__file__).parents[1] / "app/alembic/versions/0030_student_status_changes.py"
    spec = importlib.util.spec_from_file_location("m0030", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    split = module.split_motivo
    assert split("status: activo -> baja_temporal — motivo: Trabajo", "baja_temporal") == ("Trabajo", "")
    assert split("status: baja_temporal -> activo — motivo: reingreso al grupo SW-1A. Nota",
                 "activo") == ("Nota", "reingreso al grupo SW-1A")
    assert split("status: StudentStatus.activo -> StudentStatus.egresado", "egresado") == ("", "")
    m = module.CHANGE.search("full_name: A -> A; status: StudentStatus.activo -> StudentStatus.egresado")
    assert m.groups() == ("activo", "egresado")
