import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, get_project_membership
from app.core.database import get_db
from app.models import (
    Comment,
    MemberRole,
    ProjectMember,
    Task,
    TaskPriority,
    TaskStatus,
    User,
)
from app.schemas import (
    CommentCreate,
    CommentOut,
    TaskCreate,
    TaskMove,
    TaskOut,
    TaskUpdate,
)

router = APIRouter()

TASK_STATUS_ORDER = case(
    (Task.status == TaskStatus.TODO, 0),
    (Task.status == TaskStatus.IN_PROGRESS, 1),
    (Task.status == TaskStatus.DONE, 2),
    else_=3,
)


def _task_out(task: Task, comments_count: int = 0) -> TaskOut:
    return TaskOut.model_validate(task).model_copy(
        update={"comments_count": comments_count}
    )


def _task_out_by_id(db: Session, task_id: uuid.UUID) -> TaskOut:
    task = db.scalar(
        select(Task).options(selectinload(Task.assignee)).where(Task.id == task_id)
    )
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Task not found"
        )
    comments_count = (
        db.scalar(select(func.count(Comment.id)).where(Comment.task_id == task_id)) or 0
    )
    return _task_out(task, int(comments_count))


def _comment_out_by_id(db: Session, comment_id: uuid.UUID) -> CommentOut:
    comment = db.scalar(
        select(Comment)
        .options(selectinload(Comment.author))
        .where(Comment.id == comment_id)
    )
    if comment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found"
        )
    return CommentOut.model_validate(comment)


def _get_task_for_member(
    db: Session, task_id: uuid.UUID, current_user: User
) -> Task:
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Task not found"
        )
    membership = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == task.project_id,
            ProjectMember.user_id == current_user.id,
        )
    )
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Not a project member"
        )
    return task


def _ensure_assignee_is_member(
    db: Session, project_id: uuid.UUID, assignee_id: uuid.UUID | None
) -> User | None:
    if assignee_id is None:
        return None
    membership = db.scalar(
        select(ProjectMember).where(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == assignee_id,
        )
    )
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assignee must be a project member",
        )
    return db.get(User, assignee_id)


def _move_task(
    db: Session,
    task: Task,
    target_status: TaskStatus,
    target_position: int | None,
) -> None:
    source_status = task.status

    source_tasks = list(
        db.scalars(
            select(Task)
            .where(
                Task.project_id == task.project_id,
                Task.status == source_status,
                Task.id != task.id,
            )
            .order_by(Task.position.asc(), Task.created_at.asc(), Task.id.asc())
        )
    )

    if source_status == target_status:
        target_tasks = source_tasks
    else:
        target_tasks = list(
            db.scalars(
                select(Task)
                .where(
                    Task.project_id == task.project_id,
                    Task.status == target_status,
                    Task.id != task.id,
                )
                .order_by(Task.position.asc(), Task.created_at.asc(), Task.id.asc())
            )
        )

    if target_position is None:
        insert_at = len(target_tasks)
    else:
        insert_at = max(0, min(target_position, len(target_tasks)))

    task.status = target_status
    target_tasks.insert(insert_at, task)

    for index, column_task in enumerate(target_tasks):
        column_task.position = index

    if source_status != target_status:
        for index, column_task in enumerate(source_tasks):
            column_task.position = index

    task.updated_at = datetime.now(timezone.utc)
    db.flush()


@router.get("/projects/{project_id}/tasks", response_model=list[TaskOut])
def list_tasks(
    project_id: uuid.UUID,
    search: str | None = Query(default=None),
    status_filter: TaskStatus | None = Query(default=None, alias="status"),
    priority: TaskPriority | None = Query(default=None),
    assignee_id: uuid.UUID | None = Query(default=None),
    overdue: bool = Query(default=False),
    membership: ProjectMember = Depends(get_project_membership),
    db: Session = Depends(get_db),
) -> list[TaskOut]:
    stmt = (
        select(Task)
        .options(selectinload(Task.assignee))
        .where(Task.project_id == membership.project_id)
    )

    if search:
        pattern = f"%{search}%"
        stmt = stmt.where(
            or_(
                Task.title.ilike(pattern),
                Task.description.ilike(pattern),
            )
        )
    if status_filter is not None:
        stmt = stmt.where(Task.status == status_filter)
    if priority is not None:
        stmt = stmt.where(Task.priority == priority)
    if assignee_id is not None:
        stmt = stmt.where(Task.assignee_id == assignee_id)
    if overdue:
        now = datetime.now(timezone.utc)
        stmt = stmt.where(
            Task.due_date.is_not(None),
            Task.due_date < now,
            Task.status != TaskStatus.DONE,
        )

    stmt = stmt.order_by(
        TASK_STATUS_ORDER,
        Task.position.asc(),
        Task.created_at.asc(),
        Task.id.asc(),
    )
    tasks = list(db.scalars(stmt))

    counts: dict[uuid.UUID, int] = {}
    if tasks:
        task_ids = [task.id for task in tasks]
        rows = db.execute(
            select(Comment.task_id, func.count(Comment.id))
            .where(Comment.task_id.in_(task_ids))
            .group_by(Comment.task_id)
        ).all()
        counts = {task_id: int(count) for task_id, count in rows}

    return [_task_out(task, counts.get(task.id, 0)) for task in tasks]


