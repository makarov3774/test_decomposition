import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Comment, TaskPriority, TaskStatus


def _task_by_id(client: TestClient, headers: dict[str, str], task_id: str) -> dict:
    response = client.get(f"/api/tasks/{task_id}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_create_task_defaults_and_column_positions(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    project = project_factory(owner=owner)
    headers = auth_headers(owner)

    first = client.post(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "First task"},
    )
    assert first.status_code == 201, first.text
    first_data = first.json()
    assert first_data["title"] == "First task"
    assert first_data["status"] == "todo"
    assert first_data["priority"] == "medium"
    assert first_data["position"] == 0
    assert first_data["assignee"] is None
    assert first_data["created_by_id"] == str(owner.id)
    assert first_data["comments_count"] == 0

    second = client.post(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Second task"},
    )
    assert second.status_code == 201
    assert second.json()["position"] == 1

    in_progress = client.post(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Doing", "status": "in_progress"},
    )
    assert in_progress.status_code == 201
    assert in_progress.json()["position"] == 0

    fetched = _task_by_id(client, headers, first_data["id"])
    assert fetched["id"] == first_data["id"]
    assert fetched["comments_count"] == 0

    comment_response = client.post(
        f"/api/tasks/{first_data['id']}/comments",
        headers=headers,
        json={"body": "Count me"},
    )
    assert comment_response.status_code == 201
    assert _task_by_id(client, headers, first_data["id"])["comments_count"] == 1
    listed = client.get(f"/api/projects/{project.id}/tasks", headers=headers).json()
    counts_by_id = {item["id"]: item["comments_count"] for item in listed}
    assert counts_by_id[first_data["id"]] == 1
    assert counts_by_id[second.json()["id"]] == 0


