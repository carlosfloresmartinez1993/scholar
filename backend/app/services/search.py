"""Student search shared by every list: each word typed must match the name,
surnames, CURP, matrícula or número de control — in any order, so «Pérez Ana»
finds «Ana Pérez López»."""
from sqlalchemy import and_, or_

from app.models import Student


def student_search_clause(q: str | None):
    """None when there is nothing to search for."""
    words = (q or "").split()
    if not words:
        return None
    return and_(*[
        or_(
            Student.full_name.ilike(f"%{w}%"),  # type: ignore[attr-defined]
            Student.curp.like(f"%{w.upper()}%"),  # type: ignore[attr-defined]
            Student.enrollment_number.like(f"%{w.upper()}%"),  # type: ignore[attr-defined]
            Student.control_number.ilike(f"%{w}%"),  # type: ignore[union-attr]
        )
        for w in words
    ])
