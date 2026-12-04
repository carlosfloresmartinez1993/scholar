"""La ficha «de un vistazo»: grupo, avance, materias en curso con su asistencia, y el
saldo solo para quien ve Tesorería."""
from tests.conftest import login
from tests.test_academic_flow import CURP_A, build_catalog
from tests.test_roles import _client_for, _user
from tests.test_treasury_documents import make_student

API = "/api/v1"


async def test_overview(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    student = await make_student(client, campus_id, curp=CURP_A)
    r = await client.post(f"{API}/students/group-enrollments", json={
        "student_id": student["id"], "group_id": catalog["group"]["id"]})
    assert r.status_code == 201, r.text

    view = (await client.get(f"{API}/students/{student['id']}/overview")).json()
    assert view["program"] == "Licenciatura en Derecho"
    assert view["group"]["code"] == "LD-1A" and view["group"]["period_number"] == 1
    assert view["progress"]["total_subjects"] == 2 and view["progress"]["passed_subjects"] == 0
    assert [s["code"] for s in view["in_course"]] == ["DER101"]
    assert view["in_course"][0]["at_risk"] is False  # no classes yet: nothing to judge
    assert view["money"] is not None and view["money"]["balance"] >= 0

    # a role without Tesorería sees the student, not what they owe
    await client.post(f"{API}/roles", json={"name": "Consulta", "permissions": ["alumnos"]})
    await _user(client, "consulta@inue.edu.mx", "consulta", [campus_id])
    async with _client_for("consulta@inue.edu.mx") as c:
        other = (await c.get(f"{API}/students/{student['id']}/overview")).json()
        assert other["group"]["code"] == "LD-1A" and other["money"] is None
