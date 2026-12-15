"""Instructor platform: accounts, trainees, exercises, equipment records, reports."""
import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user, own_trainee
from app.auth.security import hash_password, password_problem
from app.database.session import get_db
from app.models.foundation import Department, Role, RolePermission
from app.models.platform import Assignment, AuthToken, EquipmentItem, Exercise, Inspection, MaintenanceRecord, Trainee, User
from app.models.session import TrainingSession
from app.schemas.platform import (AssignIn, ExerciseIn, ExerciseOut, ExercisePatch, InspectionIn, InspectionOut, ItemIn,
                                  ItemOut, ItemPatch, MaintenanceIn, MaintenanceOut, TraineeIn, TraineeOut,
                                  TraineePatch, TrainerExercise, UserIn, UserOut, UserPatch)
from app.schemas.session import SessionOut
from app.services import audit
from app.services.permissions import Access, access, covers, grants, require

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


async def _department(db: AsyncSession, dept_id: int | None):
    if dept_id is not None and not await db.get(Department, dept_id):
        raise HTTPException(404, "Department not found.")


async def _role_grants(db: AsyncSession, key: str) -> dict[str, str]:
    if not await db.get(Role, key):
        raise HTTPException(400, f"Unknown role: {key}")
    return {p: s for p, s in (await db.execute(select(RolePermission.permission, RolePermission.scope)
                                               .where(RolePermission.role_key == key))).all()}


async def _results_access(db: AsyncSession, user: User, trainee: Trainee | None) -> bool:
    """May this user see that trainee's results? Their own always; others with results.read_all in scope."""
    if trainee is not None and trainee.user_id == user.id:
        return True
    a = await access(db, user, "results.read_all")
    return a is not None and (trainee is None and a.depts is None or trainee is not None and a.allows(trainee.department_id))


async def scoped_trainee_ids(db: AsyncSession, a: Access):
    """None when every trainee is in scope, otherwise a subquery of the trainee ids in the caller's departments."""
    return None if a.depts is None else select(Trainee.id).where(Trainee.department_id.in_(a.depts))


# ---- accounts (instructors manage them) ------------------------------------------------------------
@router.get("/users", response_model=list[UserOut])
async def list_users(_: Access = Depends(require("users.manage")), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(User).order_by(User.role, User.username))).scalars().all()


@router.post("/users", response_model=UserOut, status_code=201)
async def create_user(body: UserIn, a: Access = Depends(require("users.manage")), db: AsyncSession = Depends(get_db)):
    if p := password_problem(body.password):
        raise HTTPException(400, p)
    if not covers(await grants(db, a.user), await _role_grants(db, body.role)):
        raise HTTPException(403, "You cannot create an account with more rights than your own.")
    await _department(db, body.department_id)
    trainee = None
    if body.trainee_id is not None:
        if body.role != "trainee":
            raise HTTPException(400, "Only trainee accounts link to a trainee record.")
        trainee = await _get(db, Trainee, body.trainee_id, "Trainee")
        if trainee.user_id:
            raise HTTPException(409, "That trainee already has an account.")
    user = User(username=body.username, display_name=body.display_name, role=body.role, department_id=body.department_id,
                password_hash=hash_password(body.password), active=True)
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "An account with that username already exists.")
    if trainee:
        trainee.user_id = user.id
    audit.record(db, "user.created", actor=a.user, entity="user", entity_id=user.id, after=audit.snapshot(user),
                 department_id=user.department_id, summary=f"Account {user.username} ({user.role}) created", ip=a.ip)
    await db.commit()
    await db.refresh(user)
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(user_id: int, body: UserPatch, a: Access = Depends(require("users.manage")), db: AsyncSession = Depends(get_db)):
    me = a.user
    user = await _get(db, User, user_id, "Account")
    mine = await grants(db, me)
    current = await _role_grants(db, user.role)
    if not covers(mine, current):
        raise HTTPException(403, "You cannot change an account that has more rights than your own.")
    if body.active is False and user.id == me.id:
        raise HTTPException(400, "You cannot deactivate your own account.")
    before = audit.snapshot(user)
    if body.role is not None and body.role != user.role:
        if user.id == me.id:
            raise HTTPException(400, "You cannot change your own role.")
        if not covers(mine, await _role_grants(db, body.role)):
            raise HTTPException(403, "You cannot give an account more rights than your own.")
    if "department_id" in body.model_fields_set:
        await _department(db, body.department_id)
        user.department_id = body.department_id
    if body.role is not None:
        user.role = body.role
    if body.password is not None:
        if p := password_problem(body.password):
            raise HTTPException(400, p)
        user.password_hash = hash_password(body.password)
    if body.display_name is not None:
        user.display_name = body.display_name
    if body.active is not None:
        user.active = body.active
    if body.password is not None or body.active is False or (body.role is not None and body.role != before["role"]):
        await db.execute(delete(AuthToken).where(AuthToken.user_id == user.id))   # rights changed: log the account out
    after = audit.snapshot(user)
    if body.password is not None:
        after["password_reset"] = True   # recorded as a fact; the password itself is never stored
    audit.record(db, "user.updated", actor=me, entity="user", entity_id=user.id, before=before, after=after,
                 department_id=user.department_id, summary=f"Account {user.username} updated", ip=a.ip)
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
async def list_trainees(a: Access = Depends(require("trainees.read")), db: AsyncSession = Depends(get_db)):
    return (await db.execute(a.where(select(Trainee), Trainee.department_id).order_by(Trainee.group, Trainee.name))).scalars().all()


