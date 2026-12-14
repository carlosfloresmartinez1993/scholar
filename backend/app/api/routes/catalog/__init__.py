"""Catalog routes: institution, campuses, programs, RVOE, plan versions, subjects (+seriación, evaluation schemes), terms and groups"""
from fastapi import APIRouter

from app.api.routes.catalog import campuses, programs, plans, terms, groups
from app.api.routes.catalog.common import get_default_institution  # noqa: F401  (los usan otras rutas)

router = APIRouter(prefix="/catalog", tags=["catalog"])
router.include_router(campuses.router)
router.include_router(programs.router)
router.include_router(plans.router)
router.include_router(terms.router)
router.include_router(groups.router)
