"""Управление пользователями интернет-магазина.

Пароли не хранятся в открытом виде: для каждого пользователя генерируется
случайная соль, а пароль преобразуется через PBKDF2-HMAC-SHA256. Публичные
объекты пользователей не содержат ни пароля, ни его хеша.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from dataclasses import dataclass
from threading import RLock
from typing import Any


__all__ = [
    "User",
    "UserStore",
    "UserError",
    "ValidationError",
    "DuplicateUserError",
    "UserNotFoundError",
    "UserInactiveError",
    "PBKDF2_ITERATIONS",
]


PBKDF2_ITERATIONS = 200_000
SALT_BYTES = 16
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class UserError(Exception):
    """Базовая ошибка модуля пользователей."""


class ValidationError(UserError, ValueError):
    """Некорректные данные пользователя или операции."""


class DuplicateUserError(UserError):
    """Пользователь с таким id или email уже существует."""


class UserNotFoundError(UserError, LookupError):
    """Пользователь не найден."""


class UserInactiveError(UserError):
    """Пользователь деактивирован."""


def _validate_id(value: Any, field: str = "id") -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValidationError(f"Поле {field} должно быть непустой строкой")
    return value.strip()


def _validate_name(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValidationError("Имя пользователя должно быть непустой строкой")
    return value.strip()


def _validate_email(value: Any) -> str:
    if not isinstance(value, str):
        raise ValidationError("Email должен быть строкой")
    email = value.strip().lower()
    if not email or not _EMAIL_RE.fullmatch(email):
        raise ValidationError(f"Некорректный email: {value!r}")
    return email


def _validate_password(value: Any) -> str:
    if not isinstance(value, str) or not value:
        raise ValidationError("Пароль должен быть непустой строкой")
    return value


@dataclass
class User:
    """Публичные данные пользователя без учётных секретов."""

    id: str
    email: str
    name: str
    active: bool = True

    def __post_init__(self) -> None:
        self.id = _validate_id(self.id)
        self.email = _validate_email(self.email)
        self.name = _validate_name(self.name)
        if not isinstance(self.active, bool):
            raise ValidationError("Флаг active должен быть bool")

    @property
    def is_active(self) -> bool:
        return self.active

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "active": self.active,
        }


class UserStore:
    """Потокобезопасное хранилище пользователей в памяти."""

    def __init__(self, iterations: int = PBKDF2_ITERATIONS) -> None:
        if isinstance(iterations, bool) or not isinstance(iterations, int) or iterations < 1:
            raise ValidationError("iterations должно быть целым числом >= 1")
        self._iterations = iterations
        self._users: dict[str, User] = {}
        self._credentials: dict[str, tuple[bytes, bytes]] = {}
        self._email_index: dict[str, str] = {}
        self._lock = RLock()

    def _derive_password(self, password: str, salt: bytes) -> bytes:
        return hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt,
            self._iterations,
        )

    def register_user(
        self,
        user_id: str | None = None,
        email: str | None = None,
        name: str | None = None,
        password: str | None = None,
        *,
        id: str | None = None,
    ) -> User:
        """Зарегистрировать пользователя.

        Поддерживаются оба варианта имени идентификатора: ``user_id=...`` и
        ``id=...``. Пароль сразу преобразуется в необратимый хеш.
        """

        if id is not None:
            if user_id is not None and user_id != id:
                raise ValidationError("Нельзя одновременно задать разные user_id и id")
            user_id = id
        if user_id is None or email is None or name is None or password is None:
            raise ValidationError(
                "Для регистрации нужны id (или user_id), email, name и password"
            )

        validated_password = _validate_password(password)
        candidate = User(user_id, email, name)

        with self._lock:
            if candidate.id in self._users:
                raise DuplicateUserError(
                    f"Пользователь с id {candidate.id!r} уже существует"
                )
            if candidate.email in self._email_index:
                raise DuplicateUserError(
                    f"Пользователь с email {candidate.email!r} уже существует"
                )
            salt = secrets.token_bytes(SALT_BYTES)
            password_hash = self._derive_password(validated_password, salt)
            stored = User(
                candidate.id,
                candidate.email,
                candidate.name,
                active=True,
            )
            self._users[stored.id] = stored
            self._credentials[stored.id] = (salt, password_hash)
            self._email_index[stored.email] = stored.id
            return self._copy_user(stored)

    @staticmethod
    def _copy_user(user: User) -> User:
        return User(user.id, user.email, user.name, active=user.active)

    def get_user(self, user_id: str) -> User:
        normalized_id = _validate_id(user_id, "user_id")
        with self._lock:
            user = self._users.get(normalized_id)
            if user is None:
                raise UserNotFoundError(
                    f"Пользователь с id {normalized_id!r} не найден"
                )
            return self._copy_user(user)

    def list_users(self) -> list[User]:
        with self._lock:
            return [
                self._copy_user(self._users[user_id])
                for user_id in sorted(self._users)
            ]

    def authenticate(self, identifier: str, password: str) -> bool:
        """Проверить пароль по id или email.

        Возвращает ``False`` для неизвестного, неактивного пользователя или
        неверного пароля, не раскрывая причину отказа.
        """

        if not isinstance(identifier, str) or not isinstance(password, str):
            return False
        key = identifier.strip()
        if not key:
            return False
        normalized_email = key.lower()
        with self._lock:
            user_id = self._users.get(key).id if key in self._users else None
            if user_id is None:
                user_id = self._email_index.get(normalized_email)
            if user_id is None:
                return False
            user = self._users[user_id]
            if not user.active:
                return False
            salt, expected_hash = self._credentials[user_id]
            actual_hash = self._derive_password(password, salt)
            return hmac.compare_digest(actual_hash, expected_hash)

    def update_user(
        self,
        user_id: str,
        *,
        email: str | None = None,
        name: str | None = None,
        password: str | None = None,
    ) -> User:
        """Обновить email, имя и/или пароль пользователя."""

        normalized_id = _validate_id(user_id, "user_id")
        new_email = None if email is None else _validate_email(email)
        new_name = None if name is None else _validate_name(name)
        new_password = None if password is None else _validate_password(password)

        with self._lock:
            current = self._users.get(normalized_id)
            if current is None:
                raise UserNotFoundError(
                    f"Пользователь с id {normalized_id!r} не найден"
                )
            if new_email is not None:
                existing_owner = self._email_index.get(new_email)
                if existing_owner is not None and existing_owner != normalized_id:
                    raise DuplicateUserError(
                        f"Пользователь с email {new_email!r} уже существует"
                    )
            updated = User(
                current.id,
                current.email if new_email is None else new_email,
                current.name if new_name is None else new_name,
                active=current.active,
            )
            if updated.email != current.email:
                del self._email_index[current.email]
                self._email_index[updated.email] = updated.id
            self._users[normalized_id] = updated
            if new_password is not None:
                salt = secrets.token_bytes(SALT_BYTES)
                self._credentials[normalized_id] = (
                    salt,
                    self._derive_password(new_password, salt),
                )
            return self._copy_user(updated)

    def deactivate_user(self, user_id: str) -> User:
        normalized_id = _validate_id(user_id, "user_id")
        with self._lock:
            current = self._users.get(normalized_id)
            if current is None:
                raise UserNotFoundError(
                    f"Пользователь с id {normalized_id!r} не найден"
                )
            if not current.active:
                return self._copy_user(current)
            updated = User(
                current.id,
                current.email,
                current.name,
                active=False,
            )
            self._users[normalized_id] = updated
            return self._copy_user(updated)

    def delete_user(self, user_id: str) -> None:
        normalized_id = _validate_id(user_id, "user_id")
        with self._lock:
            user = self._users.get(normalized_id)
            if user is None:
                raise UserNotFoundError(
                    f"Пользователь с id {normalized_id!r} не найден"
                )
            del self._users[normalized_id]
            self._credentials.pop(normalized_id, None)
            self._email_index.pop(user.email, None)
