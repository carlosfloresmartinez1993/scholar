"""historial de estatus del alumno (bajas, reingresos, egresos)

Creates student_status_changes and fills it with the changes already written in
the bitácora (audit_logs, «status: X -> Y — motivo: …»), so no baja is lost.

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-13 12:00:00.000000

"""
import re
import uuid
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0030'
down_revision: Union[str, Sequence[str], None] = '0029'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STATUSES = {"activo", "baja_temporal", "baja_definitiva", "egresado"}
CHANGE = re.compile(r"status: (?:StudentStatus\.)?(\w+) -> (?:StudentStatus\.)?(\w+)")


def split_motivo(detail: str, to_status: str) -> tuple[str, str]:
    """(reason, detail) from the bitácora line."""
    parts = detail.split(" — motivo: ", 1)
    if len(parts) != 2:
        return "", ""
    motivo = parts[1].strip()
    if to_status == "activo" and motivo.startswith("reingreso"):
        where, _, note = motivo.partition(". ")
        return note.strip(), where.strip()
    return motivo, ""


def upgrade() -> None:
    op.create_table(
        'student_status_changes',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('student_id', sa.Uuid(), nullable=False),
        sa.Column('from_status', sa.String(length=32), nullable=False),
        sa.Column('to_status', sa.String(length=32), nullable=False),
        sa.Column('reason', sa.Text(), nullable=False, server_default=''),
        sa.Column('detail', sa.Text(), nullable=False, server_default=''),
        sa.Column('term_id', sa.Uuid(), nullable=True),
        sa.Column('changed_by', sa.String(length=255), nullable=False, server_default=''),
        sa.Column('changed_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['student_id'], ['students.id']),
        sa.ForeignKeyConstraint(['term_id'], ['terms.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_student_status_changes_student_id', 'student_status_changes', ['student_id'])
    op.create_index('ix_student_status_changes_to_status', 'student_status_changes', ['to_status'])
    op.create_index('ix_student_status_changes_term_id', 'student_status_changes', ['term_id'])
    op.create_index('ix_student_status_changes_changed_at', 'student_status_changes', ['changed_at'])

    bind = op.get_bind()
    students = {str(r[0]) for r in bind.execute(sa.text("SELECT id FROM students"))}
    terms = [(r[0], r[1], r[2]) for r in bind.execute(
        sa.text("SELECT id, start_date, end_date FROM terms ORDER BY start_date DESC"))]
    logs = bind.execute(sa.text(
        "SELECT entity_id, detail, actor, created_at FROM audit_logs "
        "WHERE action = 'student.updated' AND entity = 'student' ORDER BY created_at"
    )).all()
    table = sa.table(
        'student_status_changes',
        sa.column('id', sa.Uuid()), sa.column('student_id', sa.Uuid()),
        sa.column('from_status', sa.String()), sa.column('to_status', sa.String()),
        sa.column('reason', sa.Text()), sa.column('detail', sa.Text()),
        sa.column('term_id', sa.Uuid()), sa.column('changed_by', sa.String()),
        sa.column('changed_at', sa.DateTime()),
    )
    rows = []
    for entity_id, detail, actor, created_at in logs:
        m = CHANGE.search(detail or "")
        if not m or entity_id not in students:
            continue
        before, after = m.group(1), m.group(2)
        if before == after or before not in STATUSES or after not in STATUSES:
            continue
        reason, where = split_motivo(detail or "", after)
        day = created_at.date()
        term = next((t[0] for t in terms if t[1] <= day <= t[2]), None)
        rows.append({
            "id": uuid.uuid4(), "student_id": uuid.UUID(entity_id), "from_status": before,
            "to_status": after, "reason": reason, "detail": where, "term_id": term,
            "changed_by": actor or "", "changed_at": created_at,
        })
    if rows:
        op.bulk_insert(table, rows)


def downgrade() -> None:
    op.drop_index('ix_student_status_changes_changed_at', table_name='student_status_changes')
    op.drop_index('ix_student_status_changes_term_id', table_name='student_status_changes')
    op.drop_index('ix_student_status_changes_to_status', table_name='student_status_changes')
    op.drop_index('ix_student_status_changes_student_id', table_name='student_status_changes')
    op.drop_table('student_status_changes')