@router.post("/trainees", response_model=TraineeOut, status_code=201)
async def create_trainee(body: TraineeIn, a: Access = Depends(require("trainees.manage")), db: AsyncSession = Depends(get_db)):
    await _name_free(db, body.name)
    data = body.model_dump()
    if data["department_id"] is None and a.depts is not None:
        data["department_id"] = a.user.department_id   # department-limited staff add trainees to their own department
    await _department(db, data["department_id"])
    a.check(data["department_id"])
    t = Trainee(**data, active=True)
    db.add(t)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "A trainee with that name already exists.")
    audit.record(db, "trainee.created", actor=a.user, entity="trainee", entity_id=t.id, after=audit.snapshot(t),
                 department_id=t.department_id, summary=f"Trainee {t.name} added", ip=a.ip)
    await db.commit()
    await db.refresh(t)
    return t


@router.patch("/trainees/{trainee_id}", response_model=TraineeOut)
async def update_trainee(trainee_id: int, body: TraineePatch, a: Access = Depends(require("trainees.manage")), db: AsyncSession = Depends(get_db)):
    t = await _get(db, Trainee, trainee_id, "Trainee")
    a.check(t.department_id)
    if body.name is not None:
        await _name_free(db, body.name, t.id)
    if "department_id" in body.model_fields_set:
        await _department(db, body.department_id)
        a.check(body.department_id)
    before = audit.snapshot(t)
    _patch(t, body)
    audit.record(db, "trainee.updated", actor=a.user, entity="trainee", entity_id=t.id, before=before, after=audit.snapshot(t),
                 department_id=t.department_id, summary=f"Trainee {t.name} updated", ip=a.ip)
    await _commit(db, "A trainee with that name")
    await db.refresh(t)
    return t


@router.get("/trainees/{trainee_id}/summary")
async def trainee_summary(trainee_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    t = await _get(db, Trainee, trainee_id, "Trainee")
    if not await _results_access(db, user, t):
        raise HTTPException(403, "You can only see your own results.")
    rows = (await db.execute(select(TrainingSession.mode, func.count(), func.avg(TrainingSession.accuracy), func.max(TrainingSession.score))
                             .where(TrainingSession.trainee_id == t.id).group_by(TrainingSession.mode))).all()
    return {"trainee": TraineeOut.model_validate(t).model_dump(mode="json"),
            "by_mode": [{"mode": m, "sessions": n, "avg_accuracy": round(a or 0, 1), "best_score": b or 0} for m, n, a, b in rows]}


# ---- exercises ---------------------------------------------------------------------------------------
@router.get("/exercises", response_model=list[ExerciseOut])
async def list_exercises(_: Access = Depends(require("exercises.manage")), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Exercise).order_by(Exercise.created_at.desc()))).scalars().all()


@router.post("/exercises", response_model=ExerciseOut, status_code=201)
async def create_exercise(body: ExerciseIn, a: Access = Depends(require("exercises.manage")), db: AsyncSession = Depends(get_db)):
    e = Exercise(**body.model_dump(), created_by=a.user.id)
    db.add(e)
    await db.flush()
    audit.record(db, "exercise.created", actor=a.user, entity="exercise", entity_id=e.id, after=audit.snapshot(e),
                 summary=f"Exercise {e.title} planned", ip=a.ip)
    await db.commit()
    await db.refresh(e)
    return e


