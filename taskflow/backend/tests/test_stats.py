import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient


def test_stats_empty_project(client: TestClient, user_factory, auth_headers, project_factory):
    owner = user_factory(email="owner@example.com", name="Owner")
    project = project_factory(owner=owner)

    response = client.get(
        f"/api/projects/{project.id}/stats",
        headers=auth_headers(owner),
    )

    assert response.status_code == 200
    assert response.json() == {
        "total_tasks": 0,
        "by_status": {"todo": 0, "in_progress": 0, "done": 0},
        "by_priority": {"low": 0, "medium": 0, "high": 0, "urgent": 0},
        "overdue_count": 0,
        "completion_rate": 0.0,
        "unassigned_count": 0,
        "by_assignee": [],
        "due_soon_count": 0,
    }


def test_stats_calculations(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
):
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    carol = user_factory(email="carol@example.com", name="Carol")
    project = project_factory(owner=alice, members=[bob, carol])

    now = datetime.now(timezone.utc)

    # Bob: 3 задачи, одна просрочена, одна done с прошедшим сроком.
    task_factory(
        project=project,
        created_by=alice,
        title="Bob overdue todo",
        status="todo",
        priority="high",
        assignee_id=bob.id,
        due_date=now - timedelta(days=2),
    )
    task_factory(
        project=project,
        created_by=alice,
        title="Bob in progress due soon",
        status="in_progress",
        priority="urgent",
        assignee_id=bob.id,
        due_date=now + timedelta(days=2),
    )
    task_factory(
        project=project,
        created_by=alice,
        title="Bob done overdue by date",
        status="done",
        priority="medium",
        assignee_id=bob.id,
        due_date=now - timedelta(days=2),
    )

    # Alice: 3 задачи, включая done в окне due soon (не должна попасть в due_soon).
    task_factory(
        project=project,
        created_by=alice,
        title="Alice todo far due",
        status="todo",
        priority="low",
        assignee_id=alice.id,
        due_date=now + timedelta(days=10),
    )
    task_factory(
        project=project,
        created_by=alice,
        title="Alice done no due",
        status="done",
        priority="high",
        assignee_id=alice.id,
        due_date=None,
    )
    task_factory(
        project=project,
        created_by=alice,
        title="Alice done due soon ignored",
        status="done",
        priority="low",
        assignee_id=alice.id,
        due_date=now + timedelta(days=1),
    )

    # Carol: 1 задача без срока.
    task_factory(
        project=project,
        created_by=alice,
        title="Carol todo",
        status="todo",
        priority="low",
        assignee_id=carol.id,
        due_date=None,
    )

    # Задача без исполнителя со сроком в ближайшие 7 дней.
    task_factory(
        project=project,
        created_by=alice,
        title="Unassigned due soon",
        status="in_progress",
        priority="low",
        assignee_id=None,
        due_date=now + timedelta(hours=1),
    )

    response = client.get(
        f"/api/projects/{project.id}/stats",
        headers=auth_headers(alice),
    )

    assert response.status_code == 200
    data = response.json()

    assert data["total_tasks"] == 8
    assert data["by_status"] == {"todo": 3, "in_progress": 2, "done": 3}
    assert data["by_priority"] == {"low": 4, "medium": 1, "high": 2, "urgent": 1}
    assert data["overdue_count"] == 1
    assert data["completion_rate"] == 37.5
    assert data["unassigned_count"] == 1
    assert data["due_soon_count"] == 2

    assert [item["user"]["name"] for item in data["by_assignee"]] == [
        "Alice",
        "Bob",
        "Carol",
    ]

    alice_stats, bob_stats, carol_stats = data["by_assignee"]
    assert alice_stats == {
        "user": {
            "id": str(alice.id),
            "email": "alice@example.com",
            "name": "Alice",
            "avatar_url": None,
        },
        "total": 3,
        "todo": 1,
        "in_progress": 0,
        "done": 2,
        "overdue": 0,
    }
    assert bob_stats == {
        "user": {
            "id": str(bob.id),
            "email": "bob@example.com",
            "name": "Bob",
            "avatar_url": None,
        },
        "total": 3,
        "todo": 1,
        "in_progress": 1,
        "done": 1,
        "overdue": 1,
    }
    assert carol_stats == {
        "user": {
            "id": str(carol.id),
            "email": "carol@example.com",
            "name": "Carol",
            "avatar_url": None,
        },
        "total": 1,
        "todo": 1,
        "in_progress": 0,
        "done": 0,
        "overdue": 0,
    }


def test_stats_access_control(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
):
    owner = user_factory(email="owner@example.com", name="Owner")
    stranger = user_factory(email="stranger@example.com", name="Stranger")
    project = project_factory(owner=owner)

    no_token = client.get(f"/api/projects/{project.id}/stats")
    assert no_token.status_code == 401

    forbidden = client.get(
        f"/api/projects/{project.id}/stats",
        headers=auth_headers(stranger),
    )
    assert forbidden.status_code == 403
    assert forbidden.json() == {"detail": "Not a project member"}

    missing = client.get(
        f"/api/projects/{uuid.uuid4()}/stats",
        headers=auth_headers(owner),
    )
    assert missing.status_code == 404
    assert missing.json() == {"detail": "Project not found"}
