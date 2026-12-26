import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import TaskPriority, TaskStatus
from app.schemas.user import UserPublic

TaskStatusEnum = TaskStatus
TaskPriorityEnum = TaskPriority


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    status: TaskStatus = TaskStatus.TODO
    priority: TaskPriority = TaskPriority.MEDIUM
    assignee_id: uuid.UUID | None = None
    due_date: datetime | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    assignee_id: uuid.UUID | None = None
    due_date: datetime | None = None
    position: int | None = Field(default=None, ge=0)


class TaskMove(BaseModel):
    status: TaskStatus
    position: int = Field(ge=0)


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    title: str
    description: str | None = None
    status: TaskStatus
    priority: TaskPriority
    assignee_id: uuid.UUID | None = None
    assignee: UserPublic | None = None
    due_date: datetime | None = None
    position: int
    created_by_id: uuid.UUID | None = None
    created_at: datetime
    updated_at: datetime
    comments_count: int = 0
