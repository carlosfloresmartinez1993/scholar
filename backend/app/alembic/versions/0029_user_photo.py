"""fotografía del usuario (profesores y personal)

Revision ID: 0029
Revises: 0028
Create Date: 2026-12-12 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0029'
down_revision: Union[str, Sequence[str], None] = '0028'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('photo_path', sa.String(length=500), nullable=True))


def downgrade() -> None:
    op.drop_column('users', 'photo_path')
