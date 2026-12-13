"""Instructor platform: accounts, trainees, exercises, equipment records, reports."""
import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user, instructor, own_trainee
from app.auth.security import hash_password, password_problem
from app.database.session import get_db
from app.models.platform import Assignment, AuthToken, EquipmentItem, Exercise, Inspection, MaintenanceRecord, Trainee, User
from app.models.session import TrainingSession
from app.schemas.platform import (AssignIn, ExerciseIn, ExerciseOut, ExercisePatch, InspectionIn, InspectionOut, ItemIn,
                                  ItemOut, ItemPatch, MaintenanceIn, MaintenanceOut, TraineeIn, TraineeOut,
                                  TraineePatch, TrainerExercise, UserIn, UserOut, UserPatch)
from app.schemas.session import SessionOut

router = APIRouter(prefix="/api", tags=["platform"])


async def _commit(db: AsyncSession, what: str):
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, f"{what} already exists.")


async def _get(db, model, id_, what):
    row = await db.get(model, id_)
    if not row:
        raise HTTPException(404, f"{what} not found.")
    return row


def _patch(row, body):
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(row, k, v)


# ---- accounts (instructors manage them) ------------------------------------------------------------
@router.get("/users", response_model=list[UserOut])
async def list_users(_: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(User).order_by(User.role, User.username))).scalars().all()


@router.post("/users", response_model=UserOut, status_code=201)
async def create_user(body: UserIn, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    if p := password_problem(body.password):
        raise HTTPException(400, p)
    trainee = None
    if body.trainee_id is not None:
        if body.role != "trainee":
            raise HTTPException(400, "Only trainee accounts link to a trainee record.")
        trainee = await _get(db, Trainee, body.trainee_id, "Trainee")
        if trainee.user_id:
            raise HTTPException(409, "That trainee already has an account.")
    user = User(username=body.username, display_name=body.display_name, role=body.role, password_hash=hash_password(body.password), active=True)
    db.add(user)
    await _commit(db, "An account with that username")
    if trainee:
        trainee.user_id = user.id
        await db.commit()
    await db.refresh(user)
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(user_id: int, body: UserPatch, me: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    user = await _get(db, User, user_id, "Account")
    if body.active is False and user.id == me.id:
        raise HTTPException(400, "You cannot deactivate your own account.")
    if body.password is not None:
        if p := password_problem(body.password):
            raise HTTPException(400, p)
        user.password_hash = hash_password(body.password)
    if body.display_name is not None:
        user.display_name = body.display_name
    if body.active is not None:
        user.active = body.active
    if body.password is not None or body.active is False:
        await db.execute(delete(AuthToken).where(AuthToken.user_id == user.id))
    await db.commit()
    await db.refresh(user)
    return user


async def _name_free(db: AsyncSession, name: str, except_id: int | None = None):
    """Trainee names are matched to the name typed in the trainer without regard to case, so they must be unique that way."""
    q = select(Trainee.id).where(func.lower(Trainee.name) == name.strip().lower())
    if except_id is not None:
        q = q.where(Trainee.id != except_id)
    if (await db.execute(q)).first():
        raise HTTPException(409, "A trainee with that name already exists.")


# ---- trainees ----------------------------------------------------------------------------------------
@router.get("/trainees", response_model=list[TraineeOut])
async def list_trainees(_: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Trainee).order_by(Trainee.group, Trainee.name))).scalars().all()


