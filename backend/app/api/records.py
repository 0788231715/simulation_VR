"""Endpoints for every declared resource (/api/r/<name>) and the metadata the dashboard builds its views from."""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

import app.api.training  # noqa: F401  (registers the training resources)
import app.api.personnel  # noqa: F401  (registers the personnel resources)
import app.api.logistics  # noqa: F401  (registers the logistics resources)
import app.api.support  # noqa: F401  (registers the engineering, medical and emergency resources)
import app.api.humanitarian  # noqa: F401  (registers the humanitarian resources)
from app.auth.deps import current_user
from app.database.session import get_db
from app.models.platform import User
from app.services.permissions import grants
from app.services.resources import REGISTRY, meta, mount

router = APIRouter(prefix="/api")
for _r in REGISTRY.values():
    mount(router, _r)


@router.get("/meta/resources", tags=["records"])
async def resources_meta(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """The record types this account may read, with their fields and what it may do with them."""
    perms = await grants(db, user)
    return [meta(r, perms) for r in REGISTRY.values() if r.read in perms]
