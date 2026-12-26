from pydantic import BaseModel, Field

from app.schemas.user import UserPublic


class AssigneeStats(BaseModel):
    user: UserPublic
    total: int
    todo: int
    in_progress: int
    done: int
    overdue: int


class StatsOut(BaseModel):
    total_tasks: int
    by_status: dict[str, int]
    by_priority: dict[str, int]
    overdue_count: int
    completion_rate: float = Field(ge=0, le=100)
    unassigned_count: int
    by_assignee: list[AssigneeStats]
    due_soon_count: int