@router.post(
    "/projects/{project_id}/tasks",
    response_model=TaskOut,
    status_code=status.HTTP_201_CREATED,
)
def create_task(
    project_id: uuid.UUID,
    payload: TaskCreate,
    membership: ProjectMember = Depends(get_project_membership),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    assignee = _ensure_assignee_is_member(db, membership.project_id, payload.assignee_id)

    max_position = db.scalar(
        select(func.max(Task.position)).where(
            Task.project_id == membership.project_id,
            Task.status == payload.status,
        )
    )
    position = 0 if max_position is None else int(max_position) + 1

    task = Task(
        project_id=membership.project_id,
        title=payload.title,
        description=payload.description,
        status=payload.status,
        priority=payload.priority,
        assignee_id=payload.assignee_id,
        assignee=assignee,
        due_date=payload.due_date,
        position=position,
        created_by_id=current_user.id,
    )
    db.add(task)
    db.commit()
    return _task_out_by_id(db, task.id)


@router.get("/tasks/{task_id}", response_model=TaskOut)
def get_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    task = _get_task_for_member(db, task_id, current_user)
    return _task_out_by_id(db, task.id)


@router.patch("/tasks/{task_id}", response_model=TaskOut)
def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    task = _get_task_for_member(db, task_id, current_user)
    fields_set = payload.model_fields_set

    if "title" in fields_set and payload.title is not None:
        task.title = payload.title
    if "description" in fields_set:
        task.description = payload.description
    if "priority" in fields_set and payload.priority is not None:
        task.priority = payload.priority
    if "due_date" in fields_set:
        task.due_date = payload.due_date
    if "assignee_id" in fields_set:
        assignee = _ensure_assignee_is_member(
            db, task.project_id, payload.assignee_id
        )
        task.assignee_id = payload.assignee_id
        task.assignee = assignee

    target_status = task.status
    should_move = False
    target_position: int | None = None

    if "status" in fields_set and payload.status is not None:
        target_status = payload.status
        if target_status != task.status:
            should_move = True
    if "position" in fields_set and payload.position is not None:
        should_move = True
        target_position = payload.position

    if should_move:
        _move_task(db, task, target_status, target_position)
    elif "status" in fields_set and payload.status is not None:
        task.status = payload.status

    db.commit()
    return _task_out_by_id(db, task.id)


@router.delete(
    "/tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    task = _get_task_for_member(db, task_id, current_user)
    db.delete(task)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/tasks/{task_id}/move", response_model=TaskOut)
def move_task(
    task_id: uuid.UUID,
    payload: TaskMove,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    task = _get_task_for_member(db, task_id, current_user)
    _move_task(db, task, payload.status, payload.position)
    db.commit()
    return _task_out_by_id(db, task.id)


@router.get("/tasks/{task_id}/comments", response_model=list[CommentOut])
def list_comments(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CommentOut]:
    task = _get_task_for_member(db, task_id, current_user)
    comments = list(
        db.scalars(
            select(Comment)
            .options(selectinload(Comment.author))
            .where(Comment.task_id == task.id)
            .order_by(Comment.created_at.asc(), Comment.id.asc())
        )
    )
    return [CommentOut.model_validate(comment) for comment in comments]


@router.post(
    "/tasks/{task_id}/comments",
    response_model=CommentOut,
    status_code=status.HTTP_201_CREATED,
)
def create_comment(
    task_id: uuid.UUID,
    payload: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CommentOut:
    task = _get_task_for_member(db, task_id, current_user)
    comment = Comment(
        task_id=task.id,
        author_id=current_user.id,
        author=current_user,
        body=payload.body,
    )
    db.add(comment)
    db.commit()
    return _comment_out_by_id(db, comment.id)


@router.patch("/comments/{comment_id}", response_model=CommentOut)
def update_comment(
    comment_id: uuid.UUID,
    payload: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CommentOut:
    comment = db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found"
        )
    if comment.author_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only comment author can edit this comment",
        )
    comment.body = payload.body
    comment.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _comment_out_by_id(db, comment.id)


@router.delete(
    "/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_comment(
    comment_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    comment = db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found"
        )

    if comment.author_id != current_user.id:
        membership = db.scalar(
            select(ProjectMember).where(
                ProjectMember.project_id == comment.task.project_id,
                ProjectMember.user_id == current_user.id,
            )
        )
        if membership is None or membership.role != MemberRole.OWNER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only comment author or project owner can delete this comment",
            )

    db.delete(comment)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
