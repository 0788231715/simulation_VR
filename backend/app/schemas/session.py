from datetime import datetime, timezone

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# Count fields inside `details` that the grader reads; each must be a non-negative integer.
# Any other keys in `details` are stored as given.
COUNT_KEYS = ("hits_taken", "civilians_hit", "enemies_left")


class SessionBase(BaseModel):
    soldier: str = Field(min_length=1, max_length=40)
    weapon: str = Field(max_length=40)
    mode: str = Field(max_length=20)
    position: str = Field(default="", max_length=20)
    score: int = 0  # may be negative: test mode deducts points for early shots
    shots: int = Field(default=0, ge=0)
    hits: int = Field(default=0, ge=0)
    duration_s: int = Field(default=0, ge=0)
    details: dict = Field(default_factory=dict)


class SessionIn(SessionBase):
    """Incoming session. The checks here apply to new data only, never to rows already stored."""

    @field_validator("details")
    @classmethod
    def check_details(cls, d: dict) -> dict:
        if "outcome" in d and not isinstance(d["outcome"], str):
            raise ValueError("details.outcome must be a string")
        for k in COUNT_KEYS:
            # bool is a subclass of int in Python, so reject it explicitly
            if k in d and (not isinstance(d[k], int) or isinstance(d[k], bool) or d[k] < 0):
                raise ValueError(f"details.{k} must be a non-negative integer")
        return d

    @model_validator(mode="after")
    def hits_within_shots(self):
        if self.hits > self.shots:
            raise ValueError("hits cannot exceed shots")
        return self


class SessionOut(SessionBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    accuracy: float
    rating: str
    created_at: datetime
    trainee_id: int | None = None
    exercise_id: int | None = None

    @field_validator("created_at")
    @classmethod
    def assume_utc(cls, v: datetime) -> datetime:
        # Times are stored in UTC, but SQLite returns them without a timezone. Without this,
        # browsers read the value as local time and the dashboard shows the wrong hour.
        return v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v
