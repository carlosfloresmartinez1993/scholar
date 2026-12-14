"""Alumnos: materias inscritas, horario del calendario y exportación SEP."""
import csv
import io
import uuid

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from sqlmodel import select

from app.api.deps import (
    CanReportes,
    CanStudentsRead,
    SessionDep,
)

from app.models import (
    Group,
    GroupEnrollment,
    PlanVersion,
    Program,
    Rvoe,
    Student,
    SubjectEnrollment,
    SubjectEnrollmentPublic,
    Term,
)
from app.services.academics import internal_group_clause
from app.api.routes.students.common import schedule_payload

router = APIRouter()


@router.get("/{student_id}/subject-enrollments")
async def list_subject_enrollments(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> list[SubjectEnrollmentPublic]:
    return (
        await session.exec(
            select(SubjectEnrollment).where(SubjectEnrollment.student_id == student_id)
        )
    ).all()



@router.get("/{student_id}/calendar")
async def student_calendar(
    session: SessionDep, _: CanStudentsRead, student_id: uuid.UUID
) -> dict:
    if await session.get(Student, student_id) is None:
        raise HTTPException(status_code=404, detail="Alumno no encontrado")
    return await schedule_payload(session, student_id)


# --- SEP export (RT-10) --------------------------------------------------------------

@router.get("/exports/sep")
async def sep_export(
    session: SessionDep, _: CanReportes, term_id: uuid.UUID
) -> StreamingResponse:
    """CSV of enrolled/re-enrolled students by program and plan for a term."""
    term = await session.get(Term, term_id)
    if term is None:
        raise HTTPException(status_code=404, detail="Ciclo no encontrado")
    result = await session.exec(
        select(Student, GroupEnrollment, Group, PlanVersion, Rvoe, Program)
        .join(GroupEnrollment, GroupEnrollment.student_id == Student.id)
        .join(Group, Group.id == GroupEnrollment.group_id)
        .join(PlanVersion, PlanVersion.id == Group.plan_version_id)
        .join(Rvoe, Rvoe.id == PlanVersion.rvoe_id)
        .join(Program, Program.id == Rvoe.program_id)
        .where(Group.term_id == term_id, ~internal_group_clause())
        .order_by(Program.name, Student.full_name)
    )
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        ["CURP", "Matricula", "Nombre", "Programa", "Nivel", "RVOE", "Modalidad",
         "PlanVersion", "Grupo", "TipoInscripcion", "Ciclo"]
    )
    for student, enrollment, group, plan, rvoe, program in result.all():
        writer.writerow(
            [student.curp, student.enrollment_number, student.full_name, program.name,
             program.level, rvoe.agreement_number, rvoe.modality, plan.version_label,
             group.code, enrollment.kind, term.name]
        )
    buffer.seek(0)
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="sep_{term.name}.csv"'},
    )
