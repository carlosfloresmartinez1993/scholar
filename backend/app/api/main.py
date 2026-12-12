from fastapi import APIRouter

from app.api.routes import (
    alumni,
    attendance,
    audit,
    auth,
    catalog,
    dashboard,
    documents,
    grades,
    health,
    integration,
    portal,
    reports,
    roles,
    students,
    teachers,
    treasury,
    users,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(roles.router)
api_router.include_router(catalog.router)
api_router.include_router(dashboard.router)
api_router.include_router(students.router)
api_router.include_router(teachers.router)
api_router.include_router(alumni.router)
api_router.include_router(grades.router)
api_router.include_router(attendance.router)
api_router.include_router(documents.router)
api_router.include_router(treasury.router)
api_router.include_router(integration.router)
api_router.include_router(portal.router)
api_router.include_router(audit.router)
api_router.include_router(reports.router)
