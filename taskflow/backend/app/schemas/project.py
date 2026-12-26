import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.schemas.user import UserPublic


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    color: str = Field(default="#6366f1", max_length=20)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    color: str | None = Field(default=None, max_length=20)


class MemberInvite(BaseModel):
    email: EmailStr
    role: Literal["member"] = "member"


class MemberUpdate(BaseModel):
    role: Literal["owner", "member"]


class ProjectMemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user: UserPublic
    role: Literal["owner", "member"]
    joined_at: datetime


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    description: str | None = None
    color: str
    owner_id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    role: str
    members_count: int
    tasks_count: int


class ProjectDetail(ProjectOut):
    members: list[ProjectMemberOut] = Field(default_factory=list)
