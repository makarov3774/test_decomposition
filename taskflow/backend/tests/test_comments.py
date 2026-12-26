import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Comment


def test_create_and_list_comments_ordered(
    client: TestClient,
    db_session: Session,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    member = user_factory(email="member@example.com", name="Member")
    project = project_factory(owner=owner, members=[member])
    task = task_factory(project=project, created_by=owner, title="Task")
    owner_headers = auth_headers(owner)
    member_headers = auth_headers(member)

    created = client.post(
        f"/api/tasks/{task.id}/comments",
        headers=member_headers,
        json={"body": "First API comment"},
    )
    assert created.status_code == 201, created.text
    data = created.json()
    assert data["task_id"] == str(task.id)
    assert data["author_id"] == str(member.id)
    assert data["author"]["email"] == "member@example.com"
    assert data["body"] == "First API comment"
    assert data["id"]

    # Add comments with explicit timestamps to check ordering deterministically.
    base_time = datetime.now(timezone.utc) - timedelta(hours=2)
    early = Comment(
        task_id=task.id,
        author_id=owner.id,
        body="Early",
        created_at=base_time,
        updated_at=base_time,
    )
    late = Comment(
        task_id=task.id,
        author_id=owner.id,
        body="Late",
        created_at=base_time + timedelta(minutes=10),
        updated_at=base_time + timedelta(minutes=10),
    )
    db_session.add_all([early, late])
    db_session.commit()

    listed = client.get(f"/api/tasks/{task.id}/comments", headers=owner_headers)
    assert listed.status_code == 200, listed.text
    items = listed.json()
    bodies = [item["body"] for item in items]
    assert bodies[:2] == ["Early", "Late"]
    assert "First API comment" in bodies
    assert items[0]["author"]["id"] == str(owner.id)


def test_delete_comment_permissions(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    member = user_factory(email="member@example.com", name="Member")
    other_member = user_factory(email="other@example.com", name="Other")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    project = project_factory(owner=owner, members=[member, other_member])
    task = task_factory(project=project, created_by=owner, title="Task")
    owner_headers = auth_headers(owner)
    member_headers = auth_headers(member)
    other_headers = auth_headers(other_member)
    outsider_headers = auth_headers(outsider)

    # Another project member cannot delete someone else's comment.
    comment = client.post(
        f"/api/tasks/{task.id}/comments",
        headers=member_headers,
        json={"body": "Mine"},
    ).json()
    forbidden = client.delete(
        f"/api/comments/{comment['id']}", headers=other_headers
    )
    assert forbidden.status_code == 403
    assert (
        forbidden.json()["detail"]
        == "Only comment author or project owner can delete this comment"
    )

    # Non-member also cannot delete.
    outsider_delete = client.delete(
        f"/api/comments/{comment['id']}", headers=outsider_headers
    )
    assert outsider_delete.status_code == 403

    # Author can delete.
    author_delete = client.delete(
        f"/api/comments/{comment['id']}", headers=member_headers
    )
    assert author_delete.status_code == 204
    assert author_delete.content == b""

    # Project owner can delete any comment.
    comment2 = client.post(
        f"/api/tasks/{task.id}/comments",
        headers=member_headers,
        json={"body": "Owner will delete"},
    ).json()
    owner_delete = client.delete(
        f"/api/comments/{comment2['id']}", headers=owner_headers
    )
    assert owner_delete.status_code == 204

    missing = client.delete(
        f"/api/comments/{uuid.uuid4()}", headers=owner_headers
    )
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Comment not found"


def test_update_comment_only_author(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    member = user_factory(email="member@example.com", name="Member")
    other_member = user_factory(email="other@example.com", name="Other")
    project = project_factory(owner=owner, members=[member, other_member])
    task = task_factory(project=project, created_by=owner, title="Task")
    owner_headers = auth_headers(owner)
    member_headers = auth_headers(member)
    other_headers = auth_headers(other_member)

    comment = client.post(
        f"/api/tasks/{task.id}/comments",
        headers=member_headers,
        json={"body": "Original"},
    ).json()

    forbidden_member = client.patch(
        f"/api/comments/{comment['id']}",
        headers=other_headers,
        json={"body": "Hack"},
    )
    assert forbidden_member.status_code == 403
    assert (
        forbidden_member.json()["detail"]
        == "Only comment author can edit this comment"
    )

    forbidden_owner = client.patch(
        f"/api/comments/{comment['id']}",
        headers=owner_headers,
        json={"body": "Owner hack"},
    )
    assert forbidden_owner.status_code == 403

    updated = client.patch(
        f"/api/comments/{comment['id']}",
        headers=member_headers,
        json={"body": "Updated"},
    )
    assert updated.status_code == 200, updated.text
    data = updated.json()
    assert data["body"] == "Updated"
    assert data["author"]["id"] == str(member.id)

    missing = client.patch(
        f"/api/comments/{uuid.uuid4()}",
        headers=member_headers,
        json={"body": "Nope"},
    )
    assert missing.status_code == 404


def test_comment_access_and_validation(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
) -> None:
    owner = user_factory(email="owner@example.com", name="Owner")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    project = project_factory(owner=owner)
    task = task_factory(project=project, created_by=owner, title="Task")
    owner_headers = auth_headers(owner)
    outsider_headers = auth_headers(outsider)

    assert (
        client.get(f"/api/tasks/{task.id}/comments").status_code == 401
    )
    assert (
        client.get(
            f"/api/tasks/{task.id}/comments", headers=outsider_headers
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/tasks/{task.id}/comments",
            headers=outsider_headers,
            json={"body": "Nope"},
        ).status_code
        == 403
    )

    missing_id = uuid.uuid4()
    assert (
        client.get(
            f"/api/tasks/{missing_id}/comments", headers=owner_headers
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/tasks/{missing_id}/comments",
            headers=owner_headers,
            json={"body": "Nope"},
        ).status_code
        == 404
    )

    empty = client.post(
        f"/api/tasks/{task.id}/comments",
        headers=owner_headers,
        json={"body": ""},
    )
    assert empty.status_code == 422

    too_long = client.post(
        f"/api/tasks/{task.id}/comments",
        headers=owner_headers,
        json={"body": "x" * 5001},
    )
    assert too_long.status_code == 422
