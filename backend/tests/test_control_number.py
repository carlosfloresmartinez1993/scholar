"""Número de control: optional, apart from the matrícula, searchable, editable, and
never shared by two students."""
from tests.conftest import login
from tests.test_academic_flow import CURP_A, CURP_B

API = "/api/v1"


async def test_control_number(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    # optional: a student can be created without it
    plain = (await client.post(f"{API}/students", json={
        "curp": CURP_A, "full_name": "Sin Control", "campus_id": campus_id})).json()
    assert plain["control_number"] is None and plain["enrollment_number"]

    with_number = await client.post(f"{API}/students", json={
        "curp": CURP_B, "full_name": "Con Control", "campus_id": campus_id,
        "control_number": " 21310045 "})
    assert with_number.status_code == 201, with_number.text
    student = with_number.json()
    assert student["control_number"] == "21310045"
    assert student["control_number"] != student["enrollment_number"]

    found = (await client.get(f"{API}/students", params={"q": "21310045"})).json()
    assert [s["id"] for s in found] == [student["id"]]

    # nobody else can take it; captured later on the other student, it works
    taken = await client.patch(f"{API}/students/{plain['id']}", json={"control_number": "21310045"})
    assert taken.status_code == 409 and "Con Control" in taken.json()["detail"]
    later = await client.patch(f"{API}/students/{plain['id']}", json={"control_number": "21310046"})
    assert later.status_code == 200 and later.json()["control_number"] == "21310046"
    # empty clears it
    cleared = await client.patch(f"{API}/students/{plain['id']}", json={"control_number": ""})
    assert cleared.json()["control_number"] is None


async def test_search_matches_every_word_in_any_order(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    ana = (await client.post(f"{API}/students", json={
        "curp": CURP_A, "full_name": "Ana Pérez López", "campus_id": campus_id})).json()
    await client.post(f"{API}/students", json={
        "curp": CURP_B, "full_name": "Ana Gómez Ruiz", "campus_id": campus_id})
    for q in ("pérez ana", "Ana López", ana["enrollment_number"], "lóp"):
        found = (await client.get(f"{API}/students", params={"q": q})).json()
        assert [s["id"] for s in found] == [ana["id"]], q
    assert len((await client.get(f"{API}/students", params={"q": "ana"})).json()) == 2


async def test_student_list_reports_its_total_for_the_paginator(client, seed):
    await login(client)
    campus_id = str(seed["campus"].id)
    for curp, name in ((CURP_A, "Ana Uno"), (CURP_B, "Beto Dos")):
        await client.post(f"{API}/students", json={"curp": curp, "full_name": name, "campus_id": campus_id})
    page = await client.get(f"{API}/students", params={"limit": 1, "offset": 1})
    assert page.headers["x-total-count"] == "2"
    assert [s["full_name"] for s in page.json()] == ["Beto Dos"]