@router.patch("/exercises/{exercise_id}", response_model=ExerciseOut)
async def update_exercise(exercise_id: int, body: ExercisePatch, a: Access = Depends(require("exercises.manage")), db: AsyncSession = Depends(get_db)):
    e = await _get(db, Exercise, exercise_id, "Exercise")
    before = audit.snapshot(e)
    _patch(e, body)
    audit.record(db, "exercise.updated", actor=a.user, entity="exercise", entity_id=e.id, before=before, after=audit.snapshot(e),
                 summary=f"Exercise {e.title} updated" + (f" (now {e.status})" if e.status != before["status"] else ""), ip=a.ip)
    await db.commit()
    await db.refresh(e)
    return e


@router.post("/exercises/{exercise_id}/assign", status_code=204)
async def assign(exercise_id: int, body: AssignIn, a: Access = Depends(require("exercises.manage")), db: AsyncSession = Depends(get_db)):
    e = await _get(db, Exercise, exercise_id, "Exercise")
    have = set((await db.execute(select(Assignment.trainee_id).where(Assignment.exercise_id == exercise_id))).scalars())
    known = set((await db.execute(select(Trainee.id).where(Trainee.id.in_(body.trainee_ids)))).scalars())
    if missing := set(body.trainee_ids) - known:
        raise HTTPException(404, f"Unknown trainee ids: {sorted(missing)}")
    new = sorted(set(body.trainee_ids) - have)
    for tid in new:
        db.add(Assignment(exercise_id=exercise_id, trainee_id=tid))
    if new:
        audit.record(db, "exercise.assigned", actor=a.user, entity="exercise", entity_id=exercise_id, after={"trainee_ids": new},
                     summary=f"{len(new)} trainee(s) assigned to {e.title}", ip=a.ip)
    await db.commit()


@router.delete("/exercises/{exercise_id}/assign/{trainee_id}", status_code=204)
async def unassign(exercise_id: int, trainee_id: int, a: Access = Depends(require("exercises.manage")), db: AsyncSession = Depends(get_db)):
    r = await db.execute(delete(Assignment).where(Assignment.exercise_id == exercise_id, Assignment.trainee_id == trainee_id))
    if r.rowcount:
        audit.record(db, "exercise.unassigned", actor=a.user, entity="exercise", entity_id=exercise_id, before={"trainee_ids": [trainee_id]},
                     summary=f"Trainee {trainee_id} removed from exercise {exercise_id}", ip=a.ip)
    await db.commit()


@router.get("/exercises/{exercise_id}/participation")
async def participation(exercise_id: int, _: Access = Depends(require("exercises.manage")), db: AsyncSession = Depends(get_db)):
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


@router.get("/exercises/active", response_model=TrainerExercise | None, response_model_exclude_none=True)
async def active_exercise(soldier: str = Query(min_length=1, max_length=40), db: AsyncSession = Depends(get_db)):
    """Used by the trainer (no login): the open exercise this trainee name is assigned to, if any. An exercise
    launched from a scenario carries the scenario briefing (objectives, safety rules, timed events)."""
    e = await open_exercise_for(db, soldier)
    if e is None:
        return None
    out = {k: getattr(e, k) for k in ("id", "title", "environment", "time_of_day", "weather", "activities")}
    if e.scenario_id:
        from app.models.training import Scenario
        s = await db.get(Scenario, e.scenario_id)
        if s is not None:
            out["briefing"] = {"code": s.code, "title": s.title, "description": s.description, "duration_min": s.duration_min,
                               "difficulty": s.difficulty, "communications": s.communications,
                               "objectives": [o.get("text", o["key"]) for o in s.objectives], "safety": s.safety,
                               "events": [{"at_min": x["at_min"], "text": x["text"]} for x in s.events]}
    return out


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
async def list_items(a: Access = Depends(require("equipment.read")), db: AsyncSession = Depends(get_db)):
    return (await db.execute(a.where(select(EquipmentItem), EquipmentItem.department_id)
                             .order_by(EquipmentItem.kind, EquipmentItem.label))).scalars().all()


async def _item(db: AsyncSession, a: Access, item_id: int) -> EquipmentItem:
    i = await _get(db, EquipmentItem, item_id, "Item")
    a.check(i.department_id)
    return i


async def _storage(db: AsyncSession, storage_id: int | None):
    """Phase 8: an asset's storage location must exist (the column has no foreign key: added without a table rebuild)."""
    if storage_id is not None:
        from app.models.logistics import StorageLocation
        if not await db.get(StorageLocation, storage_id):
            raise HTTPException(404, "Storage location not found.")


