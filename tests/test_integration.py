"""Интеграционные сценарии для всех модулей интернет-магазина."""

import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

from shop import (
    InsufficientStockError,
    OrderItem,
    OrderService,
    OrderStatus,
    Product,
    ProductCatalog,
    UserInactiveError,
    UserStore,
)


class StoreIntegrationTests(unittest.TestCase):
    def test_full_customer_and_order_lifecycle(self):
        catalog = ProductCatalog()
        catalog.add_product(Product("tea", "Чай", Decimal("0.10"), 10))
        catalog.add_product(Product("cup", "Чашка", Decimal("150.00"), 3))
        catalog.add_product(Product("book", "Книга", Decimal("500.00"), 2))

        users = UserStore(iterations=1000)
        users.register_user("alice", "alice@example.com", "Алиса", "alice-pass")
        users.register_user("bob", "bob@example.com", "Боб", "bob-pass")
        self.assertTrue(users.authenticate("alice@example.com", "alice-pass"))
        self.assertTrue(users.authenticate("bob", "bob-pass"))

        orders = OrderService(catalog, users)

        paid = orders.create_order(
            "alice", [OrderItem("tea", 3), OrderItem("cup", 1)]
        )
        self.assertEqual(paid.total, Decimal("150.30"))
        self.assertEqual(orders.pay_order(paid.id).status, OrderStatus.PAID)

        to_cancel = orders.create_order("alice", [OrderItem("book", 2)])
        self.assertEqual(to_cancel.total, Decimal("1000.00"))
        self.assertEqual(catalog.get_product("book").stock, 0)
        self.assertEqual(order_statuses(orders, "alice"), ["paid", "pending"])
        cancelled = orders.cancel_order(to_cancel.id)
        self.assertEqual(cancelled.status, OrderStatus.CANCELLED)
        self.assertEqual(catalog.get_product("book").stock, 2)

        bob_order = orders.create_order("bob", [OrderItem("cup", 2)])
        self.assertEqual(bob_order.total, Decimal("300.00"))
        self.assertEqual(catalog.get_product("tea").stock, 7)
        self.assertEqual(catalog.get_product("cup").stock, 0)
        self.assertEqual(catalog.get_product("book").stock, 2)

        # Деактивация запрещает новые заказы, но не мешает отменить старый.
        users.deactivate_user("alice")
        self.assertFalse(users.authenticate("alice", "alice-pass"))
        with self.assertRaises(UserInactiveError):
            orders.create_order("alice", [OrderItem("tea", 1)])
        orders.cancel_order(paid.id)
        self.assertEqual(catalog.get_product("tea").stock, 10)
        self.assertEqual(catalog.get_product("cup").stock, 1)

        with self.assertRaises(InsufficientStockError):
            orders.create_order("bob", [OrderItem("cup", 2)])
        self.assertEqual(catalog.get_product("cup").stock, 1)
        self.assertEqual(
            orders.list_orders(user_id="alice", status=OrderStatus.CANCELLED),
            [orders.get_order(paid.id), orders.get_order(to_cancel.id)],
        )
        self.assertEqual(orders.list_orders(user_id="bob"), [bob_order])

    def test_multi_item_order_is_atomic_across_modules(self):
        catalog = ProductCatalog()
        catalog.add_product(Product("p1", "Товар 1", Decimal("100.00"), 2))
        catalog.add_product(Product("p2", "Товар 2", Decimal("50.00"), 1))
        users = UserStore(iterations=1000)
        users.register_user("u1", "u1@example.com", "Покупатель", "secret")
        orders = OrderService(catalog, users)

        with self.assertRaises(InsufficientStockError):
            orders.create_order("u1", [OrderItem("p1", 2), OrderItem("p2", 2)])

        self.assertEqual(catalog.get_product("p1").stock, 2)
        self.assertEqual(catalog.get_product("p2").stock, 1)
        self.assertEqual(orders.list_orders(), [])

    def test_order_total_is_fixed_at_creation(self):
        catalog = ProductCatalog()
        catalog.add_product(Product("p1", "Товар", Decimal("10.00"), 2))
        users = UserStore(iterations=1000)
        users.register_user("u1", "u1@example.com", "Покупатель", "secret")
        orders = OrderService(catalog, users)

        order = orders.create_order("u1", [OrderItem("p1", 2)])
        catalog.update_product("p1", price=Decimal("99.99"))
        self.assertEqual(orders.get_order(order.id).total, Decimal("20.00"))
        orders.cancel_order(order.id)
        self.assertEqual(catalog.get_product("p1").stock, 2)

    def test_concurrent_orders_do_not_oversell(self):
        catalog = ProductCatalog()
        catalog.add_product(Product("limited", "Лимитированный товар", Decimal("10.00"), 5))
        users = UserStore(iterations=1000)
        users.register_user("u1", "u1@example.com", "Покупатель", "secret")
        orders = OrderService(catalog, users)

        def place_order(_: int) -> bool:
            try:
                orders.create_order("u1", [OrderItem("limited", 1)])
                return True
            except InsufficientStockError:
                return False

        with ThreadPoolExecutor(max_workers=10) as executor:
            results = list(executor.map(place_order, range(20)))

        self.assertEqual(sum(results), 5)
        self.assertEqual(results.count(False), 15)
        self.assertEqual(catalog.get_product("limited").stock, 0)
        self.assertEqual(len(orders.list_orders(status=OrderStatus.PENDING)), 5)
        self.assertTrue(
            all(order.total == Decimal("10.00") for order in orders.list_orders())
        )

    def test_parallel_shared_store_access_is_consistent(self):
        catalog = ProductCatalog()
        users = UserStore(iterations=1000)
        catalog.add_product(Product("p1", "Товар", Decimal("1.00"), 100))
        orders = OrderService(catalog, users)
        errors: list[Exception] = []

        def worker(index: int) -> None:
            try:
                user_id = f"u{index}"
                users.register_user(user_id, f"u{index}@example.com", f"Пользователь {index}", "secret")
                orders.create_order(user_id, [OrderItem("p1", 1)])
            except Exception as exc:  # pragma: no cover - диагностика
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(10)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(errors, [])
        self.assertEqual(catalog.get_product("p1").stock, 90)
        self.assertEqual(len(orders.list_orders()), 10)
        self.assertEqual(len(users.list_users()), 10)


def order_statuses(service: OrderService, user_id: str) -> list[str]:
    return [order.status for order in service.list_orders(user_id=user_id)]


if __name__ == "__main__":
    unittest.main()
