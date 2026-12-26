from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.models import User


def test_get_profile(client: TestClient, user_factory, auth_headers) -> None:
    user = user_factory(email="alice@example.com", name="Alice", bio="Hello")
    response = client.get("/api/users/me", headers=auth_headers(user))
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(user.id)
    assert body["email"] == "alice@example.com"
    assert body["bio"] == "Hello"
    assert "hashed_password" not in body


def test_get_profile_unauthorized(client: TestClient) -> None:
    response = client.get("/api/users/me")
    assert response.status_code == 401


def test_update_profile(client: TestClient, user_factory, auth_headers) -> None:
    user = user_factory(email="alice@example.com", name="Alice")
    response = client.patch(
        "/api/users/me",
        headers=auth_headers(user),
        json={
            "name": "Alice Cooper",
            "bio": "Product designer",
            "avatar_url": "https://example.com/a.png",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Alice Cooper"
    assert body["bio"] == "Product designer"
    assert body["avatar_url"] == "https://example.com/a.png"
    assert "hashed_password" not in body


def test_update_profile_email(client: TestClient, user_factory, auth_headers) -> None:
    user = user_factory(email="alice@example.com", name="Alice")
    response = client.patch(
        "/api/users/me",
        headers=auth_headers(user),
        json={"email": "Alice.New@Example.COM"},
    )
    assert response.status_code == 200
    assert response.json()["email"] == "alice.new@example.com"


def test_update_profile_email_conflict(
    client: TestClient, user_factory, auth_headers, db_session: Session
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    user_factory(email="bob@example.com", name="Bob")
    response = client.patch(
        "/api/users/me",
        headers=auth_headers(alice),
        json={"email": "BOB@example.com"},
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "Email already registered"
    db_session.refresh(alice)
    assert alice.email == "alice@example.com"


def test_update_profile_same_email_allowed(
    client: TestClient, user_factory, auth_headers
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    response = client.patch(
        "/api/users/me",
        headers=auth_headers(alice),
        json={"email": "alice@example.com", "name": "Alice Updated"},
    )
    assert response.status_code == 200
    assert response.json()["name"] == "Alice Updated"


def test_change_password_and_login_with_new(
    client: TestClient, user_factory, auth_headers, db_session: Session
) -> None:
    user = user_factory(email="alice@example.com", password="password123")
    response = client.post(
        "/api/users/me/password",
        headers=auth_headers(user),
        json={"current_password": "password123", "new_password": "newpassword456"},
    )
    assert response.status_code == 204
    assert response.content == b""

    db_session.refresh(user)
    assert verify_password("newpassword456", user.hashed_password)
    assert not verify_password("password123", user.hashed_password)

    old_login = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "password123"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "newpassword456"},
    )
    assert new_login.status_code == 200


def test_change_password_wrong_current(
    client: TestClient, user_factory, auth_headers, db_session: Session
) -> None:
    user = user_factory(email="alice@example.com", password="password123")
    response = client.post(
        "/api/users/me/password",
        headers=auth_headers(user),
        json={"current_password": "wrongpassword", "new_password": "newpassword456"},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Current password is incorrect"
    db_session.refresh(user)
    assert verify_password("password123", user.hashed_password)


def test_change_password_too_short(client: TestClient, user_factory, auth_headers) -> None:
    user = user_factory(email="alice@example.com", password="password123")
    response = client.post(
        "/api/users/me/password",
        headers=auth_headers(user),
        json={"current_password": "password123", "new_password": "short"},
    )
    assert response.status_code == 422


def test_search_users(client: TestClient, user_factory, auth_headers) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    bob = user_factory(email="bob@example.com", name="Bob Smith")
    user_factory(email="carol@example.com", name="Carol")

    response = client.get("/api/users?search=BOB", headers=auth_headers(alice))
    assert response.status_code == 200
    users = response.json()
    assert len(users) == 1
    assert users[0]["id"] == str(bob.id)
    assert users[0]["email"] == "bob@example.com"
    assert "hashed_password" not in users[0]


def test_search_users_by_email(client: TestClient, user_factory, auth_headers) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    user_factory(email="bob@example.com", name="Bob")
    response = client.get("/api/users?search=ALICE@", headers=auth_headers(alice))
    assert response.status_code == 200
    emails = [u["email"] for u in response.json()]
    assert "alice@example.com" not in emails


def test_search_users_excludes_current_and_limited(
    client: TestClient, user_factory, auth_headers
) -> None:
    alice = user_factory(email="alice@example.com", name="Alice")
    for i in range(25):
        user_factory(email=f"user{i:02d}@example.com", name=f"User {i:02d}")
    response = client.get("/api/users?search=user", headers=auth_headers(alice))
    assert response.status_code == 200
    users = response.json()
    assert len(users) == 20
    assert all(u["email"] != "alice@example.com" for u in users)
    assert all("hashed_password" not in u for u in users)


def test_search_users_requires_auth(client: TestClient) -> None:
    response = client.get("/api/users?search=bob")
    assert response.status_code == 401
