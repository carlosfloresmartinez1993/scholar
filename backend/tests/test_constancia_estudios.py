"""Constancia de estudios: says the cuatrimestre the student is in, with the dates of
the ciclo escolar, the carrera, and who signs (the plantel's signers)."""
import json

from tests.conftest import login
from tests.test_academic_flow import CURP_A, CURP_B, build_catalog
from tests.test_treasury_documents import make_student

API = "/api/v1"


async def test_constancia_de_estudios(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)

    signers = await client.put(f"{API}/catalog/campuses/{campus_id}/signers", json=[
        {"name": "Mtra. Ana Torres", "position": "Directora"},
        {"name": "Lic. Luis Peña", "position": "Contador", "signs_constancias": False},
    ])
    assert signers.status_code == 200, signers.text
    listed = (await client.get(f"{API}/catalog/campuses/{campus_id}/signers")).json()
    assert [s["position"] for s in listed] == ["Directora", "Contador"]

    student = await make_student(client, campus_id, curp=CURP_A)
    await client.post(f"{API}/students/group-enrollments", json={
        "student_id": student["id"], "group_id": catalog["group"]["id"]})
    issued = await client.post(f"{API}/documents/issue", json={
        "student_id": student["id"], "kind": "constancia_estudios"})
    assert issued.status_code == 201, issued.text
    doc = issued.json()
    assert doc["folio"].startswith("CON-")
    data = json.loads(doc["payload"])
    assert data["cuatrimestre"] == 1 and data["ciclo"] == "2026-2"
    assert data["inicio"] == "2026-09-01" and data["fin"] == "2026-12-15"
    assert data["programa"] == "Licenciatura en Derecho" and data["rvoe"] == "20260001"
    assert data["firmantes"] == [{"nombre": "Mtra. Ana Torres", "cargo": "Directora"}]

    # without a group there is no cuatrimestre to state; de baja, no constancia
    loose = await make_student(client, campus_id, curp=CURP_B)
    no_group = await client.post(f"{API}/documents/issue", json={
        "student_id": loose["id"], "kind": "constancia_estudios"})
    assert no_group.status_code == 409
    await client.post(f"{API}/students/{student['id']}/baja", json={"kind": "temporal", "reason": "Indisciplina"})
    on_leave = await client.post(f"{API}/documents/issue", json={
        "student_id": student["id"], "kind": "constancia_estudios"})
    assert on_leave.status_code == 409