def test_create_task_with_assignee_and_due_date(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    member = user_factory(email="member@example.com", name="Member")
    project = project_factory(owner=owner, members=[member])
    headers = auth_headers(owner)

    due = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
    response = client.post(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        json={
            "title": "Assigned task",
            "description": "Details",
            "status": "todo",
            "priority": "high",
            "assignee_id": str(member.id),
            "due_date": due,
        },
    )
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["assignee_id"] == str(member.id)
    assert data["assignee"]["email"] == "member@example.com"
    assert data["priority"] == "high"
    assert data["description"] == "Details"
    assert data["due_date"] is not None


def test_assign_non_member_returns_400(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    project = project_factory(owner=owner)
    headers = auth_headers(owner)

    response = client.post(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Bad assignee", "assignee_id": str(outsider.id)},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Assignee must be a project member"

    task = client.post(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        json={"title": "Valid"},
    ).json()
    patch_response = client.patch(
        f"/api/tasks/{task['id']}",
        headers=headers,
        json={"assignee_id": str(outsider.id)},
    )
    assert patch_response.status_code == 400
    assert patch_response.json()["detail"] == "Assignee must be a project member"


def test_task_access_control_and_not_found(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    project = project_factory(owner=owner)
    task = task_factory(project=project, created_by=owner, title="Private")
    owner_headers = auth_headers(owner)
    outsider_headers = auth_headers(outsider)

    assert (
        client.get(
            f"/api/projects/{project.id}/tasks", headers=outsider_headers
        ).status_code
        == 403
    )
    assert (
        client.get(f"/api/tasks/{task.id}", headers=outsider_headers).status_code == 403
    )
    assert (
        client.patch(
            f"/api/tasks/{task.id}", headers=outsider_headers, json={"title": "Hack"}
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/tasks/{task.id}", headers=outsider_headers
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/tasks/{task.id}/move",
            headers=outsider_headers,
            json={"status": "done", "position": 0},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/projects/{project.id}/tasks",
            headers=outsider_headers,
            json={"title": "Nope"},
        ).status_code
        == 403
    )

    missing_project_task = client.get(
        "/api/projects/00000000-0000-0000-0000-000000000000/tasks",
        headers=owner_headers,
    )
    assert missing_project_task.status_code == 404

    missing_task_headers = owner_headers
    missing_id = "00000000-0000-0000-0000-000000000000"
    assert (
        client.get(f"/api/tasks/{missing_id}", headers=missing_task_headers).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/tasks/{missing_id}",
            headers=missing_task_headers,
            json={"title": "X"},
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/tasks/{missing_id}", headers=missing_task_headers
        ).status_code
        == 404
    )
    assert client.get(f"/api/tasks/{task.id}").status_code == 401


def test_list_tasks_sorting_by_status_and_position(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    project = project_factory(owner=owner)
    headers = auth_headers(owner)

    done = task_factory(
        project=project, created_by=owner, title="Done", status=TaskStatus.DONE, position=0
    )
    todo2 = task_factory(
        project=project, created_by=owner, title="Todo 2", status=TaskStatus.TODO, position=1
    )
    progress = task_factory(
        project=project,
        created_by=owner,
        title="Progress",
        status=TaskStatus.IN_PROGRESS,
        position=0,
    )
    todo1 = task_factory(
        project=project, created_by=owner, title="Todo 1", status=TaskStatus.TODO, position=0
    )

    response = client.get(f"/api/projects/{project.id}/tasks", headers=headers)
    assert response.status_code == 200
    titles = [item["title"] for item in response.json()]
    assert titles == ["Todo 1", "Todo 2", "Progress", "Done"]
    assert [item["id"] for item in response.json()] == [
        str(todo1.id),
        str(todo2.id),
        str(progress.id),
        str(done.id),
    ]


def test_task_filters_and_combinations(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    member = user_factory(email="member@example.com", name="Member")
    project = project_factory(owner=owner, members=[member])
    headers = auth_headers(owner)

    now = datetime.now(timezone.utc)
    past = now - timedelta(days=1)
    future = now + timedelta(days=3)

    overdue_task = task_factory(
        project=project,
        created_by=owner,
        title="Fix login bug",
        description="Auth flow",
        status=TaskStatus.TODO,
        priority=TaskPriority.HIGH,
        assignee_id=member.id,
        due_date=past,
        position=0,
    )
    future_task = task_factory(
        project=project,
        created_by=owner,
        title="Update landing page",
        description="Hero section",
        status=TaskStatus.IN_PROGRESS,
        priority=TaskPriority.MEDIUM,
        assignee_id=member.id,
        due_date=future,
        position=0,
    )
    done_task = task_factory(
        project=project,
        created_by=owner,
        title="Write docs",
        description="Install guide",
        status=TaskStatus.DONE,
        priority=TaskPriority.LOW,
        assignee_id=owner.id,
        due_date=past,
        position=0,
    )
    urgent_task = task_factory(
        project=project,
        created_by=owner,
        title="Refactor API",
        description="Login endpoint cleanup",
        status=TaskStatus.TODO,
        priority=TaskPriority.URGENT,
        assignee_id=None,
        due_date=None,
        position=1,
    )

    def ids(**params: str) -> set[str]:
        response = client.get(
            f"/api/projects/{project.id}/tasks", headers=headers, params=params
        )
        assert response.status_code == 200, response.text
        return {item["id"] for item in response.json()}

    assert ids(search="LOGIN") == {str(overdue_task.id), str(urgent_task.id)}
    assert ids(search="hero") == {str(future_task.id)}
    assert ids(status="todo") == {str(overdue_task.id), str(urgent_task.id)}
    assert ids(status="done") == {str(done_task.id)}
    assert ids(priority="high") == {str(overdue_task.id)}
    assert ids(assignee_id=str(member.id)) == {
        str(overdue_task.id),
        str(future_task.id),
    }
    assert ids(overdue="true") == {str(overdue_task.id)}
    assert ids(overdue="false") == {
        str(overdue_task.id),
        str(future_task.id),
        str(done_task.id),
        str(urgent_task.id),
    }
    assert ids(status="todo", priority="urgent") == {str(urgent_task.id)}
    assert ids(search="login", status="todo", assignee_id=str(member.id)) == {
        str(overdue_task.id)
    }
    assert ids(status="todo", overdue="true", priority="high") == {
        str(overdue_task.id)
    }

    assert (
        client.get(
            f"/api/projects/{project.id}/tasks",
            headers=headers,
            params={"status": "invalid"},
        ).status_code
        == 422
    )
    assert (
        client.get(
            f"/api/projects/{project.id}/tasks",
            headers=headers,
            params={"priority": "invalid"},
        ).status_code
        == 422
    )
    assert (
        client.get(
            f"/api/projects/{project.id}/tasks",
            headers=headers,
            params={"assignee_id": "not-a-uuid"},
        ).status_code
        == 422
    )


def test_patch_partial_and_explicit_null(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    member = user_factory(email="member@example.com", name="Member")
    project = project_factory(owner=owner, members=[member])
    headers = auth_headers(owner)
    due = datetime.now(timezone.utc) + timedelta(days=2)
    task = task_factory(
        project=project,
        created_by=owner,
        title="Original",
        description="Original description",
        priority=TaskPriority.LOW,
        assignee_id=member.id,
        due_date=due,
    )

    response = client.patch(
        f"/api/tasks/{task.id}",
        headers=headers,
        json={"title": "Renamed"},
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["title"] == "Renamed"
    assert data["description"] == "Original description"
    assert data["assignee_id"] == str(member.id)
    assert data["priority"] == "low"

    cleared = client.patch(
        f"/api/tasks/{task.id}",
        headers=headers,
        json={"description": None, "assignee_id": None, "due_date": None},
    )
    assert cleared.status_code == 200, cleared.text
    cleared_data = cleared.json()
    assert cleared_data["description"] is None
    assert cleared_data["assignee_id"] is None
    assert cleared_data["assignee"] is None
    assert cleared_data["due_date"] is None

    reassigned = client.patch(
        f"/api/tasks/{task.id}",
        headers=headers,
        json={"assignee_id": str(member.id), "priority": "urgent"},
    )
    assert reassigned.status_code == 200
    reassigned_data = reassigned.json()
    assert reassigned_data["assignee"]["id"] == str(member.id)
    assert reassigned_data["priority"] == "urgent"


def test_patch_status_change_moves_to_end_and_reindexes(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    project = project_factory(owner=owner)
    headers = auth_headers(owner)

    todo_a = task_factory(
        project=project, created_by=owner, title="A", status=TaskStatus.TODO, position=0
    )
    todo_b = task_factory(
        project=project, created_by=owner, title="B", status=TaskStatus.TODO, position=1
    )
    progress_c = task_factory(
        project=project,
        created_by=owner,
        title="C",
        status=TaskStatus.IN_PROGRESS,
        position=0,
    )
    progress_d = task_factory(
        project=project,
        created_by=owner,
        title="D",
        status=TaskStatus.IN_PROGRESS,
        position=1,
    )

    response = client.patch(
        f"/api/tasks/{todo_a.id}", headers=headers, json={"status": "in_progress"}
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["status"] == "in_progress"
    assert data["position"] == 2

    todo_items = client.get(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        params={"status": "todo"},
    ).json()
    assert [(item["title"], item["position"]) for item in todo_items] == [("B", 0)]

    progress_items = client.get(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        params={"status": "in_progress"},
    ).json()
    assert [(item["title"], item["position"]) for item in progress_items] == [
        ("C", 0),
        ("D", 1),
        ("A", 2),
    ]
    assert str(todo_b.id) == todo_items[0]["id"]
    assert [str(progress_c.id), str(progress_d.id)] == [
        item["id"] for item in progress_items[:2]
    ]

    reordered = client.patch(
        f"/api/tasks/{todo_a.id}", headers=headers, json={"position": 0}
    )
    assert reordered.status_code == 200, reordered.text
    assert reordered.json()["position"] == 0
    assert reordered.json()["status"] == "in_progress"
    progress_items = client.get(
        f"/api/projects/{project.id}/tasks",
        headers=headers,
        params={"status": "in_progress"},
    ).json()
    assert [(item["title"], item["position"]) for item in progress_items] == [
        ("A", 0),
        ("C", 1),
        ("D", 2),
    ]


def test_move_between_columns_and_reorder(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    project = project_factory(owner=owner)
    headers = auth_headers(owner)

    todo_a = task_factory(
        project=project, created_by=owner, title="A", status=TaskStatus.TODO, position=0
    )
    todo_b = task_factory(
        project=project, created_by=owner, title="B", status=TaskStatus.TODO, position=1
    )
    progress_c = task_factory(
        project=project,
        created_by=owner,
        title="C",
        status=TaskStatus.IN_PROGRESS,
        position=0,
    )
    progress_d = task_factory(
        project=project,
        created_by=owner,
        title="D",
        status=TaskStatus.IN_PROGRESS,
        position=1,
    )

    def move(task_id, new_status: str, position: int):
        response = client.post(
            f"/api/tasks/{task_id}/move",
            headers=headers,
            json={"status": new_status, "position": position},
        )
        assert response.status_code == 200, response.text
        return response.json()

    # Move B between C and D.
    moved = move(todo_b.id, "in_progress", 1)
    assert moved["status"] == "in_progress"
    assert moved["position"] == 1

    def column(status_name: str):
        items = client.get(
            f"/api/projects/{project.id}/tasks",
            headers=headers,
            params={"status": status_name},
        ).json()
        return [(item["title"], item["position"]) for item in items]

    assert column("todo") == [("A", 0)]
    assert column("in_progress") == [("C", 0), ("B", 1), ("D", 2)]

    # Reorder inside the same column.
    moved = move(todo_b.id, "in_progress", 0)
    assert moved["position"] == 0
    assert column("in_progress") == [("B", 0), ("C", 1), ("D", 2)]

    # Position beyond column length is clamped to the end.
    moved = move(todo_b.id, "in_progress", 99)
    assert moved["position"] == 2
    assert column("in_progress") == [("C", 0), ("D", 1), ("B", 2)]

    # Move C from in_progress to the start of todo.
    moved = move(progress_c.id, "todo", 0)
    assert moved["status"] == "todo"
    assert moved["position"] == 0
    assert column("todo") == [("C", 0), ("A", 1)]
    assert column("in_progress") == [("D", 0), ("B", 1)]

    # Move B to done at index 0.
    move(todo_b.id, "done", 0)
    assert column("in_progress") == [("D", 0)]
    assert column("done") == [("B", 0)]

    assert (
        client.post(
            f"/api/tasks/{todo_a.id}/move",
            headers=headers,
            json={"status": "todo", "position": -1},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/tasks/{todo_a.id}/move",
            headers=headers,
            json={"status": "bad", "position": 0},
        ).status_code
        == 422
    )
    assert todo_a.id is not None and progress_d.id is not None


def test_delete_task_cascades_comments(
    client: TestClient,
    db_session: Session,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    project = project_factory(owner=owner)
    task = task_factory(project=project, created_by=owner, title="Delete me")
    headers = auth_headers(owner)

    comment_response = client.post(
        f"/api/tasks/{task.id}/comments",
        headers=headers,
        json={"body": "Will be removed"},
    )
    assert comment_response.status_code == 201
    comment_id = comment_response.json()["id"]

    delete_response = client.delete(f"/api/tasks/{task.id}", headers=headers)
    assert delete_response.status_code == 204
    assert delete_response.content == b""

    assert client.get(f"/api/tasks/{task.id}", headers=headers).status_code == 404
    db_session.expire_all()
    assert db_session.get(Comment, uuid.UUID(comment_id)) is None
