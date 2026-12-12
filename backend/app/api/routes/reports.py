"""Reportes de servicios escolares (matrícula)."""
import uuid
from datetime import date

from fastapi import APIRouter
from fastapi.responses import Response
from sqlmodel import select

from app.api.deps import CampusScope, CanReportes, SessionDep, ensure_in_scope
from app.models import EducationLevel, Term
from app.services.enrollment_report import STATUS_LABELS, matricula_report, matricula_xlsx

router = APIRouter(prefix="/reports", tags=["reports"])


async def _rows(session, scope, view, status, term_id, date_from, date_to, campus_id, level,
                program_id, period_number, group_id):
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
    return await _rows(session, scope, view, status, term_id, date_from, date_to, campus_id,
                       level, program_id, period_number, group_id)


@router.get("/matricula/excel")
async def matricula_excel(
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
) -> Response:
    """El mismo reporte en Excel."""
    rows = await _rows(session, scope, view, status, term_id, date_from, date_to, campus_id,
                       level, program_id, period_number, group_id)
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
        label = STATUS_LABELS.get(status or "", "")
        title = f"Alumnos con estatus «{label}»" if label else "Alumnos (todos los estatus)"
    levels = {lv.code: lv.name for lv in (await session.exec(select(EducationLevel))).all()}
    content = matricula_xlsx(rows, view, title, levels)
    return Response(
        content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="matricula.xlsx"'},
    )
