"""Students: registry by CURP (RT-09), plan enrollment (fixes the RVOE, RF-C04), group/subject enrollment with seriación (RF-C07) and RVOE blocking (RT-03), and the SEP statistics export (RT-10)"""
from fastapi import APIRouter

from app.api.routes.students import records, profile, enrollments, status, kardex, intake, exports
from app.api.routes.students.common import _student_and_group, _student_in_scope, schedule_payload  # noqa: F401  (los usan otras rutas)

# the prefix goes on each part: the list of students lives at "" (= /students)
router = APIRouter()
router.include_router(records.router, prefix="/students", tags=["students"])
router.include_router(profile.router, prefix="/students", tags=["students"])
router.include_router(enrollments.router, prefix="/students", tags=["students"])
router.include_router(status.router, prefix="/students", tags=["students"])
router.include_router(kardex.router, prefix="/students", tags=["students"])
router.include_router(intake.router, prefix="/students", tags=["students"])
router.include_router(exports.router, prefix="/students", tags=["students"])
