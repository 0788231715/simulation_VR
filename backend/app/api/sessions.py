from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.assessment.grader import accuracy, rate
from app.auth.deps import current_user, own_trainee
from app.database.session import get_db
from app.models.platform import User
from app.models.session import TrainingSession
from app.schemas.session import SessionIn, SessionOut

router = APIRouter(prefix="/api")


@router.get("/health")
async def health():
    return {"status": "ok"}


@router.post("/sessions", response_model=SessionOut, status_code=201)
async def create_session(payload: SessionIn, db: AsyncSession = Depends(get_db)):
    """Posted by the trainer (no login). If the name matches a trainee record, the result is linked to that trainee
    and to the open exercise they are assigned to."""
    from app.api.platform import open_exercise_for, trainee_by_name

    acc = accuracy(payload.shots, payload.hits)
    trainee = await trainee_by_name(db, payload.soldier)
    exercise = await open_exercise_for(db, payload.soldier) if trainee else None
    row = TrainingSession(
        **payload.model_dump(),
        accuracy=acc,
        rating=rate(payload.mode, acc, payload.score, payload.details),
        trainee_id=trainee.id if trainee else None,
        exercise_id=exercise.id if exercise else None,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.get("/sessions", response_model=list[SessionOut])
async def list_sessions(
    limit: int = Query(50, ge=1, le=500),
    soldier: str | None = None,
    mode: str | None = None,
    trainee_id: int | None = None,
    exercise_id: int | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    """Instructors see every result; a trainee sees only their own."""
    q = select(TrainingSession).order_by(TrainingSession.created_at.desc()).limit(limit)
    if user.role != "instructor":
        t = await own_trainee(user, db)
        if not t:
            return []
        q = q.where(TrainingSession.trainee_id == t.id)
    if soldier:
        q = q.where(TrainingSession.soldier.ilike(f"%{soldier}%"))
    if mode:
        q = q.where(TrainingSession.mode == mode)
    if trainee_id is not None:
        q = q.where(TrainingSession.trainee_id == trainee_id)
    if exercise_id is not None:
        q = q.where(TrainingSession.exercise_id == exercise_id)
    return (await db.execute(q)).scalars().all()


@router.get("/leaderboard", response_model=list[SessionOut])
async def leaderboard(
    mode: str = "test", limit: int = Query(5, ge=1, le=50), db: AsyncSession = Depends(get_db)
):
    """Public: the trainer shows the top scores on its in-scene board."""
    q = (
        select(TrainingSession)
        .where(TrainingSession.mode == mode)
        .order_by(TrainingSession.score.desc())
        .limit(limit)
    )
    return (await db.execute(q)).scalars().all()


@router.get("/soldiers/{name}/summary")
async def soldier_summary(name: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if user.role != "instructor":
        t = await own_trainee(user, db)
        if not t or t.name.lower() != name.lower():
            raise HTTPException(403, "You can only see your own results.")
    q = select(
        func.count(TrainingSession.id),
        func.avg(TrainingSession.accuracy),
        func.max(TrainingSession.score),
    ).where(TrainingSession.soldier == name)
    n, avg, best = (await db.execute(q)).one()
    return {"soldier": name, "sessions": n, "avg_accuracy": round(avg or 0, 1), "best_score": best or 0}
