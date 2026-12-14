"""Reportes de servicios escolares: matrícula y reprobados, en pantalla, Excel y PDF."""
import uuid
from datetime import date

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from sqlmodel import select

from app.api.deps import CampusScope, CanReportes, SessionDep, ensure_in_scope
from app.api.routes.catalog import get_default_institution
from app.models import EducationLevel, Term
from app.services.enrollment_report import STATUS_LABELS, matricula_report, matricula_table
from app.services.failed_report import COLUMNS as FAILED_COLUMNS
from app.services.failed_report import failed_report, failed_table
from app.services.report_catalog import REPORTS, ReportQuery, ReportSpec
from app.services.report_export import file_response, table_pdf, table_xlsx
from app.services.roles import access_of
from app.core.clock import local_today

router = APIRouter(prefix="/reports", tags=["reports"])
FORMATS = ("excel", "pdf")


def _check_format(fmt: str) -> None:
    if fmt not in FORMATS:
        raise HTTPException(status_code=404, detail="Formato no disponible")


async def _export(session, fmt: str, title: str, subtitle: str, columns, rows, filename: str):
    if fmt == "excel":
        return file_response(table_xlsx(title, subtitle, columns, rows), fmt, filename)
    institution = await get_default_institution(session)
    return file_response(table_pdf(title, subtitle, columns, rows, institution.name), fmt, filename)


def _today() -> str:
    return local_today().strftime("%d/%m/%Y")


# --- Matrícula ----------------------------------------------------------------

async def _matricula_rows(session, scope, view, status, term_id, date_from, date_to, campus_id,
                          level, program_id, period_number, group_id):
    if campus_id:
        ensure_in_scope(scope, campus_id)
    return await matricula_report(
        session, scope, view=view, status=status or None, term_id=term_id,
        date_from=date_from, date_to=date_to, campus_id=campus_id, level=level or None,
        program_id=program_id, period_number=period_number, group_id=group_id,
    )


@router.get("/matricula")
async def matricula(
    session: SessionDep, _: CanReportes, scope: CampusScope,
    view: str = "estatus",
    status: str | None = "activo",
    term_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    campus_id: uuid.UUID | None = None,
    level: str | None = None,
    program_id: uuid.UUID | None = None,
    period_number: int | None = None,
    group_id: uuid.UUID | None = None,
) -> list[dict]:
    """Alumnos por estatus (activos por omisión), dados de baja en un rango de fechas
    o inscritos en un ciclo, filtrados por plantel, nivel, carrera, cuatrimestre y
    grupo. Una fila por alumno."""
    return await _matricula_rows(session, scope, view, status, term_id, date_from, date_to,
                                 campus_id, level, program_id, period_number, group_id)


@router.get("/matricula/{fmt}")
async def matricula_file(
    session: SessionDep, _: CanReportes, scope: CampusScope,
    fmt: str,
    view: str = "estatus",
    status: str | None = "activo",
    term_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    campus_id: uuid.UUID | None = None,
    level: str | None = None,
    program_id: uuid.UUID | None = None,
    period_number: int | None = None,
    group_id: uuid.UUID | None = None,
) -> Response:
    """El mismo reporte en Excel (`excel`) o PDF (`pdf`)."""
    _check_format(fmt)
    rows = await _matricula_rows(session, scope, view, status, term_id, date_from, date_to,
                                 campus_id, level, program_id, period_number, group_id)
    if view == "inscritos":
        term = await session.get(Term, term_id)
        title = f"Alumnos inscritos en el ciclo {term.name}" if term else "Alumnos inscritos"
    elif view == "bajas":
        rango = " ".join(
            p for p in (
                f"del {date_from.strftime('%d/%m/%Y')}" if date_from else "",
                f"al {date_to.strftime('%d/%m/%Y')}" if date_to else "",
            ) if p
        )
        title = f"Alumnos dados de baja {rango}".strip()
    else:
        label = "Baja" if status == "baja" else STATUS_LABELS.get(status or "", "")
        title = f"Alumnos con estatus «{label}»" if label else "Alumnos (todos los estatus)"
    levels = {lv.code: lv.name for lv in (await session.exec(select(EducationLevel))).all()}
    columns, shown = matricula_table(rows, view, levels)
    return await _export(session, fmt, title, f"{len(rows)} alumnos · generado el {_today()}",
                         columns, shown, f"matricula-{view}")


# --- Reprobados -----------------------------------------------------------------

@router.get("/reprobados")
async def reprobados(
    session: SessionDep, _: CanReportes, scope: CampusScope,
    term_id: uuid.UUID | None = None,
    only_pending: bool = False,
    level: str | None = None,
    program_id: uuid.UUID | None = None,
    period_number: int | None = None,
    group_id: uuid.UUID | None = None,
    plan_subject_id: uuid.UUID | None = None,
    teacher_id: uuid.UUID | None = None,
) -> dict:
    """Materias reprobadas (calificación final) por materia, grupo, carrera y profesor,
    de un ciclo o de todos, y el índice de reprobación de cada materia de grupo."""
    return await failed_report(
        session, scope, term_id=term_id, only_pending=only_pending, level=level,
        program_id=program_id, period_number=period_number, group_id=group_id,
        plan_subject_id=plan_subject_id, teacher_id=teacher_id,
    )


