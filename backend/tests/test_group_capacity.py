"""Cupo del grupo y generación: a person enrolling is stopped at a full group and
can confirm to go over (left in the bitácora); the generación is the ciclo of the
first inscripción and can be corrected."""
from tests.conftest import login
from tests.test_academic_flow import CURP_A, CURP_B, build_catalog
from tests.test_treasury_documents import make_student

API = "/api/v1"


async def test_full_group_asks_to_confirm(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    group = catalog["group"]
    r = await client.patch(f"{API}/catalog/groups/{group['id']}", json={"capacity": 1})
    assert r.status_code == 200 and r.json()["capacity"] == 1

    first = await make_student(client, campus_id, curp=CURP_A)
    second = await make_student(client, campus_id, curp=CURP_B)
    ok = await client.post(f"{API}/students/group-enrollments", json={
        "student_id": first["id"], "group_id": group["id"]})
    assert ok.status_code == 201, ok.text

    full = await client.post(f"{API}/students/group-enrollments", json={
        "student_id": second["id"], "group_id": group["id"]})
    assert full.status_code == 409 and "está lleno: 1 de 1" in full.json()["detail"]

    over = await client.post(f"{API}/students/group-enrollments", json={
        "student_id": second["id"], "group_id": group["id"], "allow_over_capacity": True})
    assert over.status_code == 201, over.text
    audit = (await client.get(f"{API}/audit?text=grupo lleno")).json()
    assert any("inscrito con el grupo lleno (1 de 1)" in (e["detail"] or "") for e in audit)

    rows = (await client.get(
        f"{API}/reports/r/ocupacion?term_id={catalog['term']['id']}")).json()["rows"]
    assert (rows[0]["active"], rows[0]["capacity"], rows[0]["occupancy"], rows[0]["full"]) == \
        (2, 1, 200.0, "Lleno")

    # without a cupo there is no limit; clearing it is allowed
    r = await client.patch(f"{API}/catalog/groups/{group['id']}", json={"capacity": None})
    assert r.json()["capacity"] is None


async def test_generation_is_the_first_ciclo_and_can_be_corrected(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    student = await make_student(client, campus_id, curp=CURP_A)
    assert student["generation_term_id"] is None
    await client.post(f"{API}/students/group-enrollments", json={
        "student_id": student["id"], "group_id": catalog["group"]["id"]})
    me = (await client.get(f"{API}/students/{student['id']}")).json()
    assert me["generation_term_id"] == catalog["term"]["id"]

    other = (await client.post(f"{API}/catalog/terms", json={
        "name": "2025-3", "period_type": "cuatrimestral",
        "start_date": "2025-09-01", "end_date": "2025-12-15"})).json()
    fixed = await client.patch(f"{API}/students/{student['id']}",
                               json={"generation_term_id": other["id"]})
    assert fixed.json()["generation_term_id"] == other["id"]
