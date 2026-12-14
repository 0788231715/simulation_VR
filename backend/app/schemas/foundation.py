from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.platform import Out

Scope = Literal["all", "department"]
CatalogueStatus = Literal["available", "partial", "not_built"]


# ---- departments
class DepartmentIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    code: str = Field(min_length=1, max_length=20, pattern=r"^[A-Za-z0-9_.-]+$")
    parent_id: int | None = None
    description: str = Field(default="", max_length=2000)


class DepartmentPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    code: str | None = Field(default=None, min_length=1, max_length=20, pattern=r"^[A-Za-z0-9_.-]+$")
    parent_id: int | None = None
    description: str | None = Field(default=None, max_length=2000)
    active: bool | None = None


class DepartmentOut(Out):
    id: int
    name: str
    code: str
    parent_id: int | None
    description: str
    active: bool
    created_at: datetime


# ---- roles
class Grant(BaseModel):
    permission: str = Field(min_length=3, max_length=60)
    scope: Scope = "all"


class RoleIn(BaseModel):
    key: str = Field(min_length=3, max_length=20, pattern=r"^[a-z][a-z0-9_]+$")
    name: str = Field(min_length=2, max_length=60)
    description: str = Field(default="", max_length=2000)
    permissions: list[Grant] = Field(default_factory=list, max_length=100)


class RolePatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=60)
    description: str | None = Field(default=None, max_length=2000)
    permissions: list[Grant] | None = Field(default=None, max_length=100)


class RoleOut(BaseModel):
    key: str
    name: str
    description: str
    builtin: bool
    permissions: list[Grant]
    users: int


# ---- audit and events
class AuditOut(Out):
    id: int
    at: datetime
    actor_id: int | None
    actor_name: str
    action: str
    entity: str
    entity_id: str
    department_id: int | None
    summary: str
    before: dict | None
    after: dict | None
    ip: str


class EventOut(Out):
    id: int
    at: datetime
    type: str
    source: str
    entity: str
    entity_id: str
    actor_id: int | None
    payload: dict


# ---- catalogue
class CatalogueOut(Out):
    id: int
    code: str
    kind: str
    category: str
    title: str
    description: str
    environment: str | None
    status: str
    features: list[str]
    notes: str
    updated_at: datetime


class CataloguePatch(BaseModel):
    description: str | None = Field(default=None, max_length=4000)
    status: CatalogueStatus | None = None
    notes: str | None = Field(default=None, max_length=4000)
