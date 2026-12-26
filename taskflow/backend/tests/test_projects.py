import uuid
from datetime import datetime, timezone

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Comment, MemberRole, Project, ProjectMember, User


def _project_payload(name: str = "Website Redesign", **extra) -> dict:
    return {"name": name, **extra}


def _create_project(client: TestClient, headers: dict[str, str], **extra) -> dict:
    response = client.post("/api/projects", json=_project_payload(**extra), headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_create_project_crud_and_list(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
    db_session: Session,
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    alice_headers = auth_headers(alice)
    bob_headers = auth_headers(bob)

    created = _create_project(
        client,
        alice_headers,
        description="Новый сайт",
        color="#123456",
    )
    assert created["name"] == "Website Redesign"
    assert created["description"] == "Новый сайт"
    assert created["color"] == "#123456"
    assert created["owner_id"] == str(alice.id)
    assert created["role"] == "owner"
    assert created["members_count"] == 1
    assert created["tasks_count"] == 0
    assert len(created["members"]) == 1
    assert created["members"][0]["user"]["id"] == str(alice.id)
    assert created["members"][0]["role"] == "owner"

    # Проект, где alice — участник, и проект, где она не участник.
    shared = project_factory(owner=bob, name="Shared", members=[alice])
    project_factory(owner=bob, name="Private")
    task_factory(project=shared, created_by=bob, title="One")
    task_factory(project=shared, created_by=bob, title="Two")

    alice_project = db_session.get(Project, uuid.UUID(created["id"]))
    assert alice_project is not None
    alice_project.updated_at = datetime(2026, 1, 2, tzinfo=timezone.utc)
    shared.updated_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    db_session.commit()

    response = client.get("/api/projects", headers=alice_headers)
    assert response.status_code == 200
    items = response.json()
    assert [item["name"] for item in items] == ["Website Redesign", "Shared"]
    assert items[0]["role"] == "owner"
    assert items[0]["tasks_count"] == 0
    assert items[1]["role"] == "member"
    assert items[1]["members_count"] == 2
    assert items[1]["tasks_count"] == 2

    # Bob не видит чужой проект, но видит свои.
    bob_items = client.get("/api/projects", headers=bob_headers).json()
    assert {item["name"] for item in bob_items} == {"Shared", "Private"}
    assert all(item["role"] == "owner" for item in bob_items)

    assert client.get("/api/projects").status_code == 401


def test_project_detail_permissions(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    alice_headers = auth_headers(alice)
    bob_headers = auth_headers(bob)

    project = project_factory(owner=alice, name="Detail", members=[bob])

    response = client.get(f"/api/projects/{project.id}", headers=bob_headers)
    assert response.status_code == 200
    detail = response.json()
    assert detail["role"] == "member"
    assert detail["members_count"] == 2
    members = detail["members"]
    members_by_id = {member["user"]["id"]: member for member in members}
    assert set(members_by_id) == {str(alice.id), str(bob.id)}
    assert members_by_id[str(alice.id)]["role"] == "owner"
    assert members_by_id[str(bob.id)]["role"] == "member"
    assert set(members[0]["user"]) == {"id", "email", "name", "avatar_url"}

    members_response = client.get(
        f"/api/projects/{project.id}/members", headers=bob_headers
    )
    assert members_response.status_code == 200
    assert len(members_response.json()) == 2
    assert members_response.json()[0]["joined_at"] <= members_response.json()[1]["joined_at"]

    assert client.get(f"/api/projects/{project.id}").status_code == 401
    assert client.get(
        f"/api/projects/{project.id}", headers=auth_headers(outsider)
    ).status_code == 403
    assert client.get(
        f"/api/projects/{project.id}/members", headers=auth_headers(outsider)
    ).status_code == 403
    missing_id = uuid.uuid4()
    assert client.get(
        f"/api/projects/{missing_id}", headers=alice_headers
    ).status_code == 404
    assert client.get(
        f"/api/projects/{missing_id}/members", headers=alice_headers
    ).status_code == 404


def test_update_project_owner_only(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    db_session: Session,
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    alice_headers = auth_headers(alice)
    bob_headers = auth_headers(bob)

    project = project_factory(owner=alice, members=[bob])
    project.updated_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    db_session.commit()

    response = client.patch(
        f"/api/projects/{project.id}",
        json={"name": "Website v2", "description": None, "color": "#8b5cf6"},
        headers=alice_headers,
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["name"] == "Website v2"
    assert updated["description"] is None
    assert updated["color"] == "#8b5cf6"
    assert updated["role"] == "owner"
    assert updated["updated_at"] != "2026-01-01T00:00:00"

    # Частичное обновление не затирает остальные поля.
    response = client.patch(
        f"/api/projects/{project.id}", json={"name": "Only Name"}, headers=alice_headers
    )
    assert response.status_code == 200
    assert response.json()["name"] == "Only Name"
    assert response.json()["color"] == "#8b5cf6"
    assert response.json()["description"] is None

    # Пустое имя — ошибка валидации.
    assert client.patch(
        f"/api/projects/{project.id}", json={"name": ""}, headers=alice_headers
    ).status_code == 422

    assert client.patch(
        f"/api/projects/{project.id}", json={"name": "Hack"}, headers=bob_headers
    ).status_code == 403
    assert client.patch(
        f"/api/projects/{project.id}",
        json={"name": "Hack"},
        headers=auth_headers(outsider),
    ).status_code == 403
    assert client.patch(
        f"/api/projects/{uuid.uuid4()}", json={"name": "X"}, headers=alice_headers
    ).status_code == 404
    assert client.patch(
        f"/api/projects/{project.id}", json={"name": "X"}
    ).status_code == 401


def test_delete_project_cascades(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    task_factory,
    db_session: Session,
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    alice_headers = auth_headers(alice)
    bob_headers = auth_headers(bob)

    project = project_factory(owner=alice, members=[bob])
    project_id = project.id
    task = task_factory(project=project, created_by=alice, title="Task")
    db_session.add(Comment(task_id=task.id, author_id=bob.id, body="Comment"))
    db_session.commit()

    assert client.delete(
        f"/api/projects/{project_id}", headers=bob_headers
    ).status_code == 403
    assert client.delete(
        f"/api/projects/{project_id}", headers=auth_headers(outsider)
    ).status_code == 403
    assert client.delete(f"/api/projects/{project_id}").status_code == 401

    response = client.delete(f"/api/projects/{project_id}", headers=alice_headers)
    assert response.status_code == 204
    assert response.content == b""

    db_session.expire_all()
    assert db_session.get(Project, project_id) is None
    assert db_session.scalar(
        select(func.count(ProjectMember.user_id)).where(
            ProjectMember.project_id == project_id
        )
    ) == 0
    assert db_session.scalar(
        select(func.count()).select_from(Comment)
    ) == 0
    assert client.get(f"/api/projects/{project_id}", headers=alice_headers).status_code == 404


def test_invite_member(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    carol = user_factory(email="carol@example.com", name="Carol")
    alice_headers = auth_headers(alice)
    bob_headers = auth_headers(bob)

    project = project_factory(owner=alice)

    response = client.post(
        f"/api/projects/{project.id}/members",
        json={"email": "BOB@example.com"},
        headers=alice_headers,
    )
    assert response.status_code == 201
    member = response.json()
    assert member["user"]["id"] == str(bob.id)
    assert member["user"]["email"] == "bob@example.com"
    assert member["role"] == "member"
    assert "joined_at" in member

    # Повторное приглашение и попытка пригласить уже существующего owner.
    assert client.post(
        f"/api/projects/{project.id}/members",
        json={"email": "bob@example.com"},
        headers=alice_headers,
    ).status_code == 409
    assert client.post(
        f"/api/projects/{project.id}/members",
        json={"email": "alice@example.com"},
        headers=alice_headers,
    ).status_code == 409

    # Несуществующий email и невалидный email.
    assert client.post(
        f"/api/projects/{project.id}/members",
        json={"email": "nobody@example.com"},
        headers=alice_headers,
    ).status_code == 404
    assert client.post(
        f"/api/projects/{project.id}/members",
        json={"email": "not-an-email"},
        headers=alice_headers,
    ).status_code == 422

    # Не owner не может приглашать; без токена — 401.
    assert client.post(
        f"/api/projects/{project.id}/members",
        json={"email": "carol@example.com"},
        headers=bob_headers,
    ).status_code == 403
    assert client.post(
        f"/api/projects/{project.id}/members",
        json={"email": "carol@example.com"},
    ).status_code == 401

    detail = client.get(f"/api/projects/{project.id}", headers=alice_headers).json()
    assert detail["members_count"] == 2
    assert {m["user"]["email"] for m in detail["members"]} == {
        "alice@example.com",
        "bob@example.com",
    }


def test_update_member_role_and_last_owner_protection(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    db_session: Session,
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    carol = user_factory(email="carol@example.com", name="Carol")
    alice_headers = auth_headers(alice)
    bob_headers = auth_headers(bob)
    carol_headers = auth_headers(carol)

    project = project_factory(owner=alice, members=[bob, carol])

    # Единственного owner нельзя понизить.
    response = client.patch(
        f"/api/projects/{project.id}/members/{alice.id}",
        json={"role": "member"},
        headers=alice_headers,
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Project must have at least one owner"

    # Участник не может менять роли.
    assert client.patch(
        f"/api/projects/{project.id}/members/{bob.id}",
        json={"role": "owner"},
        headers=carol_headers,
    ).status_code == 403

    # Owner повышает bob до owner.
    response = client.patch(
        f"/api/projects/{project.id}/members/{bob.id}",
        json={"role": "owner"},
        headers=alice_headers,
    )
    assert response.status_code == 200
    assert response.json()["role"] == "owner"
    assert response.json()["user"]["id"] == str(bob.id)

    # Теперь bob может обновлять проект.
    assert client.patch(
        f"/api/projects/{project.id}",
        json={"name": "Renamed by Bob"},
        headers=bob_headers,
    ).status_code == 200

    # Alice можно понизить, так как owner теперь двое; owner_id проекта
    # остаётся согласованным с ролью owner.
    response = client.patch(
        f"/api/projects/{project.id}/members/{alice.id}",
        json={"role": "member"},
        headers=bob_headers,
    )
    assert response.status_code == 200
    assert response.json()["role"] == "member"
    db_session.expire_all()
    reloaded = db_session.get(Project, project.id)
    assert reloaded is not None
    assert reloaded.owner_id == bob.id

    # Bob теперь последний owner — его нельзя понизить или удалить.
    assert client.patch(
        f"/api/projects/{project.id}/members/{bob.id}",
        json={"role": "member"},
        headers=bob_headers,
    ).status_code == 400
    assert client.delete(
        f"/api/projects/{project.id}/members/{bob.id}", headers=bob_headers
    ).status_code == 400

    # Несуществующий участник.
    assert client.patch(
        f"/api/projects/{project.id}/members/{uuid.uuid4()}",
        json={"role": "member"},
        headers=bob_headers,
    ).status_code == 404


def test_remove_member_and_leave_project(
    client: TestClient,
    user_factory,
    auth_headers,
    project_factory,
    db_session: Session,
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob")
    carol = user_factory(email="carol@example.com", name="Carol")
    outsider = user_factory(email="outsider@example.com", name="Outsider")
    alice_headers = auth_headers(alice)
    bob_headers = auth_headers(bob)
    carol_headers = auth_headers(carol)

    project = project_factory(owner=alice, members=[bob, carol])

    # Участник не может удалить другого участника.
    assert client.delete(
        f"/api/projects/{project.id}/members/{carol.id}", headers=bob_headers
    ).status_code == 403
    # Не-участник не может ничего удалить.
    assert client.delete(
        f"/api/projects/{project.id}/members/{carol.id}",
        headers=auth_headers(outsider),
    ).status_code == 403

    # Участник может выйти сам.
    response = client.delete(
        f"/api/projects/{project.id}/members/{bob.id}", headers=bob_headers
    )
    assert response.status_code == 204
    assert response.content == b""
    assert client.get(f"/api/projects/{project.id}", headers=bob_headers).status_code == 403

    # Owner удаляет участника.
    assert client.delete(
        f"/api/projects/{project.id}/members/{bob.id}", headers=alice_headers
    ).status_code == 404
    assert client.delete(
        f"/api/projects/{project.id}/members/{carol.id}", headers=alice_headers
    ).status_code == 204
    assert client.get(
        f"/api/projects/{project.id}/members", headers=alice_headers
    ).json()[0]["user"]["id"] == str(alice.id)
    assert client.get(
        f"/api/projects/{project.id}", headers=carol_headers
    ).status_code == 403

    # Последний owner не может выйти.
    assert client.delete(
        f"/api/projects/{project.id}/members/{alice.id}", headers=alice_headers
    ).status_code == 400

    # Owner уходит, когда есть второй owner: владение передаётся ему.
    bob_membership = ProjectMember(
        project_id=project.id, user_id=bob.id, role=MemberRole.OWNER
    )
    db_session.add(bob_membership)
    db_session.commit()

    response = client.delete(
        f"/api/projects/{project.id}/members/{alice.id}", headers=alice_headers
    )
    assert response.status_code == 204
    db_session.expire_all()
    reloaded = db_session.get(Project, project.id)
    assert reloaded is not None
    assert reloaded.owner_id == bob.id
    assert client.get(f"/api/projects/{project.id}", headers=bob_headers).status_code == 200
    assert client.get(f"/api/projects/{project.id}", headers=alice_headers).status_code == 403