@router.post("/trainees", response_model=TraineeOut, status_code=201)
async def create_trainee(body: TraineeIn, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    await _name_free(db, body.name)
    t = Trainee(**body.model_dump(), active=True)
    db.add(t)
    await _commit(db, "A trainee with that name")
    await db.refresh(t)
    return t


@router.patch("/trainees/{trainee_id}", response_model=TraineeOut)
async def update_trainee(trainee_id: int, body: TraineePatch, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    t = await _get(db, Trainee, trainee_id, "Trainee")
    if body.name is not None:
        await _name_free(db, body.name, t.id)
    _patch(t, body)
    await _commit(db, "A trainee with that name")
    await db.refresh(t)
    return t


@router.get("/trainees/{trainee_id}/summary")
async def trainee_summary(trainee_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    t = await _get(db, Trainee, trainee_id, "Trainee")
    if user.role != "instructor" and t.user_id != user.id:
        raise HTTPException(403, "You can only see your own results.")
    rows = (await db.execute(select(TrainingSession.mode, func.count(), func.avg(TrainingSession.accuracy), func.max(TrainingSession.score))
                             .where(TrainingSession.trainee_id == t.id).group_by(TrainingSession.mode))).all()
    return {"trainee": TraineeOut.model_validate(t).model_dump(mode="json"),
            "by_mode": [{"mode": m, "sessions": n, "avg_accuracy": round(a or 0, 1), "best_score": b or 0} for m, n, a, b in rows]}


# ---- exercises ---------------------------------------------------------------------------------------
@router.get("/exercises", response_model=list[ExerciseOut])
async def list_exercises(_: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Exercise).order_by(Exercise.created_at.desc()))).scalars().all()


@router.post("/exercises", response_model=ExerciseOut, status_code=201)
async def create_exercise(body: ExerciseIn, me: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    e = Exercise(**body.model_dump(), created_by=me.id)
    db.add(e)
    await db.commit()
    await db.refresh(e)
    return e


@router.patch("/exercises/{exercise_id}", response_model=ExerciseOut)
async def update_exercise(exercise_id: int, body: ExercisePatch, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    e = await _get(db, Exercise, exercise_id, "Exercise")
    _patch(e, body)
    await db.commit()
    await db.refresh(e)
    return e


@router.post("/exercises/{exercise_id}/assign", status_code=204)
async def assign(exercise_id: int, body: AssignIn, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    await _get(db, Exercise, exercise_id, "Exercise")
    have = set((await db.execute(select(Assignment.trainee_id).where(Assignment.exercise_id == exercise_id))).scalars())
    known = set((await db.execute(select(Trainee.id).where(Trainee.id.in_(body.trainee_ids)))).scalars())
    if missing := set(body.trainee_ids) - known:
        raise HTTPException(404, f"Unknown trainee ids: {sorted(missing)}")
    for tid in set(body.trainee_ids) - have:
        db.add(Assignment(exercise_id=exercise_id, trainee_id=tid))
    await db.commit()


@router.delete("/exercises/{exercise_id}/assign/{trainee_id}", status_code=204)
async def unassign(exercise_id: int, trainee_id: int, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(Assignment).where(Assignment.exercise_id == exercise_id, Assignment.trainee_id == trainee_id))
    await db.commit()


@router.get("/exercises/{exercise_id}/participation")
async def participation(exercise_id: int, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    """Assigned trainees and what they have done in this exercise so far (refresh for a live view)."""
    e = await _get(db, Exercise, exercise_id, "Exercise")
    trainees = (await db.execute(select(Trainee).join(Assignment, Assignment.trainee_id == Trainee.id)
                                 .where(Assignment.exercise_id == exercise_id).order_by(Trainee.name))).scalars().all()
    sessions = (await db.execute(select(TrainingSession).where(TrainingSession.exercise_id == exercise_id)
                                 .order_by(TrainingSession.created_at))).scalars().all()
    out = []
    for t in trainees:
        mine = [s for s in sessions if s.trainee_id == t.id]
        done = sorted({s.mode for s in mine})
        out.append({"trainee_id": t.id, "name": t.name, "group": t.group, "sessions": len(mine), "modes_done": done,
                    "modes_missing": [a for a in e.activities if a not in done and a in ("test", "fibua")],
                    "best_score": max((s.score for s in mine), default=None),
                    "last": SessionOut.model_validate(mine[-1]).model_dump(mode="json") if mine else None})
    return {"exercise": ExerciseOut.model_validate(e).model_dump(mode="json"), "trainees": out}


@router.get("/exercises/active", response_model=TrainerExercise | None)
async def active_exercise(soldier: str = Query(min_length=1, max_length=40), db: AsyncSession = Depends(get_db)):
    """Used by the trainer (no login): the open exercise this trainee name is assigned to, if any."""
    return await open_exercise_for(db, soldier)


async def trainee_by_name(db: AsyncSession, name: str) -> Trainee | None:
    return (await db.execute(select(Trainee).where(func.lower(Trainee.name) == name.strip().lower(), Trainee.active.is_(True)))).scalar_one_or_none()


async def open_exercise_for(db: AsyncSession, name: str) -> Exercise | None:
    t = await trainee_by_name(db, name)
    if not t:
        return None
    return (await db.execute(select(Exercise).join(Assignment, Assignment.exercise_id == Exercise.id)
                             .where(Assignment.trainee_id == t.id, Exercise.status == "open")
                             .order_by(Exercise.created_at.desc()).limit(1))).scalar_one_or_none()


# ---- equipment records ---------------------------------------------------------------------------------
@router.get("/equipment", response_model=list[ItemOut])
async def list_items(_: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(EquipmentItem).order_by(EquipmentItem.kind, EquipmentItem.label))).scalars().all()


@router.post("/equipment", response_model=ItemOut, status_code=201)
async def create_item(body: ItemIn, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    i = EquipmentItem(**body.model_dump())
    db.add(i)
    await _commit(db, "An item with that inventory number")
    await db.refresh(i)
    return i


@router.patch("/equipment/{item_id}", response_model=ItemOut)
async def update_item(item_id: int, body: ItemPatch, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    i = await _get(db, EquipmentItem, item_id, "Item")
    _patch(i, body)
    await db.commit()
    await db.refresh(i)
    return i


@router.get("/equipment/{item_id}/inspections", response_model=list[InspectionOut])
async def list_inspections(item_id: int, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Inspection).where(Inspection.item_id == item_id).order_by(Inspection.created_at.desc()))).scalars().all()


@router.post("/equipment/{item_id}/inspections", response_model=InspectionOut, status_code=201)
async def add_inspection(item_id: int, body: InspectionIn, me: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    await _get(db, EquipmentItem, item_id, "Item")
    row = Inspection(item_id=item_id, inspector_id=me.id, result=body.result, checklist=[c.model_dump() for c in body.checklist], notes=body.notes)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.get("/equipment/{item_id}/maintenance", response_model=list[MaintenanceOut])
async def list_maintenance(item_id: int, _: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(MaintenanceRecord).where(MaintenanceRecord.item_id == item_id).order_by(MaintenanceRecord.created_at.desc()))).scalars().all()


@router.post("/equipment/{item_id}/maintenance", response_model=MaintenanceOut, status_code=201)
async def add_maintenance(item_id: int, body: MaintenanceIn, me: User = Depends(instructor), db: AsyncSession = Depends(get_db)):
    await _get(db, EquipmentItem, item_id, "Item")
    row = MaintenanceRecord(item_id=item_id, by_id=me.id, action=body.action)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


# ---- reports -------------------------------------------------------------------------------------------
def _cell(v):
    """CSV cell safe to open in a spreadsheet (no formula injection)."""
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") and not _number(s) else s


def _number(s: str) -> bool:
    try:
        float(s)
        return True
    except ValueError:
        return False


@router.get("/reports/sessions.csv")
async def sessions_csv(trainee_id: int | None = None, exercise_id: int | None = None, mode: str | None = None,
                       user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    q = select(TrainingSession).order_by(TrainingSession.created_at)
    if user.role != "instructor":
        t = await own_trainee(user, db)
        if not t:
            raise HTTPException(403, "Your account is not linked to a trainee record.")
        trainee_id = t.id
    if trainee_id is not None:
        q = q.where(TrainingSession.trainee_id == trainee_id)
    if exercise_id is not None:
        q = q.where(TrainingSession.exercise_id == exercise_id)
    if mode:
        q = q.where(TrainingSession.mode == mode)
    rows = (await db.execute(q)).scalars().all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["time_utc", "trainee", "weapon", "mode", "position", "score", "shots", "hits", "accuracy", "rating", "duration_s", "outcome", "exercise_id"])
    for s in rows:
        o = SessionOut.model_validate(s)
        w.writerow([_cell(x) for x in (o.created_at.isoformat(), s.soldier, s.weapon, s.mode, s.position, s.score, s.shots, s.hits,
                                         s.accuracy, s.rating, s.duration_s, (s.details or {}).get("outcome", ""), s.exercise_id)])
    name = "tacsim-results" + (f"-trainee{trainee_id}" if trainee_id else "") + (f"-exercise{exercise_id}" if exercise_id else "") + ".csv"
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})
