"""Baja y reingreso guiados: the baja asks for a motivo and says what it changes; the
reingreso shows where the student left off and reactivates and enrolls in one act."""
from tests.conftest import login
from tests.test_academic_flow import CURP_A, build_catalog
from tests.test_treasury_documents import make_student

API = "/api/v1"


async def _student_in_group(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    catalog = await build_catalog(client, campus_id)
    student = await make_student(client, campus_id, curp=CURP_A)
    r = await client.post(f"{API}/students/group-enrollments", json={
        "student_id": student["id"], "group_id": catalog["group"]["id"]})
    assert r.status_code == 201, r.text
    return catalog, student


async def test_baja_shows_its_effects_and_needs_a_motivo(client, seed):
    catalog, student = await _student_in_group(client, seed)
    sid = student["id"]

    preview = (await client.get(f"{API}/students/{sid}/baja/preview")).json()
    assert preview["group"]["code"] == "LD-1A"
    assert preview["subjects_in_course"] == ["Introducción al Derecho"]

    no_reason = await client.post(f"{API}/students/{sid}/baja", json={"kind": "temporal", "reason": " "})
    assert no_reason.status_code == 422
    # the motivo comes from the list: decisión propia, adeudo o indisciplina
    free = await client.post(f"{API}/students/{sid}/baja", json={"reason": "Cambio de ciudad"})
    assert free.status_code == 422 and "Adeudo" in free.json()["detail"]
    # no kind: the screen only says «Baja»
    done = await client.post(f"{API}/students/{sid}/baja", json={"reason": "Decisión propia"})
    assert done.status_code == 200 and done.json()["status"] == "baja_temporal"
    # only an active student is dado de baja
    again = await client.post(f"{API}/students/{sid}/baja", json={"kind": "definitiva", "reason": "x"})
    assert again.status_code == 409

    history = (await client.get(f"{API}/students/{sid}/history")).json()
    baja = next(e for e in history["events"] if e["kind"] == "baja")
    assert baja["title"] == "Baja" and baja["detail"] == "Motivo: Decisión propia"


async def test_reingreso_in_a_later_cycle_reactivates_and_enrolls(client, seed):
    catalog, student = await _student_in_group(client, seed)
    sid = student["id"]
    # not de baja: nothing to return from
    assert (await client.get(f"{API}/students/{sid}/reingreso/proposal")).status_code == 409
    await client.post(f"{API}/students/{sid}/baja", json={"kind": "temporal", "reason": "Decisión propia"})

    # a cycle later: the old one closes, a new group of 1.º opens
    await client.patch(f"{API}/catalog/terms/{catalog['term']['id']}", json={"is_open": False})
    term2 = (await client.post(f"{API}/catalog/terms", json={
        "name": "2027-1", "period_type": "cuatrimestral",
        "start_date": "2027-01-08", "end_date": "2027-04-20"})).json()
    group2 = (await client.post(f"{API}/catalog/groups", json={
        "code": "LD-1B", "period_number": 1, "plan_version_id": catalog["plan"]["id"],
        "term_id": term2["id"]})).json()

    proposal = (await client.get(f"{API}/students/{sid}/reingreso/proposal")).json()
    assert proposal["last_group"]["code"] == "LD-1A"
    assert proposal["open_enrollment"] is None
    assert proposal["suggested_period"] == 1
    offered = {g["code"]: g for g in proposal["groups"]}
    assert proposal["behind"] == []
    assert [s["state"] for s in offered["LD-1B"]["subjects"]] == ["disponible"]

    # without a group there is nowhere to return to (alumno siempre con grupo)
    nowhere = await client.post(f"{API}/students/{sid}/reingreso", json={})
    assert nowhere.status_code == 409
    back = await client.post(f"{API}/students/{sid}/reingreso", json={
        "group_id": group2["id"], "waive_enrollment_fee": True})
    assert back.status_code == 200, back.text
    assert back.json()["status"] == "activo"
    assert (await client.get(f"{API}/students/{sid}/current-group")).json()["code"] == "LD-1B"

    kinds = [e["kind"] for e in (await client.get(f"{API}/students/{sid}/history")).json()["events"]]
    assert "baja" in kinds and "reingreso" in kinds


async def test_reingreso_in_the_group_they_already_have(client, seed):
    """Enrolled in a group of the open cycle while de baja: returning is reactivating."""
    catalog, student = await _student_in_group(client, seed)
    sid = student["id"]
    await client.post(f"{API}/students/{sid}/baja", json={"kind": "temporal", "reason": "Adeudo"})
    proposal = (await client.get(f"{API}/students/{sid}/reingreso/proposal")).json()
    assert proposal["open_enrollment"]["code"] == "LD-1A"
    back = await client.post(f"{API}/students/{sid}/reingreso", json={"note": "Alta médica"})
    assert back.status_code == 200 and back.json()["status"] == "activo"
    events = (await client.get(f"{API}/students/{sid}/history")).json()["events"]
    returned = next(e for e in events if e["kind"] == "estatus")
    assert "reingreso en su grupo LD-1A" in returned["detail"] and "Alta médica" in returned["detail"]
