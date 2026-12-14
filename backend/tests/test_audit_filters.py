"""Auditoría con filtros: everything about one alumno (their ficha, materias,
calificaciones…), by kind of movement, by who did it, by text and dates."""
from datetime import timedelta

from app.core.clock import local_today
from tests.conftest import login
from tests.test_academic_flow import CURP_A, CURP_B, build_catalog
from tests.test_treasury_documents import make_student

API = "/api/v1"


async def test_audit_filters(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    fulano = await make_student(client, campus_id, curp=CURP_A)
    otro = await make_student(client, campus_id, curp=CURP_B)
    for s in (fulano, otro):
        r = await client.post(f"{API}/students/group-enrollments", json={
            "student_id": s["id"], "group_id": catalog["group"]["id"]})
        assert r.status_code == 201, r.text
    se = (await client.get(f"{API}/students/{fulano['id']}/subject-enrollments")).json()[0]
    fix = await client.post(f"{API}/grades/subject-enrollments/{se['id']}/correct",
                            json={"final_grade": 9, "reason": "Error de captura del acta"})
    assert fix.status_code == 200, fix.text
    await client.post(f"{API}/students/{otro['id']}/baja", json={"kind": "temporal", "reason": "Decisión propia"})

    # everything about Fulano, and only about him: his alta, his inscripción, the correction
    about = (await client.get(f"{API}/audit", params={"student_id": fulano["id"]})).json()
    actions = {e["action"] for e in about}
    assert {"student.created", "group_enrollment.created", "subject_enrollment.corrected"} <= actions
    assert all(e["student"]["id"] == fulano["id"] for e in about)
    assert "Decisión propia" not in " ".join(e["detail"] or "" for e in about)

    # quién corrigió la calificación de Fulano
    grades = (await client.get(f"{API}/audit", params={
        "student_id": fulano["id"], "category": "calificaciones"})).json()
    assert [e["action"] for e in grades] == ["subject_enrollment.corrected"]
    assert grades[0]["actor"] == "admin@inue.edu.mx"

    bajas = (await client.get(f"{API}/audit", params={"category": "alumnos", "text": "Decisión propia"})).json()
    assert len(bajas) == 1 and bajas[0]["student"]["id"] == otro["id"]

    assert (await client.get(f"{API}/audit", params={"actor": "nadie@"})).json() == []
    tomorrow = (local_today() + timedelta(days=2)).isoformat()
    assert (await client.get(f"{API}/audit", params={"date_from": tomorrow})).json() == []
    two = await client.get(f"{API}/audit", params={"limit": 2})
    assert len(two.json()) == 2 and int(two.headers["x-total-count"]) > 2

    filters = (await client.get(f"{API}/audit/filters")).json()
    assert "admin@inue.edu.mx" in filters["actors"]
    assert {"code": "pagos", "label": "Pagos y becas"} in filters["categories"]
