"""Reporte de matrícula: activos (por estatus), dados de baja e inscritos en un ciclo,
con filtros por plantel, nivel, carrera, cuatrimestre y grupo, y su Excel."""
import io
from datetime import timedelta

from openpyxl import load_workbook

from app.core.clock import local_today
from tests.conftest import login
from tests.test_academic_flow import CURP_A, CURP_B, build_catalog
from tests.test_treasury_documents import make_student

API = "/api/v1"
CURP_C = "LOPJ030303HBCXNS07"


async def _setup(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    a = await make_student(client, campus_id, curp=CURP_A)
    b = (await client.post(f"{API}/students", json={
        "curp": CURP_B, "full_name": "Ana Gómez", "campus_id": campus_id, "sex": "F",
        "control_number": "NC-7"})).json()
    for s in (a, b):
        r = await client.post(f"{API}/students/group-enrollments", json={
            "student_id": s["id"], "group_id": catalog["group"]["id"]})
        assert r.status_code == 201, r.text
    # a student with no group at all (only possible outside Inscripciones)
    c = (await client.post(f"{API}/students", json={
        "curp": CURP_C, "full_name": "José López", "campus_id": campus_id})).json()
    r = await client.post(f"{API}/students/{b['id']}/baja",
                          json={"kind": "temporal", "reason": "Decisión propia"})
    assert r.status_code == 200, r.text
    return catalog, a, b, c


async def test_activos_with_their_group(client, seed):
    catalog, a, b, c = await _setup(client, seed)
    rows = (await client.get(f"{API}/reports/matricula")).json()
    by_name = {r["full_name"]: r for r in rows}
    assert set(by_name) == {"Manuel Rubio", "José López"}  # Ana is de baja
    manuel = by_name["Manuel Rubio"]
    assert manuel["group"] == "LD-1A" and manuel["period_number"] == 1
    assert manuel["program"] == "Licenciatura en Derecho" and manuel["level"] == "licenciatura"
    assert by_name["José López"]["group"] is None

    # a group filter leaves out whoever has no group
    only_ld = (await client.get(
        f"{API}/reports/matricula?program_id={catalog['program']['id']}")).json()
    assert [r["full_name"] for r in only_ld] == ["Manuel Rubio"]
    assert (await client.get(f"{API}/reports/matricula?period_number=2")).json() == []
    assert len((await client.get(f"{API}/reports/matricula?level=licenciatura")).json()) == 1

    # every status; and the ones de baja keep the last group they were in
    everyone = (await client.get(f"{API}/reports/matricula?status=")).json()
    assert len(everyone) == 3
    ana = (await client.get(f"{API}/reports/matricula?status=baja_temporal")).json()
    assert [(r["full_name"], r["group"], r["sex"], r["control_number"]) for r in ana] == [
        ("Ana Gómez", "LD-1A", "F", "NC-7")]
    # «Baja» (one choice on screen) covers both kinds stored
    assert [r["full_name"] for r in (await client.get(f"{API}/reports/matricula?status=baja")).json()] == [
        "Ana Gómez"]
    assert (await client.get(f"{API}/reports/matricula?status=otro")).status_code == 422


async def test_bajas_in_a_date_range(client, seed):
    await _setup(client, seed)
    today = local_today()
    rows = (await client.get(
        f"{API}/reports/matricula?view=bajas&date_from={today}&date_to={today}")).json()
    assert len(rows) == 1
    row = rows[0]
    assert row["full_name"] == "Ana Gómez" and row["leave_kind"] == "baja_temporal"
    assert row["reason"] == "Decisión propia" and row["group"] == "LD-1A"
    assert row["leave_date"] == today.isoformat()
    tomorrow = today + timedelta(days=1)
    assert (await client.get(
        f"{API}/reports/matricula?view=bajas&date_from={tomorrow}")).json() == []


async def test_inscritos_in_a_term(client, seed):
    catalog, *_ = await _setup(client, seed)
    assert (await client.get(f"{API}/reports/matricula?view=inscritos")).status_code == 422
    rows = (await client.get(
        f"{API}/reports/matricula?view=inscritos&term_id={catalog['term']['id']}")).json()
    # Ana counts: she was enrolled in the ciclo, even if she left afterwards
    assert sorted(r["full_name"] for r in rows) == ["Ana Gómez", "Manuel Rubio"]
    assert {r["kind"] for r in rows} == {"nuevo_ingreso"}
    assert {r["status"] for r in rows} == {"activo", "baja_temporal"}


async def test_matricula_excel(client, seed):
    catalog, *_ = await _setup(client, seed)
    r = await client.get(
        f"{API}/reports/matricula/excel?view=inscritos&term_id={catalog['term']['id']}")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    ws = load_workbook(io.BytesIO(r.content)).active
    assert ws["A1"].value.startswith("Alumnos inscritos en el ciclo")
    header = [c.value for c in ws[4]]
    assert header[:3] == ["Matrícula", "Número de control", "Nombre"] and "Tipo" in header
    names = sorted(ws.cell(row=i, column=3).value for i in range(5, ws.max_row + 1))
    assert names == ["Ana Gómez", "Manuel Rubio"]
    tipo = header.index("Tipo") + 1
    assert ws.cell(row=5, column=tipo).value == "Nuevo ingreso"
