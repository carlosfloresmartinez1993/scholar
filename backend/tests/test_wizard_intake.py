"""Wizard intake: one POST creates the student (full capture + relatives) and
enrolls them into the group, reusing matrícula/plan/auto-billing logic."""
from tests.conftest import login
from tests.test_academic_flow import build_catalog

CURP = "PELJ990101HBCXRN08"



# what the inscripción requires besides CURP and name
INTAKE_REQUIRED = {
    "sex": "F", "birth_date": "2004-05-10", "birth_state": "BC", "street": "Av. Reforma 10",
    "email": "alumno@test.mx", "phone": "6461234567", "previous_school": "Prepa Ensenada",
}

async def test_wizard_intake_creates_and_enrolls(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)

    response = await client.post("/api/v1/students/intake", json={
        "group_id": catalog["group"]["id"],
        "student": {
            "curp": CURP,
            "first_names": "Juan",
            "last_name_p": "Pérez",
            "last_name_m": "López",
            **INTAKE_REQUIRED,
            "sex": "M",
            "campus_id": campus_id,
            "email": "juan@test.mx",
            "relatives": [{"name": "Rosa López", "relationship": "madre"}],
        },
    })
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["student"]["full_name"] == "Juan Pérez López"
    assert body["student"]["enrollment_number"]
    assert body["enrollment"]["group_id"] == catalog["group"]["id"]
    assert body["enrollment"]["kind"] == "inscripcion"

    sid = body["student"]["id"]
    relatives = (await client.get(f"/api/v1/students/{sid}/relatives")).json()
    assert [r["name"] for r in relatives] == ["Rosa López"]


async def test_wizard_intake_missing_group(client, seed):
    await login(client)
    response = await client.post("/api/v1/students/intake", json={
        "group_id": "00000000-0000-0000-0000-000000000000",
        "student": {
            "curp": CURP, "full_name": "X Y",
            "campus_id": str(seed["campus"].id),
        },
    })
    assert response.status_code == 404


async def test_wizard_intake_requires_inue_data(client, seed):
    """Sexo, nacimiento, calle, email, móvil and escuela de procedencia are required."""
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    response = await client.post("/api/v1/students/intake", json={
        "group_id": catalog["group"]["id"],
        "student": {**INTAKE_REQUIRED, "curp": CURP, "first_names": "Juan", "last_name_p": "Pérez",
                    "campus_id": campus_id, "street": " ", "previous_school": ""},
    })
    assert response.status_code == 422
    assert response.json()["detail"] == "Faltan datos obligatorios: calle, escuela de procedencia"
