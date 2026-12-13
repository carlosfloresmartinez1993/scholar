"""cupo del grupo y generación del alumno

groups.capacity: optional cupo. students.generation_term_id: the ciclo the student
entered, filled for the existing ones with the ciclo of their earliest plan
enrollment (or, lacking one, of their earliest group).

Revision ID: 0031
Revises: 0030
Create Date: 2026-12-13 15:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0031'
down_revision: Union[str, Sequence[str], None] = '0030'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('groups', sa.Column('capacity', sa.Integer(), nullable=True))
    op.add_column('students', sa.Column('generation_term_id', sa.Uuid(), nullable=True))
    op.create_foreign_key('fk_students_generation_term', 'students', 'terms',
                          ['generation_term_id'], ['id'])

    bind = op.get_bind()
    first: dict = {}
    for student_id, term_id in bind.execute(sa.text(
        "SELECT spe.student_id, spe.start_term_id FROM student_plan_enrollments spe "
        "JOIN terms t ON t.id = spe.start_term_id ORDER BY t.start_date"
    )):
        first.setdefault(student_id, term_id)
    for student_id, term_id in bind.execute(sa.text(
        "SELECT ge.student_id, g.term_id FROM group_enrollments ge "
        "JOIN groups g ON g.id = ge.group_id JOIN terms t ON t.id = g.term_id "
        "ORDER BY t.start_date"
    )):
        first.setdefault(student_id, term_id)
    for student_id, term_id in first.items():
        bind.execute(
            sa.text("UPDATE students SET generation_term_id = :t WHERE id = :s"),
            {"t": term_id, "s": student_id},
        )


def downgrade() -> None:
    op.drop_constraint('fk_students_generation_term', 'students', type_='foreignkey')
    op.drop_column('students', 'generation_term_id')
    op.drop_column('groups', 'capacity')
