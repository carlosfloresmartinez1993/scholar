"""número de control del alumno

The institution's own number for the student, apart from the matrícula Scholar
assigns. Optional; unique per institution when given.

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-12 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0028'
down_revision: Union[str, Sequence[str], None] = '0027'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('students', sa.Column('control_number', sa.String(length=32), nullable=True))
    op.create_unique_constraint(
        'uq_student_control_number', 'students', ['institution_id', 'control_number']
    )


def downgrade() -> None:
    op.drop_constraint('uq_student_control_number', 'students', type_='unique')
    op.drop_column('students', 'control_number')
