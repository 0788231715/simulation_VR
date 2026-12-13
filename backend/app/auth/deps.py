"""Who is calling: the login cookie (dashboard) or an Authorization: Bearer token (scripts)."""
from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import token_hash
from app.database.session import get_db
from app.models.platform import AuthToken, Trainee, User

COOKIE = "tacsim_session"


def _token(request: Request) -> str | None:
    h = request.headers.get("authorization", "")
    if h.lower().startswith("bearer "):
        return h[7:].strip() or None
    return request.cookies.get(COOKIE)


def aware(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


async def optional_user(request: Request, db: AsyncSession = Depends(get_db)) -> User | None:
    t = _token(request)
    if not t:
        return None
    row = await db.get(AuthToken, token_hash(t))
    if not row or aware(row.expires_at) <= datetime.now(timezone.utc):
        return None
    user = await db.get(User, row.user_id)
    return user if user and user.active else None


async def current_user(user: User | None = Depends(optional_user)) -> User:
    if not user:
        raise HTTPException(401, "Log in first.")
    return user


async def instructor(user: User = Depends(current_user)) -> User:
    if user.role != "instructor":
        raise HTTPException(403, "Instructors only.")
    return user


async def own_trainee(user: User, db: AsyncSession) -> Trainee | None:
    """The trainee record linked to a trainee account (None for instructors or unlinked accounts)."""
    if user.role != "trainee":
        return None
    return (await db.execute(select(Trainee).where(Trainee.user_id == user.id))).scalar_one_or_none()
