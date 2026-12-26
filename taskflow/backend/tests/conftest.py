import os
from collections.abc import Callable, Generator

os.environ["DATABASE_URL"] = "sqlite:///:memory:"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models import MemberRole, Project, ProjectMember, Task, TaskPriority, TaskStatus, User

TEST_DATABASE_URL = "sqlite:///:memory:"

test_engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(
    bind=test_engine,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)


@pytest.fixture(autouse=True)
def _create_schema() -> Generator[None, None, None]:
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture
def db_session() -> Generator[Session, None, None]:
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


def _override_get_db() -> Generator[Session, None, None]:
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    app.dependency_overrides[get_db] = _override_get_db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def user_factory(db_session: Session) -> Callable[..., User]:
    def factory(
        db: Session | None = None,
        *,
        email: str = "user@example.com",
        name: str = "Test User",
        password: str = "password123",
        **overrides,
    ) -> User:
        session = db or db_session
        user = User(
            email=email,
            name=name,
            hashed_password=hash_password(password),
            **overrides,
        )
        session.add(user)
        session.commit()
        session.refresh(user)
        return user

    return factory


@pytest.fixture
def auth_headers() -> Callable[[User], dict[str, str]]:
    def factory(user: User) -> dict[str, str]:
        token = create_access_token(str(user.id))
        return {"Authorization": f"Bearer {token}"}

    return factory


@pytest.fixture
def project_factory(db_session: Session) -> Callable[..., Project]:
    def factory(
        db: Session | None = None,
        *,
        owner: User,
        name: str = "Test Project",
        description: str | None = "Project description",
        color: str = "#6366f1",
        members: list[User] | None = None,
        **overrides,
    ) -> Project:
        session = db or db_session
        project = Project(
            name=name,
            description=description,
            color=color,
            owner_id=owner.id,
            **overrides,
        )
        session.add(project)
        session.flush()
        session.add(ProjectMember(project_id=project.id, user_id=owner.id, role=MemberRole.OWNER))
        for member in members or []:
            if member.id == owner.id:
                continue
            session.add(
                ProjectMember(project_id=project.id, user_id=member.id, role=MemberRole.MEMBER)
            )
        session.commit()
        session.refresh(project)
        return project

    return factory


@pytest.fixture
def task_factory(db_session: Session) -> Callable[..., Task]:
    def factory(
        db: Session | None = None,
        *,
        project: Project,
        created_by: User | None = None,
        title: str = "Test Task",
        **overrides,
    ) -> Task:
        session = db or db_session
        values = {
            "project_id": project.id,
            "title": title,
            "status": TaskStatus.TODO,
            "priority": TaskPriority.MEDIUM,
            "position": 0,
            "created_by_id": created_by.id if created_by is not None else None,
        }
        values.update(overrides)
        task = Task(**values)
        session.add(task)
        session.commit()
        session.refresh(task)
        return task

    return factory