@router.get("/reprobados/{fmt}")
async def reprobados_file(
    session: SessionDep, _: CanReportes, scope: CampusScope,
    fmt: str,
    term_id: uuid.UUID | None = None,
    only_pending: bool = False,
    level: str | None = None,
    program_id: uuid.UUID | None = None,
    period_number: int | None = None,
    group_id: uuid.UUID | None = None,
    plan_subject_id: uuid.UUID | None = None,
    teacher_id: uuid.UUID | None = None,
) -> Response:
    """El reporte de reprobados en Excel (`excel`) o PDF (`pdf`)."""
    _check_format(fmt)
    data = await failed_report(
        session, scope, term_id=term_id, only_pending=only_pending, level=level,
        program_id=program_id, period_number=period_number, group_id=group_id,
        plan_subject_id=plan_subject_id, teacher_id=teacher_id,
    )
    rows = data["rows"]
    term = await session.get(Term, term_id) if term_id else None
    title = "Alumnos reprobados" + (f" · ciclo {term.name}" if term else " · todos los ciclos")
    if only_pending:
        title += " (pendientes de acreditar)"
    students = len({r["student_id"] for r in rows})
    subtitle = (f"{len(rows)} materias reprobadas · {students} alumnos · "
                f"generado el {_today()}")
    return await _export(session, fmt, title, subtitle, FAILED_COLUMNS, failed_table(rows),
                         "reprobados")


# --- Catálogo genérico (/reports/r/<id>) -------------------------------------------

async def _spec(session, user, report_id: str) -> ReportSpec:
    spec = REPORTS.get(report_id)
    if spec is None:
        raise HTTPException(status_code=404, detail="Ese reporte no existe")
    if spec.permission:
        permissions, _, _ = await access_of(session, user)
        if spec.permission not in permissions:
            raise HTTPException(status_code=403, detail="Tu rol no incluye este reporte")
    return spec


async def _run(session, scope, spec: ReportSpec, request: Request, term_id, date_from, date_to,
               group_id, threshold):
    if threshold is None:
        threshold = spec.threshold_default
    result = await spec.build(session, scope, ReportQuery(
        term_id=term_id, date_from=date_from, date_to=date_to, group_id=group_id,
        threshold=threshold))
    columns = result.columns if result.columns is not None else spec.columns
    # f.<column>=<value>: the same filters the screen offers (by shown value)
    wanted = {k[2:]: v for k, v in request.query_params.items() if k.startswith("f.") and v}
    rows = [r for r in result.rows
            if all(str(r.get(k, "")) == v for k, v in wanted.items())]
    return columns, rows, result.subtitle


@router.get("/r/{report_id}")
async def catalog_report(
    session: SessionDep, current_user: CanReportes, scope: CampusScope, request: Request,
    report_id: str,
    term_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    group_id: uuid.UUID | None = None,
    threshold: float | None = None,
) -> dict:
    """Un reporte del catálogo: sus columnas, sus filas y lo que pide (ciclo, fechas,
    grupo o mínimo)."""
    spec = await _spec(session, current_user, report_id)
    columns, rows, subtitle = await _run(session, scope, spec, request, term_id, date_from,
                                         date_to, group_id, threshold)
    return {
        "id": spec.id, "title": spec.title, "subtitle": subtitle,
        "params": list(spec.params), "threshold_label": spec.threshold_label,
        "threshold_default": spec.threshold_default, "count_label": spec.count_label,
        "columns": [c.public() for c in columns], "rows": rows,
    }


@router.get("/r/{report_id}/{fmt}")
async def catalog_report_file(
    session: SessionDep, current_user: CanReportes, scope: CampusScope, request: Request,
    report_id: str, fmt: str,
    term_id: uuid.UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    group_id: uuid.UUID | None = None,
    threshold: float | None = None,
) -> Response:
    """El reporte del catálogo en Excel (`excel`) o PDF (`pdf`)."""
    _check_format(fmt)
    spec = await _spec(session, current_user, report_id)
    columns, rows, subtitle = await _run(session, scope, spec, request, term_id, date_from,
                                         date_to, group_id, threshold)
    parts = []
    if term_id and (term := await session.get(Term, term_id)):
        parts.append(f"Ciclo {term.name}")
    if date_from or date_to:
        parts.append(" ".join(p for p in (
            f"del {date_from.strftime('%d/%m/%Y')}" if date_from else "",
            f"al {date_to.strftime('%d/%m/%Y')}" if date_to else "") if p))
    if subtitle:
        parts.append(subtitle)
    parts.append(f"{len(rows)} {spec.count_label} · generado el {_today()}")
    return await _export(session, fmt, spec.title, " · ".join(parts), columns, rows, spec.id)
