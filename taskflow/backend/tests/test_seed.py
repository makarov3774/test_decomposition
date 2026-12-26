from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.models import (
    Comment,
    MemberRole,
    Project,
    ProjectMember,
    Task,
    TaskPriority,
    TaskStatus,
    User,
)
from app.seed import DEFAULT_PASSWORD, DEMO_USERS, seed_demo_data


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _count(db: Session, model: type) -> int:
    return db.scalar(select(func.count()).select_from(model))


def test_seed_creates_users_and_projects(db_session: Session) -> None:
    assert _count(db_session, User) == 0

    summary = seed_demo_data(db_session)

    assert summary["users_created"] == 3
    assert summary["projects_created"] == 2
    assert summary["memberships_created"] == 5
    assert summary["users_total"] == 3
    assert summary["projects_total"] == 2
    assert summary["memberships_total"] == 5

    users = {
        user.email: user
        for user in db_session.scalars(select(User)).all()
    }
    expected_users = {
        "alice@example.com": "Алиса Иванова",
        "bob@example.com": "Боб Петров",
        "carol@example.com": "Каролина Сидорова",
    }
    assert set(users) == set(expected_users)
    for email, name in expected_users.items():
        assert users[email].name == name
        assert users[email].bio
        assert verify_password(DEFAULT_PASSWORD, users[email].hashed_password)
        assert verify_password("password123", users[email].hashed_password)
        assert not verify_password("wrong-password", users[email].hashed_password)

    projects = {
        project.name: project
        for project in db_session.scalars(select(Project)).all()
    }
    assert set(projects) == {"Разработка TaskFlow", "Маркетинг и запуск"}

    dev = projects["Разработка TaskFlow"]
    marketing = projects["Маркетинг и запуск"]
    assert dev.owner_id == users["alice@example.com"].id
    assert marketing.owner_id == users["alice@example.com"].id
    assert dev.description and dev.color.startswith("#")
    assert marketing.description and marketing.color.startswith("#")

    def memberships(project: Project) -> dict[str, MemberRole]:
        rows = db_session.scalars(
            select(ProjectMember).where(ProjectMember.project_id == project.id)
        ).all()
        return {row.user_id: row.role for row in rows}

    dev_members = memberships(dev)
    assert dev_members == {
        users["alice@example.com"].id: MemberRole.OWNER,
        users["bob@example.com"].id: MemberRole.MEMBER,
        users["carol@example.com"].id: MemberRole.MEMBER,
    }
    marketing_members = memberships(marketing)
    assert marketing_members == {
        users["alice@example.com"].id: MemberRole.OWNER,
        users["bob@example.com"].id: MemberRole.MEMBER,
    }


def test_demo_passwords_are_valid(db_session: Session) -> None:
    seed_demo_data(db_session)

    users = db_session.scalars(select(User)).all()
    assert len(users) == len(DEMO_USERS) == 3
    for user in users:
        assert verify_password("password123", user.hashed_password)
        assert not verify_password("invalid123", user.hashed_password)


