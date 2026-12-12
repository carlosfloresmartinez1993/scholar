"""Reporte de reprobados: por materia, grupo, carrera y profesor; el índice de
reprobación de cada materia; «pendientes»; y su Excel y PDF."""
import io

from openpyxl import load_workbook

from tests.conftest import login
from tests.test_academic_flow import CURP_A, CURP_B, build_catalog
from tests.test_treasury_documents import make_student

API = "/api/v1"


async def _graded(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    comp = (await client.post(f"{API}/catalog/evaluation-components", json={
        "plan_subject_id": catalog["subject_a"]["id"], "kind": "ordinario",
        "label": "Ordinario", "weight_pct": 100, "sequence": 1})).json()
    await client.patch(f"{API}/catalog/terms/{catalog['term']['id']}",
                       json={"grade_capture_open": True})
    passer = await make_student(client, campus_id, curp=CURP_A)
    failer = (await client.post(f"{API}/students", json={
        "curp": CURP_B, "full_name": "Ana Gómez", "campus_id": campus_id})).json()
    for stu, value in ((passer, 9), (failer, 4)):
        await client.post(f"{API}/students/group-enrollments", json={
            "student_id": stu["id"], "group_id": catalog["group"]["id"]})
        ses = (await client.get(f"{API}/students/{stu['id']}/subject-enrollments")).json()
        r = await client.post(f"{API}/grades/capture-batch", json=[
            {"subject_enrollment_id": ses[0]["id"], "component_id": comp["id"], "value": value}])
        assert r.status_code < 300, r.text
    return catalog, passer, failer


async def test_failed_by_subject_group_and_career(client, seed):
    catalog, passer, failer = await _graded(client, seed)
    data = (await client.get(
        f"{API}/reports/reprobados?term_id={catalog['term']['id']}")).json()
    assert [(r["full_name"], r["subject"], r["group"], r["final_grade"], r["passed_later"])
            for r in data["rows"]] == [
        ("Ana Gómez", "Introducción al Derecho", "LD-1A", 4, False)]
    row = data["rows"][0]
    assert row["program"] == "Licenciatura en Derecho" and row["period_number"] == 1
    # índice: 2 evaluated, 1 failed
    [subject] = data["subjects"]
    assert (subject["subject"], subject["evaluated"], subject["failed"]) == (
        "Introducción al Derecho", 2, 1)

    # filters: another cuatrimestre or another subject leave nothing
    assert (await client.get(f"{API}/reports/reprobados?period_number=2")).json()["rows"] == []
    other = catalog["subject_b"]["id"]
    assert (await client.get(
        f"{API}/reports/reprobados?plan_subject_id={other}")).json()["rows"] == []
    same = (await client.get(
        f"{API}/reports/reprobados?program_id={catalog['program']['id']}&only_pending=true"
    )).json()
    assert len(same["rows"]) == 1


async def test_failed_report_files(client, seed):
    catalog, *_ = await _graded(client, seed)
    r = await client.get(f"{API}/reports/reprobados/excel?term_id={catalog['term']['id']}")
    assert r.status_code == 200
    ws = load_workbook(io.BytesIO(r.content)).active
    assert ws["A1"].value.startswith("Alumnos reprobados · ciclo")
    header = [c.value for c in ws[4]]
    assert ws.cell(row=5, column=header.index("Materia") + 1).value == "Introducción al Derecho"
    assert ws.cell(row=5, column=header.index("Calificación") + 1).value == "4"

    pdf = await client.get(f"{API}/reports/reprobados/pdf")
    assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF")
    assert (await client.get(f"{API}/reports/reprobados/word")).status_code == 404


async def test_matricula_pdf(client, seed):
    await _graded(client, seed)
    pdf = await client.get(f"{API}/reports/matricula/pdf?view=estatus&status=activo")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
