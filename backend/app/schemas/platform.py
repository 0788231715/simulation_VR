from datetime import date, datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

# Values the trainer understands (frontend/index.html selects and the trainer's mode names)
Environment = Literal["village", "jungle", "urban", "desert", "plain"]
TimeOfDay = Literal["dawn", "morning", "midday", "afternoon", "dusk", "night", "live"]
Weather = Literal["clear", "overcast", "mist", "rain", "storm", "dust", "variable"]
Activity = Literal["stand", "move", "dis", "asm", "test", "fibua"]
# A roles.key; checked against the roles table by the API (built-in: admin, instructor, trainee, auditor, ...)
RoleKey = Field(min_length=3, max_length=20, pattern=r"^[a-z][a-z0-9_]+$")
Status = Literal["planned", "open", "closed"]
ItemStatus = Literal["serviceable", "unserviceable", "in_repair", "retired"]

Username = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z0-9_.-]+$")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    @field_validator("created_at", "at", "updated_at", check_fields=False)
    @classmethod
    def utc(cls, v):
        return v.replace(tzinfo=timezone.utc) if isinstance(v, datetime) and v.tzinfo is None else v


# ---- accounts
class LoginIn(BaseModel):
    username: str = Field(max_length=40)
    password: str = Field(max_length=200)


class PasswordChange(BaseModel):
    old_password: str = Field(max_length=200)
    new_password: str = Field(max_length=200)


class UserIn(BaseModel):
    username: str = Username
    display_name: str = Field(default="", max_length=80)
    role: str = RoleKey
    password: str = Field(max_length=200)
    trainee_id: int | None = None   # link a trainee account to its trainee record
    department_id: int | None = None


class UserPatch(BaseModel):
    display_name: str | None = Field(default=None, max_length=80)
    active: bool | None = None
    password: str | None = Field(default=None, max_length=200)
    role: str | None = Field(default=None, min_length=3, max_length=20, pattern=r"^[a-z][a-z0-9_]+$")
    department_id: int | None = None


class UserOut(Out):
    id: int
    username: str
    display_name: str
    role: str
    department_id: int | None = None
    active: bool
    created_at: datetime


class MeOut(UserOut):
    permissions: dict[str, str] = {}   # permission -> scope (all | department)


# ---- trainees
class TraineeIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    group: str = Field(default="", max_length=60)
    notes: str = Field(default="", max_length=2000)
    department_id: int | None = None


class TraineePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    group: str | None = Field(default=None, max_length=60)
    notes: str | None = Field(default=None, max_length=2000)
    active: bool | None = None
    department_id: int | None = None


class TraineeOut(Out):
    id: int
    name: str
    group: str
    notes: str
    active: bool
    user_id: int | None
    department_id: int | None = None
    created_at: datetime


# ---- exercises
class ExerciseIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    environment: Environment = "village"
    time_of_day: TimeOfDay = "morning"
    weather: Weather = "clear"
    activities: list[Activity] = Field(default_factory=list, max_length=6)
    scheduled_for: date | None = None
    status: Status = "planned"
    notes: str = Field(default="", max_length=2000)


class ExercisePatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=100)
    environment: Environment | None = None
    time_of_day: TimeOfDay | None = None
    weather: Weather | None = None
    activities: list[Activity] | None = Field(default=None, max_length=6)
    scheduled_for: date | None = None
    status: Status | None = None
    notes: str | None = Field(default=None, max_length=2000)


class ExerciseOut(Out):
    id: int
    title: str
    environment: str
    time_of_day: str
    weather: str
    activities: list[str]
    scheduled_for: date | None
    status: str
    notes: str
    created_at: datetime


class AssignIn(BaseModel):
    trainee_ids: list[int] = Field(max_length=500)


class TrainerExercise(BaseModel):
    """What the trainer needs to set itself up for an open exercise (no notes, no other trainees)."""
    id: int
    title: str
    environment: str
    time_of_day: str
    weather: str
    activities: list[str]
    briefing: dict | None = None    # set when the exercise was launched from a scenario (Phase 2)


# ---- equipment
# Phase 8: asset categories (generic institutional equipment)
AssetCategory = Literal["training_aid", "communications", "medical", "engineering", "field", "office", "workshop", "vehicle_equipment", "other"]


class ItemIn(BaseModel):
    kind: str = Field(min_length=1, max_length=40)
    label: str = Field(min_length=1, max_length=60)
    status: ItemStatus = "serviceable"
    location: str = Field(default="", max_length=60)
    notes: str = Field(default="", max_length=2000)
    department_id: int | None = None
    category: AssetCategory = "training_aid"
    condition: Literal["good", "fair", "poor"] = "good"
    storage_id: int | None = None


class ItemPatch(BaseModel):
    kind: str | None = Field(default=None, min_length=1, max_length=40)
    status: ItemStatus | None = None
    location: str | None = Field(default=None, max_length=60)
    notes: str | None = Field(default=None, max_length=2000)
    department_id: int | None = None
    category: AssetCategory | None = None
    condition: Literal["good", "fair", "poor"] | None = None
    storage_id: int | None = None


class ItemOut(Out):
    id: int
    kind: str
    label: str
    status: str
    location: str
    notes: str
    department_id: int | None = None
    created_at: datetime
    category: str = "training_aid"
    condition: str = "good"
    storage_id: int | None = None


class CheckItem(BaseModel):
    item: str = Field(min_length=1, max_length=120)
    ok: bool


class InspectionIn(BaseModel):
    result: Literal["pass", "fail"]
    checklist: list[CheckItem] = Field(default_factory=list, max_length=50)
    notes: str = Field(default="", max_length=2000)


class InspectionOut(Out):
    id: int
    item_id: int
    inspector_id: int | None
    result: str
    checklist: list[dict]
    notes: str
    created_at: datetime


class MaintenanceIn(BaseModel):
    action: str = Field(min_length=1, max_length=2000)


class MaintenanceOut(Out):
    id: int
    item_id: int
    by_id: int | None
    action: str
    created_at: datetime