def test_seed_tasks_distribution_and_positions(db_session: Session) -> None:
    seed_demo_data(db_session)

    now = datetime.now(timezone.utc)
    projects = db_session.scalars(select(Project)).all()

    tasks_by_project: dict[str, list[Task]] = {}
    for project in projects:
        tasks = db_session.scalars(
            select(Task).where(Task.project_id == project.id)
        ).all()
        tasks_by_project[project.name] = tasks
        member_ids = set(
            db_session.scalars(
                select(ProjectMember.user_id).where(
                    ProjectMember.project_id == project.id
                )
            ).all()
        )
        for task in tasks:
            # created_by и assignee — только участники проекта.
            assert task.created_by_id in member_ids
            assert task.assignee_id is None or task.assignee_id in member_ids

    dev_tasks = tasks_by_project["Разработка TaskFlow"]
    marketing_tasks = tasks_by_project["Маркетинг и запуск"]
    assert 10 <= len(dev_tasks) <= 12
    assert 4 <= len(marketing_tasks) <= 6

    # Все статусы и приоритеты представлены.
    assert {task.status for task in dev_tasks} == set(TaskStatus)
    assert {task.priority for task in dev_tasks} == set(TaskPriority)
    assert {task.status for task in marketing_tasks} == set(TaskStatus)
    assert {task.priority for task in marketing_tasks} == set(TaskPriority)

    # Позиции внутри каждой колонки — непрерывный диапазон 0..n-1.
    for project in projects:
        by_status: dict[TaskStatus, list[int]] = {}
        for task in tasks_by_project[project.name]:
            by_status.setdefault(task.status, []).append(task.position)
        for status, positions in by_status.items():
            assert sorted(positions) == list(range(len(positions))), (
                project.name,
                status,
                positions,
            )

    # Несколько задач без исполнителя.
    assert sum(task.assignee_id is None for task in dev_tasks) >= 2
    assert sum(task.assignee_id is None for task in marketing_tasks) >= 1

    # Сроки: просроченные, в ближайшие 7 дней и в будущем.
    overdue = [
        task
        for task in dev_tasks
        if task.status != TaskStatus.DONE
        and task.due_date is not None
        and _as_utc(task.due_date) < now
    ]
    due_soon = [
        task
        for task in dev_tasks
        if task.status != TaskStatus.DONE
        and task.due_date is not None
        and now <= _as_utc(task.due_date) <= now + timedelta(days=7)
    ]
    future = [
        task
        for task in dev_tasks
        if task.status != TaskStatus.DONE
        and task.due_date is not None
        and _as_utc(task.due_date) > now + timedelta(days=7)
    ]
    assert len(overdue) >= 2
    assert len(due_soon) >= 2
    assert len(future) >= 2

    all_tasks = dev_tasks + marketing_tasks
    assert any(
        task.status != TaskStatus.DONE
        and task.due_date is not None
        and _as_utc(task.due_date) < now
        for task in all_tasks
    )
    assert any(
        task.status != TaskStatus.DONE
        and task.due_date is not None
        and now <= _as_utc(task.due_date) <= now + timedelta(days=7)
        for task in all_tasks
    )


def test_seed_comments(db_session: Session) -> None:
    summary = seed_demo_data(db_session)

    comments = db_session.scalars(select(Comment)).all()
    assert len(comments) == summary["comments_created"]
    assert len(comments) >= 10
    assert all(comment.body.strip() for comment in comments)

    comments_by_task = Counter(comment.task_id for comment in comments)
    commented_tasks = [
        count for count in comments_by_task.values() if 2 <= count <= 4
    ]
    assert len(commented_tasks) >= 3

    tasks = {task.id: task for task in db_session.scalars(select(Task)).all()}
    for task_id, count in comments_by_task.items():
        task = tasks[task_id]
        member_ids = set(
            db_session.scalars(
                select(ProjectMember.user_id).where(
                    ProjectMember.project_id == task.project_id
                )
            ).all()
        )
        authors = db_session.scalars(
            select(Comment.author_id).where(Comment.task_id == task_id)
        ).all()
        assert len(authors) == count
        assert set(authors).issubset(member_ids)


def test_seed_is_idempotent(db_session: Session) -> None:
    first = seed_demo_data(db_session)
    assert first["users_created"] == 3
    assert first["projects_created"] == 2
    assert first["tasks_created"] == 17
    assert first["comments_created"] > 0

    counts_before = {
        "users": _count(db_session, User),
        "projects": _count(db_session, Project),
        "memberships": _count(db_session, ProjectMember),
        "tasks": _count(db_session, Task),
        "comments": _count(db_session, Comment),
    }

    second = seed_demo_data(db_session)

    assert second["users_created"] == 0
    assert second["projects_created"] == 0
    assert second["memberships_created"] == 0
    assert second["tasks_created"] == 0
    assert second["comments_created"] == 0

    counts_after = {
        "users": _count(db_session, User),
        "projects": _count(db_session, Project),
        "memberships": _count(db_session, ProjectMember),
        "tasks": _count(db_session, Task),
        "comments": _count(db_session, Comment),
    }
    assert counts_after == counts_before
    assert second["users_total"] == first["users_total"] == 3
    assert second["projects_total"] == first["projects_total"] == 2
    assert second["tasks_total"] == first["tasks_total"] == 17
    assert second["comments_total"] == first["comments_total"]
