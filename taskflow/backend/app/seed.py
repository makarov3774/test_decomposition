"""Тестовые (демо) данные TaskFlow.

Скрипт создаёт демо-пользователей, проекты, участников, задачи и комментарии.
Запуск из каталога ``taskflow/backend``::

    python -m app.seed

Функция :func:`seed_demo_data` идемпотентна: пользователи ищутся по email,
проекты — по названию, задачи — по заголовку внутри проекта, комментарии — по
тексту внутри задачи. Повторный запуск не создаёт дублей.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.security import hash_password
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

DEFAULT_PASSWORD = "password123"

DEMO_USERS: list[dict[str, str | None]] = [
    {
        "email": "alice@example.com",
        "name": "Алиса Иванова",
        "bio": "Продакт-менеджер TaskFlow. Отвечает за планирование и запуск продукта.",
        "avatar_url": "https://ui-avatars.com/api/?name=Alice+Ivanova&background=6366f1&color=fff",
    },
    {
        "email": "bob@example.com",
        "name": "Боб Петров",
        "bio": "Backend-разработчик. Любит чистые API и аккуратные миграции.",
        "avatar_url": "https://ui-avatars.com/api/?name=Bob+Petrov&background=0ea5e9&color=fff",
    },
    {
        "email": "carol@example.com",
        "name": "Каролина Сидорова",
        "bio": "Frontend-разработчица и дизайнер интерфейсов TaskFlow.",
        "avatar_url": "https://ui-avatars.com/api/?name=Carolina+Sidorova&background=ec4899&color=fff",
    },
]

DEMO_PROJECTS: list[dict[str, Any]] = [
    {
        "name": "Разработка TaskFlow",
        "description": (
            "Планирование и разработка веб-сервиса TaskFlow: backend на FastAPI, "
            "frontend на React и доска задач с drag-and-drop."
        ),
        "color": "#6366f1",
        "owner": "alice@example.com",
        "members": [
            ("alice@example.com", MemberRole.OWNER),
            ("bob@example.com", MemberRole.MEMBER),
            ("carol@example.com", MemberRole.MEMBER),
        ],
        "tasks": [
            {
                "title": "Сверстать экран входа",
                "description": "Адаптивная форма входа с валидацией email/пароля, состояниями загрузки и ошибок.",
                "status": TaskStatus.TODO,
                "priority": TaskPriority.HIGH,
                "assignee": "bob@example.com",
                "due_in_days": 2,
                "created_by": "alice@example.com",
                "comments": [
                    ("alice@example.com", "Макет в Figma готов, ссылка в описании задачи."),
                    ("bob@example.com", "Начинаю с формы и валидации полей."),
                    ("alice@example.com", "Не забудь про состояние загрузки кнопки."),
                ],
            },
            {
                "title": "Настроить CI/CD пайплайн",
                "description": "Автоматический прогон линтеров и тестов, сборка Docker-образов и деплой на staging.",
                "status": TaskStatus.TODO,
                "priority": TaskPriority.MEDIUM,
                "assignee": None,
                "due_in_days": 5,
                "created_by": "alice@example.com",
                "comments": [],
            },
            {
                "title": "Добавить фильтры по приоритету на доску",
                "description": "Панель фильтров над колонками: приоритет, исполнитель и поиск по названию.",
                "status": TaskStatus.TODO,
                "priority": TaskPriority.LOW,
                "assignee": "carol@example.com",
                "due_in_days": 14,
                "created_by": "bob@example.com",
                "comments": [],
            },
            {
                "title": "Продумать уведомления о дедлайнах",
                "description": "Описать сценарии email- и in-app-уведомлений о приближающихся и просроченных сроках.",
                "status": TaskStatus.TODO,
                "priority": TaskPriority.MEDIUM,
                "assignee": None,
                "due_in_days": 21,
                "created_by": "alice@example.com",
                "comments": [],
            },
            {
                "title": "Написать документацию API",
                "description": "Описать эндпоинты проектов, задач, комментариев и статистики с примерами запросов.",
                "status": TaskStatus.TODO,
                "priority": TaskPriority.LOW,
                "assignee": "carol@example.com",
                "due_in_days": -3,
                "created_by": "alice@example.com",
                "comments": [
                    ("alice@example.com", "Нужно успеть до релиза, поэтому подсвечиваю как просроченную."),
                    ("carol@example.com", "Сегодня закончу раздел по авторизации."),
                ],
            },
            {
                "title": "Реализовать API проектов и участников",
                "description": "CRUD проектов, приглашение участников по email, смена ролей и защита операций owner-ом.",
                "status": TaskStatus.IN_PROGRESS,
                "priority": TaskPriority.URGENT,
                "assignee": "alice@example.com",
                "due_in_days": 1,
                "created_by": "alice@example.com",
                "comments": [
                    ("alice@example.com", "Добавила эндпоинты для приглашения и смены ролей."),
                    ("bob@example.com", "Проверь, что последнего owner нельзя удалить."),
                    ("carol@example.com", "На фронте уже ждём этот формат ответа."),
                ],
            },
            {
                "title": "Реализовать CRUD задач и перемещение по колонкам",
                "description": "Создание, редактирование и удаление задач, а также move с перенумерацией позиций в колонках.",
                "status": TaskStatus.IN_PROGRESS,
                "priority": TaskPriority.HIGH,
                "assignee": "bob@example.com",
                "due_in_days": -2,
                "created_by": "alice@example.com",
                "comments": [
                    ("bob@example.com", "Логику move сделал, осталось нормализовать позиции."),
                    ("alice@example.com", "Проверь кейс переноса в пустую колонку."),
                    ("bob@example.com", "Готово, добавил тесты на перемещение."),
                    ("carol@example.com", "Спасибо, на доске всё работает."),
                ],
            },
            {
                "title": "Настроить аутентификацию и JWT",
                "description": "Регистрация, вход и выдача access-токена, проверка паролей через bcrypt.",
                "status": TaskStatus.IN_PROGRESS,
                "priority": TaskPriority.MEDIUM,
                "assignee": "alice@example.com",
                "due_in_days": 4,
                "created_by": "bob@example.com",
                "comments": [],
            },
            {
                "title": "Адаптивная вёрстка доски задач",
                "description": "Горизонтальная прокрутка колонок на мобильных, карточки задач и модальные окна.",
                "status": TaskStatus.IN_PROGRESS,
                "priority": TaskPriority.HIGH,
                "assignee": "carol@example.com",
                "due_in_days": 10,
                "created_by": "alice@example.com",
                "comments": [],
            },
            {
                "title": "Спроектировать схему базы данных",
                "description": "Таблицы users, projects, project_members, tasks, comments со связями и каскадами.",
                "status": TaskStatus.DONE,
                "priority": TaskPriority.HIGH,
                "assignee": "alice@example.com",
                "due_in_days": -10,
                "created_by": "alice@example.com",
                "comments": [
                    ("alice@example.com", "Согласовала таблицы и каскады удаления."),
                    ("bob@example.com", "Добавь, пожалуйста, индексы по статусу и дедлайну."),
                ],
            },
            {
                "title": "Инициализировать backend на FastAPI",
                "description": "Базовое приложение, настройки через pydantic-settings, подключение роутеров и health-check.",
                "status": TaskStatus.DONE,
                "priority": TaskPriority.MEDIUM,
                "assignee": "bob@example.com",
                "due_in_days": -7,
                "created_by": "alice@example.com",
                "comments": [],
            },
            {
                "title": "Настроить окружение фронтенда (Vite + React)",
                "description": "Создать проект Vite, подключить TypeScript, роутинг и базовую дизайн-систему.",
                "status": TaskStatus.DONE,
                "priority": TaskPriority.LOW,
                "assignee": "carol@example.com",
                "due_in_days": -5,
                "created_by": "carol@example.com",
                "comments": [],
            },
        ],
    },
    {
        "name": "Маркетинг и запуск",
        "description": (
            "Подготовка запуска TaskFlow на рынок: контент, кампании в соцсетях, "
            "email-рассылки и исследование аудитории."
        ),
        "color": "#ec4899",
        "owner": "alice@example.com",
        "members": [
            ("alice@example.com", MemberRole.OWNER),
            ("bob@example.com", MemberRole.MEMBER),
        ],
        "tasks": [
            {
                "title": "Составить план запуска в соцсетях",
                "description": "Календарь публикаций на две недели: анонсы, демо доски задач и истории команды.",
                "status": TaskStatus.TODO,
                "priority": TaskPriority.HIGH,
                "assignee": "bob@example.com",
                "due_in_days": 3,
                "created_by": "alice@example.com",
                "comments": [
                    ("alice@example.com", "Сфокусируемся на LinkedIn и Telegram."),
                    ("bob@example.com", "Подготовлю календарь публикаций на две недели."),
                ],
            },
            {
                "title": "Подготовить пресс-релиз",
                "description": "Короткий текст о запуске TaskFlow для отраслевых медиа и партнёров.",
                "status": TaskStatus.TODO,
                "priority": TaskPriority.MEDIUM,
                "assignee": None,
                "due_in_days": 12,
                "created_by": "alice@example.com",
                "comments": [],
            },
            {
                "title": "Написать серию статей для блога",
                "description": "Три материала о том, как небольшие команды управляют задачами и сроками.",
                "status": TaskStatus.IN_PROGRESS,
                "priority": TaskPriority.MEDIUM,
                "assignee": "bob@example.com",
                "due_in_days": -1,
                "created_by": "bob@example.com",
                "comments": [
                    ("bob@example.com", "Первая статья про управление задачами почти готова."),
                    ("alice@example.com", "Отлично, пришли черновик на вычитку."),
                ],
            },
            {
                "title": "Настроить email-рассылку для ранних пользователей",
                "description": "Письмо с приглашением, ссылкой на демо и короткой инструкцией по началу работы.",
                "status": TaskStatus.IN_PROGRESS,
                "priority": TaskPriority.URGENT,
                "assignee": "alice@example.com",
                "due_in_days": 2,
                "created_by": "alice@example.com",
                "comments": [],
            },
            {
                "title": "Провести исследование целевой аудитории",
                "description": "Интервью с командами разработки и продакт-менеджерами о болях в планировании.",
                "status": TaskStatus.DONE,
                "priority": TaskPriority.LOW,
                "assignee": "alice@example.com",
                "due_in_days": -8,
                "created_by": "alice@example.com",
                "comments": [
                    ("alice@example.com", "Собрала интервью с десятью командами."),
                    ("bob@example.com", "Добавлю ключевые выводы в презентацию."),
                ],
            },
        ],
    },
]


def _get_or_create_user(db: Session, spec: dict[str, str | None]) -> tuple[User, bool]:
    email = spec["email"]
    assert email is not None
    user = db.scalar(select(User).where(User.email == email))
    if user is not None:
        return user, False
    user = User(
        email=email,
        name=spec["name"],
        hashed_password=hash_password(DEFAULT_PASSWORD),
        bio=spec.get("bio"),
        avatar_url=spec.get("avatar_url"),
    )
    db.add(user)
    db.flush()
    return user, True


def _get_or_create_project(
    db: Session, spec: dict[str, Any], users: dict[str, User]
) -> tuple[Project, bool]:
    project = db.scalar(select(Project).where(Project.name == spec["name"]))
    created = False
    if project is None:
        owner = users[spec["owner"]]
        project = Project(
            name=spec["name"],
            description=spec.get("description"),
            color=spec.get("color", "#6366f1"),
            owner_id=owner.id,
        )
        db.add(project)
        db.flush()
        created = True
    return project, created


def seed_demo_data(db: Session) -> dict[str, Any]:
    """Создать демо-данные TaskFlow (идемпотентно).

    Возвращает сводку: количество созданных за вызов сущностей и итоговые
    количества в базе.
    """
    now = datetime.now(timezone.utc)
    summary: dict[str, Any] = {
        "users_created": 0,
        "projects_created": 0,
        "memberships_created": 0,
        "tasks_created": 0,
        "comments_created": 0,
        "demo_accounts": [],
    }

    users: dict[str, User] = {}
    for user_spec in DEMO_USERS:
        user, created = _get_or_create_user(db, user_spec)
        users[user.email] = user
        if created:
            summary["users_created"] += 1

    for project_spec in DEMO_PROJECTS:
        project, project_created = _get_or_create_project(db, project_spec, users)
        if project_created:
            summary["projects_created"] += 1

        for email, role in project_spec["members"]:
            user = users[email]
            membership = db.scalar(
                select(ProjectMember).where(
                    ProjectMember.project_id == project.id,
                    ProjectMember.user_id == user.id,
                )
            )
            if membership is None:
                db.add(
                    ProjectMember(
                        project_id=project.id,
                        user_id=user.id,
                        role=role,
                    )
                )
                summary["memberships_created"] += 1

        existing_tasks = db.scalars(
            select(Task).where(Task.project_id == project.id)
        ).all()
        tasks_by_title = {task.title: task for task in existing_tasks}
        next_positions: dict[TaskStatus, int] = {}
        for task in existing_tasks:
            next_positions[task.status] = max(
                next_positions.get(task.status, 0), task.position + 1
            )

        for index, task_spec in enumerate(project_spec["tasks"]):
            task = tasks_by_title.get(task_spec["title"])
            if task is None:
                status = task_spec["status"]
                position = next_positions.get(status, 0)
                next_positions[status] = position + 1

                assignee_email = task_spec.get("assignee")
                created_by_email = task_spec["created_by"]
                task_created_at = now - timedelta(days=14 - index, hours=index)
                due_date = (
                    now + timedelta(days=task_spec["due_in_days"])
                    if task_spec.get("due_in_days") is not None
                    else None
                )
                task = Task(
                    project_id=project.id,
                    title=task_spec["title"],
                    description=task_spec.get("description"),
                    status=status,
                    priority=task_spec["priority"],
                    assignee_id=users[assignee_email].id if assignee_email else None,
                    due_date=due_date,
                    position=position,
                    created_by_id=users[created_by_email].id,
                    created_at=task_created_at,
                    updated_at=task_created_at,
                )
                db.add(task)
                db.flush()
                summary["tasks_created"] += 1
                tasks_by_title[task.title] = task

            existing_comment_bodies = set(
                db.scalars(
                    select(Comment.body).where(Comment.task_id == task.id)
                ).all()
            )
            for comment_index, (author_email, body) in enumerate(
                task_spec.get("comments", [])
            ):
                if body in existing_comment_bodies:
                    continue
                comment_time = now - timedelta(days=2) + timedelta(
                    minutes=comment_index * 30
                )
                db.add(
                    Comment(
                        task_id=task.id,
                        author_id=users[author_email].id,
                        body=body,
                        created_at=comment_time,
                        updated_at=comment_time,
                    )
                )
                existing_comment_bodies.add(body)
                summary["comments_created"] += 1

        db.flush()

    db.commit()

    summary["users_total"] = db.scalar(select(func.count()).select_from(User))
    summary["projects_total"] = db.scalar(select(func.count()).select_from(Project))
    summary["memberships_total"] = db.scalar(
        select(func.count()).select_from(ProjectMember)
    )
    summary["tasks_total"] = db.scalar(select(func.count()).select_from(Task))
    summary["comments_total"] = db.scalar(select(func.count()).select_from(Comment))
    summary["demo_accounts"] = [
        {
            "email": user["email"],
            "name": user["name"],
            "password": DEFAULT_PASSWORD,
        }
        for user in DEMO_USERS
    ]
    return summary


def main() -> dict[str, Any]:
    db = SessionLocal()
    try:
        summary = seed_demo_data(db)
        print("Демо-данные TaskFlow созданы/проверены:")
        print(
            f"  Пользователи: создано {summary['users_created']}, "
            f"всего {summary['users_total']}"
        )
        print(
            f"  Проекты: создано {summary['projects_created']}, "
            f"всего {summary['projects_total']}"
        )
        print(
            f"  Участники проектов: создано {summary['memberships_created']}, "
            f"всего {summary['memberships_total']}"
        )
        print(
            f"  Задачи: создано {summary['tasks_created']}, "
            f"всего {summary['tasks_total']}"
        )
        print(
            f"  Комментарии: создано {summary['comments_created']}, "
            f"всего {summary['comments_total']}"
        )
        print("Демо-аккаунты (пароль у всех: password123):")
        for account in summary["demo_accounts"]:
            print(f"  - {account['email']} — {account['name']}")
        return summary
    finally:
        db.close()


if __name__ == "__main__":
    main()