@router.post("/equipment", response_model=ItemOut, status_code=201)
async def create_item(body: ItemIn, a: Access = Depends(require("equipment.manage")), db: AsyncSession = Depends(get_db)):
    data = body.model_dump()
    if data["department_id"] is None and a.depts is not None:
        data["department_id"] = a.user.department_id
    await _department(db, data["department_id"])
    a.check(data["department_id"])
    await _storage(db, data["storage_id"])
    i = EquipmentItem(**data)
    db.add(i)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "An item with that inventory number already exists.")
    audit.record(db, "equipment.created", actor=a.user, entity="equipment", entity_id=i.id, after=audit.snapshot(i),
                 department_id=i.department_id, summary=f"Item {i.label} ({i.kind}) added", ip=a.ip)
    await db.commit()
    await db.refresh(i)
    return i


@router.patch("/equipment/{item_id}", response_model=ItemOut)
async def update_item(item_id: int, body: ItemPatch, a: Access = Depends(require("equipment.manage")), db: AsyncSession = Depends(get_db)):
    i = await _item(db, a, item_id)
    if "department_id" in body.model_fields_set:
        await _department(db, body.department_id)
        a.check(body.department_id)
    if "storage_id" in body.model_fields_set:
        await _storage(db, body.storage_id)
    before = audit.snapshot(i)
    _patch(i, body)
    audit.record(db, "equipment.updated", actor=a.user, entity="equipment", entity_id=i.id, before=before, after=audit.snapshot(i),
                 department_id=i.department_id, summary=f"Item {i.label} updated", ip=a.ip)
    await db.commit()
    await db.refresh(i)
    return i


@router.get("/equipment/{item_id}/inspections", response_model=list[InspectionOut])
async def list_inspections(item_id: int, a: Access = Depends(require("equipment.read")), db: AsyncSession = Depends(get_db)):
    await _item(db, a, item_id)
    return (await db.execute(select(Inspection).where(Inspection.item_id == item_id).order_by(Inspection.created_at.desc()))).scalars().all()


@router.post("/equipment/{item_id}/inspections", response_model=InspectionOut, status_code=201)
async def add_inspection(item_id: int, body: InspectionIn, a: Access = Depends(require("equipment.manage")), db: AsyncSession = Depends(get_db)):
    i = await _item(db, a, item_id)
    row = Inspection(item_id=item_id, inspector_id=a.user.id, result=body.result, checklist=[c.model_dump() for c in body.checklist], notes=body.notes)
    db.add(row)
    await db.flush()
    audit.record(db, "equipment.inspected", actor=a.user, entity="equipment", entity_id=item_id, after=audit.snapshot(row),
                 department_id=i.department_id, summary=f"Item {i.label} inspected: {body.result}", ip=a.ip)
    await db.commit()
    await db.refresh(row)
    return row


@router.get("/equipment/{item_id}/maintenance", response_model=list[MaintenanceOut])
async def list_maintenance(item_id: int, a: Access = Depends(require("equipment.read")), db: AsyncSession = Depends(get_db)):
    await _item(db, a, item_id)
    return (await db.execute(select(MaintenanceRecord).where(MaintenanceRecord.item_id == item_id).order_by(MaintenanceRecord.created_at.desc()))).scalars().all()


@router.post("/equipment/{item_id}/maintenance", response_model=MaintenanceOut, status_code=201)
async def add_maintenance(item_id: int, body: MaintenanceIn, a: Access = Depends(require("equipment.manage")), db: AsyncSession = Depends(get_db)):
    i = await _item(db, a, item_id)
    row = MaintenanceRecord(item_id=item_id, by_id=a.user.id, action=body.action)
    db.add(row)
    await db.flush()
    audit.record(db, "equipment.maintained", actor=a.user, entity="equipment", entity_id=item_id, after=audit.snapshot(row),
                 department_id=i.department_id, summary=f"Maintenance recorded for item {i.label}", ip=a.ip)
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
    a = await access(db, user, "results.read_all")
    if a is None:
        t = await own_trainee(user, db)
        if not t:
            raise HTTPException(403, "Your account is not linked to a trainee record.")
        trainee_id = t.id
    elif (ids := await scoped_trainee_ids(db, a)) is not None:
        q = q.where(TrainingSession.trainee_id.in_(ids))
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
