from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class SessionIn(BaseModel):
    soldier: str = Field(min_length=1, max_length=40)
    weapon: str = Field(max_length=40)
    mode: str = Field(max_length=20)
    position: str = Field(default="", max_length=20)
    score: int = 0
    shots: int = Field(default=0, ge=0)
    hits: int = Field(default=0, ge=0)
    duration_s: int = Field(default=0, ge=0)
    details: dict = Field(default_factory=dict)


class SessionOut(SessionIn):
    model_config = ConfigDict(from_attributes=True)

    id: int
    accuracy: float
    rating: str
    created_at: datetime
