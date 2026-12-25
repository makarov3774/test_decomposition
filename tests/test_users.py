import unittest

from shop.users import (
    DuplicateUserError,
    PBKDF2_ITERATIONS,
    User,
    UserInactiveError,
    UserNotFoundError,
    UserStore,
    ValidationError,
)


class UserTests(unittest.TestCase):
    def test_user_public_fields_and_to_dict(self):
        user = User("u1", "Alice@Example.com", "Алиса")
        self.assertEqual(user.email, "alice@example.com")
        self.assertTrue(user.is_active)
        self.assertEqual(
            user.to_dict(),
            {
                "id": "u1",
                "email": "alice@example.com",
                "name": "Алиса",
                "active": True,
            },
        )
        self.assertNotIn("password", repr(user).lower())

    def test_invalid_user_fields(self):
        cases = [
            ("", "a@example.com", "Алиса", True),
            ("u1", "invalid", "Алиса", True),
            ("u1", "a@example.com", "", True),
            ("u1", "a@example.com", "Алиса", 1),
        ]
        for args in cases:
            with self.subTest(args=args):
                with self.assertRaises(ValidationError):
                    User(*args)

    def test_inactive_error_is_user_error(self):
        self.assertTrue(issubclass(UserInactiveError, Exception))


class UserStoreTests(unittest.TestCase):
    def setUp(self):
        self.store = UserStore(iterations=1000)

    def register(self, user_id="u1", email="alice@example.com", name="Алиса", password="secret123"):
        return self.store.register_user(user_id, email, name, password)

    def test_default_iterations_constant(self):
        self.assertEqual(PBKDF2_ITERATIONS, 200_000)

    def test_register_returns_public_user(self):
        user = self.register()
        self.assertIsInstance(user, User)
        self.assertEqual(user.id, "u1")
        self.assertEqual(user.email, "alice@example.com")
        self.assertTrue(user.active)
        self.assertFalse(hasattr(user, "password"))
        self.assertNotIn("secret123", repr(user))
        self.assertNotIn("password_hash", user.to_dict())

    def test_register_supports_id_keyword_alias(self):
        user = self.store.register_user(
            id="u1", email="alice@example.com", name="Алиса", password="secret123"
        )
        self.assertEqual(user.id, "u1")
        self.assertTrue(self.store.authenticate("u1", "secret123"))

    def test_register_requires_all_fields(self):
        with self.assertRaises(ValidationError):
            self.store.register_user("u1", "alice@example.com", "Алиса")
        with self.assertRaises(ValidationError):
            self.store.register_user(
                user_id="u1", id="u2", email="a@example.com", name="А", password="x"
            )

    def test_register_rejects_invalid_values(self):
        invalid = [
            ("", "a@example.com", "Алиса", "secret"),
            ("u1", "bad-email", "Алиса", "secret"),
            ("u1", "a@example.com", "", "secret"),
            ("u1", "a@example.com", "Алиса", ""),
            ("u1", "a@example.com", "Алиса", None),
        ]
        for args in invalid:
            with self.subTest(args=args):
                with self.assertRaises(ValidationError):
                    self.store.register_user(*args)

    def test_duplicate_id_and_email(self):
        self.register()
        with self.assertRaises(DuplicateUserError):
            self.register(email="other@example.com")
        with self.assertRaises(DuplicateUserError):
            self.register(user_id="u2", email="ALICE@example.com")

    def test_get_list_and_copies(self):
        self.register("u2", "bob@example.com", "Боб", "bobpass")
        self.register("u1", "alice@example.com", "Алиса", "alicepass")
        self.assertEqual([user.id for user in self.store.list_users()], ["u1", "u2"])
        user = self.store.get_user("u1")
        user.name = "Изменённый"
        user.active = False
        self.assertEqual(self.store.get_user("u1").name, "Алиса")
        self.assertTrue(self.store.get_user("u1").active)

    def test_get_missing_user(self):
        with self.assertRaises(UserNotFoundError):
            self.store.get_user("missing")

    def test_authenticate_by_id_and_email(self):
        self.register()
        self.assertTrue(self.store.authenticate("u1", "secret123"))
        self.assertTrue(self.store.authenticate("alice@example.com", "secret123"))
        self.assertTrue(self.store.authenticate("ALICE@EXAMPLE.COM", "secret123"))
        self.assertFalse(self.store.authenticate("u1", "wrong"))
        self.assertFalse(self.store.authenticate("missing", "secret123"))
        self.assertFalse(self.store.authenticate("u1", None))  # type: ignore[arg-type]

    def test_update_email_name_and_password(self):
        self.register()
        updated = self.store.update_user(
            "u1", email="new@example.com", name="Алиса Н.", password="newpass456"
        )
        self.assertEqual(updated.email, "new@example.com")
        self.assertEqual(updated.name, "Алиса Н.")
        self.assertFalse(self.store.authenticate("u1", "secret123"))
        self.assertTrue(self.store.authenticate("u1", "newpass456"))
        self.assertFalse(self.store.authenticate("alice@example.com", "newpass456"))
        self.assertTrue(self.store.authenticate("new@example.com", "newpass456"))

    def test_update_rejects_duplicate_email_without_changes(self):
        self.register("u1", "a@example.com", "Алиса", "one")
        self.register("u2", "b@example.com", "Боб", "two")
        with self.assertRaises(DuplicateUserError):
            self.store.update_user("u1", email="b@example.com", name="Другое имя")
        self.assertEqual(self.store.get_user("u1").email, "a@example.com")
        self.assertEqual(self.store.get_user("u1").name, "Алиса")

    def test_update_missing_user(self):
        with self.assertRaises(UserNotFoundError):
            self.store.update_user("missing", name="Имя")

    def test_deactivate_user(self):
        self.register()
        user = self.store.deactivate_user("u1")
        self.assertFalse(user.active)
        self.assertFalse(user.is_active)
        self.assertFalse(self.store.authenticate("u1", "secret123"))
        self.assertFalse(self.store.authenticate("alice@example.com", "secret123"))
        self.assertEqual(self.store.deactivate_user("u1").active, False)
        with self.assertRaises(UserNotFoundError):
            self.store.deactivate_user("missing")

    def test_delete_user_allows_email_reuse(self):
        self.register()
        self.store.delete_user("u1")
        with self.assertRaises(UserNotFoundError):
            self.store.get_user("u1")
        with self.assertRaises(UserNotFoundError):
            self.store.delete_user("u1")
        again = self.register("u2", "alice@example.com", "Новая Алиса", "newpass")
        self.assertEqual(again.id, "u2")
        self.assertTrue(self.store.authenticate("alice@example.com", "newpass"))

    def test_invalid_iterations(self):
        for value in (0, -1, True, "1000"):
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    UserStore(iterations=value)


if __name__ == "__main__":
    unittest.main()
