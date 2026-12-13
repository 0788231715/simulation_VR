"""Login, logout, current user, password change."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import COOKIE, current_user
from app.auth.security import hash_password, lockout, new_token, password_problem, token_hash, verify_password
from app.config import settings
from app.database.session import get_db
from app.models.platform import AuthToken, User
from app.schemas.platform import LoginIn, PasswordChange, UserOut

router = APIRouter(prefix="/api/auth", tags=["auth"])
# Compared against when the username does not exist, so both cases take the same time
_DUMMY = hash_password("timing-equaliser-not-a-password")


@router.post("/login", response_model=UserOut)
async def login(body: LoginIn, response: Response, db: AsyncSession = Depends(get_db)):
    key = body.username.lower()
    if lockout.blocked(key):
        raise HTTPException(429, "Too many failed attempts. Wait 5 minutes and try again.")
    user = (await db.execute(select(User).where(User.username == body.username))).scalar_one_or_none()
    ok = verify_password(body.password, user.password_hash if user else _DUMMY)
    if not (user and ok and user.active):
        lockout.fail(key)
        raise HTTPException(401, "Wrong username or password.")
    lockout.clear(key)
    now = datetime.now(timezone.utc)
    await db.execute(delete(AuthToken).where(AuthToken.expires_at < now))   # tidy expired sessions
    token, h = new_token()
    db.add(AuthToken(token_hash=h, user_id=user.id, expires_at=now + timedelta(hours=settings.session_hours)))
    await db.commit()
    response.set_cookie(COOKIE, token, max_age=settings.session_hours * 3600, httponly=True, samesite="strict",
                        secure=settings.cookie_secure, path="/")
    return user


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    t = request.cookies.get(COOKIE)
    if t:
        await db.execute(delete(AuthToken).where(AuthToken.token_hash == token_hash(t)))
        await db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(current_user)):
    return user


@router.post("/password", status_code=204)
async def change_password(body: PasswordChange, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not verify_password(body.old_password, user.password_hash):
        raise HTTPException(400, "The current password is wrong.")
    if p := password_problem(body.new_password):
        raise HTTPException(400, p)
    user.password_hash = hash_password(body.new_password)
    await db.execute(delete(AuthToken).where(AuthToken.user_id == user.id))   # log out other devices
    await db.commit()
