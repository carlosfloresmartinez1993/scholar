"""firmantes de cada plantel

Who signs the plantel's documents (director, jefe de Servicios Escolares…); those
marked «firma constancias» sign the constancia de estudios.

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-04 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0027'
down_revision: Union[str, Sequence[str], None] = '0026'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'campus_signers',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('campus_id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('position', sa.String(length=128), nullable=False),
        sa.Column('signs_constancias', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('sort_order', sa.Integer(), nullable=False, server_default='0'),
        sa.ForeignKeyConstraint(['campus_id'], ['campuses.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_campus_signers_campus_id', 'campus_signers', ['campus_id'])


def downgrade() -> None:
    op.drop_index('ix_campus_signers_campus_id', table_name='campus_signers')
    op.drop_table('campus_signers')
