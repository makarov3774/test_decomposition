import jwt
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import User

REGISTER_PAYLOAD = {
    "email": "alice@example.com",
    "name": "Alice",
    "password": "password123",
}


def test_register_success(client: TestClient, db_session: Session) -> None:
    response = client.post("/api/auth/register", json=REGISTER_PAYLOAD)
    assert response.status_code == 201
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["user"]["email"] == "alice@example.com"
    assert body["user"]["name"] == "Alice"
    assert "hashed_password" not in body["user"]

    user = db_session.query(User).filter(User.email == "alice@example.com").one()
    assert user.hashed_password != "password123"
    assert user.hashed_password.startswith("$2")

    payload = jwt.decode(body["access_token"], options={"verify_signature": False})
    assert payload["sub"] == str(user.id)


def test_register_normalizes_email(client: TestClient, db_session: Session) -> None:
    payload = {**REGISTER_PAYLOAD, "email": "  Alice@Example.COM "}
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code in (201, 422)
    if response.status_code == 201:
        assert response.json()["user"]["email"] == "alice@example.com"
        assert db_session.query(User).one().email == "alice@example.com"


def test_register_duplicate_email(client: TestClient, user_factory) -> None:
    user_factory(email="alice@example.com")
    response = client.post("/api/auth/register", json=REGISTER_PAYLOAD)
    assert response.status_code == 409
    assert response.json()["detail"] == "Email already registered"


def test_register_duplicate_email_case_insensitive(client: TestClient, user_factory) -> None:
    user_factory(email="alice@example.com")
    payload = {**REGISTER_PAYLOAD, "email": "ALICE@example.com"}
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code == 409


def test_register_invalid_email(client: TestClient) -> None:
    payload = {**REGISTER_PAYLOAD, "email": "not-an-email"}
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code == 422


def test_register_short_password(client: TestClient) -> None:
    payload = {**REGISTER_PAYLOAD, "password": "short"}
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code == 422


def test_login_success(client: TestClient, user_factory) -> None:
    user_factory(email="alice@example.com", name="Alice", password="password123")
    response = client.post(
        "/api/auth/login",
        json={"email": "ALICE@example.com", "password": "password123"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["user"]["email"] == "alice@example.com"
    assert "hashed_password" not in body["user"]


def test_login_wrong_password(client: TestClient, user_factory) -> None:
    user_factory(email="alice@example.com", password="password123")
    response = client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "wrongpassword"},
    )
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or password"


def test_login_nonexistent_user(client: TestClient) -> None:
    response = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "password123"},
    )
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or password"


def test_auth_me_with_token(client: TestClient, user_factory, auth_headers) -> None:
    user = user_factory(email="alice@example.com", name="Alice")
    response = client.get("/api/auth/me", headers=auth_headers(user))
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(user.id)
    assert body["email"] == "alice@example.com"
    assert body["name"] == "Alice"
    assert "hashed_password" not in body


def test_auth_me_without_token(client: TestClient) -> None:
    response = client.get("/api/auth/me")
    assert response.status_code == 401


def test_auth_me_invalid_token(client: TestClient) -> None:
    response = client.get("/api/auth/me", headers={"Authorization": "Bearer invalid"})
    assert response.status_code == 401
