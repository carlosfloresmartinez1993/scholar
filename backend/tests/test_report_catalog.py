"""Catálogo de reportes: every report answers on screen, in Excel and in PDF, and the
ones with real data say the right thing."""
import io

from openpyxl import load_workbook

from app.core.clock import local_today
from app.services.report_catalog import REPORTS
from tests.test_failed_report import _graded

API = "/api/v1"


async def test_every_report_answers_in_every_format(client, seed):
    catalog, passer, failer = await _graded(client, seed)
    today = local_today().isoformat()
    params = (f"term_id={catalog['term']['id']}&group_id={catalog['group']['id']}"
              f"&date_from=2020-01-01&date_to={today}")
    for report_id in REPORTS:
        r = await client.get(f"{API}/reports/r/{report_id}?{params}")
        assert r.status_code == 200, (report_id, r.text)
        data = r.json()
        assert data["columns"] and isinstance(data["rows"], list), report_id
        xlsx = await client.get(f"{API}/reports/r/{report_id}/excel?{params}")
        assert xlsx.status_code == 200, (report_id, xlsx.text)
        load_workbook(io.BytesIO(xlsx.content))
        pdf = await client.get(f"{API}/reports/r/{report_id}/pdf?{params}")
        assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF"), report_id
    assert (await client.get(f"{API}/reports/r/no-existe")).status_code == 404


async def test_report_contents_and_filters(client, seed):
    catalog, passer, failer = await _graded(client, seed)
    term = catalog["term"]["id"]
    group = catalog["group"]["id"]

    # concentrado: one column per subject of the group, the grades in it
    conc = (await client.get(f"{API}/reports/r/concentrado?term_id={term}&group_id={group}")).json()
    names = {r["full_name"]: r for r in conc["rows"]}
    subject_key = next(c["key"] for c in conc["columns"] if c["key"].startswith("s_"))
    assert names["Ana Gómez"][subject_key] == "4" and names["Manuel Rubio"][subject_key] == "9"
    # requires the group
    assert (await client.get(f"{API}/reports/r/concentrado?term_id={term}")).status_code == 422

    # promedios: the best first
    prom = (await client.get(f"{API}/reports/r/promedios?term_id={term}")).json()["rows"]
    assert [(r["rank"], r["full_name"]) for r in prom] == [(1, "Manuel Rubio"), (2, "Ana Gómez")]

    # riesgo with a minimum of 1 owed subject: Ana; with 2: nobody
    one = (await client.get(f"{API}/reports/r/riesgo?threshold=1")).json()["rows"]
    assert [r["full_name"] for r in one] == ["Ana Gómez"]
    assert (await client.get(f"{API}/reports/r/riesgo")).json()["rows"] == []

    # altas: both are nuevo ingreso; filter by the shown value of a column
    altas = (await client.get(f"{API}/reports/r/altas?term_id={term}")).json()["rows"]
    assert len(altas) == 2
    only = (await client.get(
        f"{API}/reports/r/altas?term_id={term}&f.full_name=Ana%20G%C3%B3mez")).json()["rows"]
    assert len(only) == 1

    # lista del grupo and alumnos por grupo
    lista = (await client.get(f"{API}/reports/r/lista-grupo?term_id={term}&group_id={group}")).json()
    assert [r["full_name"] for r in lista["rows"]] == ["Ana Gómez", "Manuel Rubio"]
    ocup = (await client.get(f"{API}/reports/r/ocupacion?term_id={term}")).json()["rows"]
    assert ocup[0]["active"] == 2

    # expedientes: the número de control is missing for both
    exp = (await client.get(
        f"{API}/reports/r/expedientes?f.missing=N%C3%BAmero%20de%20control")).json()["rows"]
    assert len(exp) == 2

    # materias sin profesor
    sin = (await client.get(f"{API}/reports/r/sin-profesor?term_id={term}")).json()["rows"]
    assert {r["subject"] for r in sin} >= {"Introducción al Derecho"}
