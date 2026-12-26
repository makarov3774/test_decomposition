import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_project_membership
from app.core.database import get_db
from app.models import ProjectMember, Task, TaskPriority, TaskStatus, User
from app.schemas.stats import AssigneeStats, StatsOut
from app.schemas.user import UserPublic

router = APIRouter()

DUE_SOON_WINDOW = timedelta(days=7)


def _utc(dt: datetime) -> datetime:
    """Нормализует datetime к timezone-aware UTC (SQLite возвращает naive)."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _enum_value(value: object) -> str:
    return str(getattr(value, "value", value))


@router.get("/projects/{project_id}/stats", response_model=StatsOut)
def get_project_stats(
    project_id: uuid.UUID,
    membership: ProjectMember = Depends(get_project_membership),
    db: Session = Depends(get_db),
) -> StatsOut:
    tasks = db.scalars(
        select(Task)
        .options(joinedload(Task.assignee))
        .where(Task.project_id == project_id)
    ).all()

    now = datetime.now(timezone.utc)
    due_soon_until = now + DUE_SOON_WINDOW

    by_status = {status.value: 0 for status in TaskStatus}
    by_priority = {priority.value: 0 for priority in TaskPriority}

    overdue_count = 0
    unassigned_count = 0
    due_soon_count = 0
    # Aggregates per assignee: {user_id: {"user": User, "total": int, ...}}
    assignee_stats: dict[uuid.UUID, dict[str, object]] = {}

    for task in tasks:
        status_value = _enum_value(task.status)
        priority_value = _enum_value(task.priority)
        by_status[status_value] += 1
        by_priority[priority_value] += 1

        is_done = status_value == TaskStatus.DONE.value
        due_date = _utc(task.due_date) if task.due_date is not None else None
        is_overdue = due_date is not None and due_date < now and not is_done

        if is_overdue:
            overdue_count += 1
        if (
            due_date is not None
            and not is_done
            and now <= due_date <= due_soon_until
        ):
            due_soon_count += 1
        if task.assignee_id is None:
            unassigned_count += 1

        # Учитываем только существующих пользователей, назначенных на задачи проекта.
        assignee: User | None = task.assignee
        if task.assignee_id is None or assignee is None:
            continue

        entry = assignee_stats.get(task.assignee_id)
        if entry is None:
            entry = {
                "user": assignee,
                "total": 0,
                "todo": 0,
                "in_progress": 0,
                "done": 0,
                "overdue": 0,
            }
            assignee_stats[task.assignee_id] = entry

        entry["total"] = int(entry["total"]) + 1
        entry[status_value] = int(entry[status_value]) + 1
        if is_overdue:
            entry["overdue"] = int(entry["overdue"]) + 1

    total_tasks = len(tasks)
    done_count = by_status[TaskStatus.DONE.value]
    completion_rate = round(done_count / total_tasks * 100, 1) if total_tasks else 0.0

    assignee_rows = sorted(
        assignee_stats.values(),
        key=lambda item: (-int(item["total"]), str(getattr(item["user"], "name", ""))),
    )
    by_assignee = [
        AssigneeStats(
            user=UserPublic.model_validate(item["user"]),
            total=int(item["total"]),
            todo=int(item["todo"]),
            in_progress=int(item["in_progress"]),
            done=int(item["done"]),
            overdue=int(item["overdue"]),
        )
        for item in assignee_rows
    ]

    return StatsOut(
        total_tasks=total_tasks,
        by_status=by_status,
        by_priority=by_priority,
        overdue_count=overdue_count,
        completion_rate=completion_rate,
        unassigned_count=unassigned_count,
        by_assignee=by_assignee,
        due_soon_count=due_soon_count,
    )
