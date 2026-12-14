"""Velocidad: cada reporte y pantalla principal hace las mismas consultas a la base
con 3 alumnos que con 8. Si una empieza a preguntar «alumno por alumno» (y con
miles de alumnos se vuelve lenta), esta prueba lo dice."""

from sqlalchemy import event

from app.core.clock import local_today
from app.services.report_catalog import REPORTS
from tests.test_failed_report import _graded

API = "/api/v1"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


async def _add(client, seed, catalog, comp_id, n, start):
    campus_id = str(seed["campus"].id)
    for i in range(start, start + n):
        curp = f"PE{LETTERS[i // 26 % 26]}{LETTERS[i % 26]}0{i % 9 + 1}0101HBCXNS0{i % 10}"
        s = (await client.post(f"{API}/students", json={
            "curp": curp, "full_name": f"Alumno {i}", "campus_id": campus_id})).json()
        assert "id" in s, s
        await client.post(f"{API}/students/group-enrollments", json={
            "student_id": s["id"], "group_id": catalog["group"]["id"]})
        ses = (await client.get(f"{API}/students/{s['id']}/subject-enrollments")).json()
        await client.post(f"{API}/grades/capture-batch", json=[
            {"subject_enrollment_id": ses[0]["id"], "component_id": comp_id, "value": 5 + i % 5}])
        if i % 4 == 0:
            await client.post(f"{API}/students/{s['id']}/baja", json={"reason": "Adeudo"})


async def _measure(client, db_engine, urls):
    counts = {}
    n = [0]

    def _count(*_a, **_k):
        n[0] += 1
    event.listen(db_engine.sync_engine, "before_cursor_execute", _count)
    for name, url in urls:
        n[0] = 0
        r = await client.get(url)
        assert r.status_code == 200, (name, r.text[:200])
        counts[name] = n[0]
    event.remove(db_engine.sync_engine, "before_cursor_execute", _count)
    return counts


async def test_queries_do_not_grow_with_students(client, seed, db_engine):
    catalog, *_ = await _graded(client, seed)
    comp = (await client.get(
        f"{API}/catalog/plan-subjects/{catalog['subject_a']['id']}/evaluation-components")).json()
    comp_id = comp[0]["id"]
    today = local_today().isoformat()
    params = (f"term_id={catalog['term']['id']}&group_id={catalog['group']['id']}"
              f"&date_from=2020-01-01&date_to={today}")
    urls = [(rid, f"{API}/reports/r/{rid}?{params}") for rid in REPORTS]
    urls += [(f"matricula-{v}", f"{API}/reports/matricula?view={v}&{params}")
             for v in ("estatus", "bajas", "inscritos")]
    urls += [("reprobados", f"{API}/reports/reprobados?term_id={catalog['term']['id']}")]
    urls += [(f"teso-{r}", f"{API}/treasury/reports/{r}?date_from=2020-01-01&date_to={today}")
             for r in ("scholarships", "term-summary", "collection", "aging")]
    urls += [("alumnos-lista", f"{API}/students?limit=25"), ("dashboard", f"{API}/dashboard/stats")]
    await _add(client, seed, catalog, comp_id, 3, 0)
    gid = catalog["group"]["id"]
    gs = (await client.get(f"{API}/catalog/groups/{gid}/subjects")).json()[0]["id"]
    sid = (await client.get(f"{API}/students?limit=1&q=Alumno 1")).json()[0]["id"]
    urls += [
        ("ficha-alumno", f"{API}/students/{sid}"),
        ("ficha-overview", f"{API}/students/{sid}/overview"),
        ("ficha-historia", f"{API}/students/{sid}/history"),
        ("ficha-kardex", f"{API}/grades/students/{sid}/kardex-completo"),
        ("ficha-edo-cuenta", f"{API}/treasury/students/{sid}/statement"),
        ("ficha-grupo-actual", f"{API}/students/{sid}/current-group"),
        ("grupos-lista", f"{API}/catalog/groups?term_id={catalog['term']['id']}"),
        ("grupo-alumnos", f"{API}/catalog/groups/{gid}/students"),
        ("grupo-materias", f"{API}/catalog/groups/{gid}/subjects"),
        ("grupo-cobranza", f"{API}/treasury/groups/{gid}/billing-status"),
        ("calif-captura", f"{API}/grades/group-subjects/{gs}/grid"),
        ("asist-reporte", f"{API}/attendance/group-subjects/{gs}/report"),
        ("asist-sesiones", f"{API}/attendance/group-subjects/{gs}/sessions"),
        ("alumnos-buscar", f"{API}/students?limit=20&q=Alumno"),
        ("auditoria", f"{API}/audit?limit=50"),
    ]
    small = await _measure(client, db_engine, urls)
    await _add(client, seed, catalog, comp_id, 5, 3)
    big = await _measure(client, db_engine, urls)
    grew = {name: (small[name], big[name]) for name, _ in urls if big[name] > small[name]}
    assert not grew, f"consultas que crecen con el número de alumnos: {grew}"
