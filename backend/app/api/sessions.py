from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.assessment.grader import accuracy, rate
from app.database.session import get_db
from app.models.session import TrainingSession
from app.schemas.session import SessionIn, SessionOut

router = APIRouter(prefix="/api")


@router.get("/health")
async def health():
    return {"status": "ok"}


@router.post("/sessions", response_model=SessionOut, status_code=201)
async def create_session(payload: SessionIn, db: AsyncSession = Depends(get_db)):
    acc = accuracy(payload.shots, payload.hits)
    row = TrainingSession(
        **payload.model_dump(),
        accuracy=acc,
        rating=rate(payload.mode, acc, payload.score, payload.details),
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.get("/sessions", response_model=list[SessionOut])
async def list_sessions(
    limit: int = Query(50, ge=1, le=200),
    soldier: str | None = None,
    mode: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    q = select(TrainingSession).order_by(TrainingSession.created_at.desc()).limit(limit)
    if soldier:
        q = q.where(TrainingSession.soldier.ilike(f"%{soldier}%"))
    if mode:
        q = q.where(TrainingSession.mode == mode)
    return (await db.execute(q)).scalars().all()


@router.get("/leaderboard", response_model=list[SessionOut])
async def leaderboard(
    mode: str = "test", limit: int = Query(5, ge=1, le=50), db: AsyncSession = Depends(get_db)
):
    q = (
        select(TrainingSession)
        .where(TrainingSession.mode == mode)
        .order_by(TrainingSession.score.desc())
        .limit(limit)
    )
    return (await db.execute(q)).scalars().all()


@router.get("/soldiers/{name}/summary")
async def soldier_summary(name: str, db: AsyncSession = Depends(get_db)):
    q = select(
        func.count(TrainingSession.id),
        func.avg(TrainingSession.accuracy),
        func.max(TrainingSession.score),
    ).where(TrainingSession.soldier == name)
    n, avg, best = (await db.execute(q)).one()
    return {"soldier": name, "sessions": n, "avg_accuracy": round(avg or 0, 1), "best_score": best or 0}
