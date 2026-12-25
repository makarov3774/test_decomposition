import unittest
from dataclasses import FrozenInstanceError
from decimal import Decimal
from unittest.mock import patch

from shop.orders import (
    Order,
    OrderItem,
    OrderNotFoundError,
    OrderService,
    OrderStatus,
    OrderStatusError,
    OrderValidationError,
)
from shop.products import (
    InsufficientStockError,
    Product,
    ProductCatalog,
    ProductNotFoundError,
    ProductValidationError,
)
from shop.users import UserInactiveError, UserNotFoundError, UserStore


class OrderItemTests(unittest.TestCase):
    def test_valid_item(self):
        item = OrderItem("p1", 2)
        self.assertEqual(item.to_dict(), {"product_id": "p1", "quantity": 2})

    def test_invalid_item(self):
        for args in [("", 1), ("p1", 0), ("p1", -1), ("p1", True), ("p1", 1.5)]:
            with self.subTest(args=args):
                with self.assertRaises(OrderValidationError):
                    OrderItem(*args)

    def test_item_is_immutable(self):
        item = OrderItem("p1", 1)
        with self.assertRaises(FrozenInstanceError):
            item.quantity = 2  # type: ignore[misc]


class OrderServiceTests(unittest.TestCase):
    def setUp(self):
        self.catalog = ProductCatalog()
        self.catalog.add_product(Product("p1", "Чайник", Decimal("10.50"), 5))
        self.catalog.add_product(Product("p2", "Чашка", Decimal("3.00"), 2))
        self.catalog.add_product(Product("p3", "Ложка", Decimal("0.10"), 10))
        self.users = UserStore(iterations=1000)
        self.users.register_user("u1", "alice@example.com", "Алиса", "pass1")
        self.users.register_user("u2", "bob@example.com", "Боб", "pass2")
        self.users.deactivate_user("u2")
        self.service = OrderService(self.catalog, self.users)

    def test_create_order_deducts_stock_and_calculates_total(self):
        order = self.service.create_order(
            "u1", [OrderItem("p1", 2), OrderItem("p2", 1)]
        )
        self.assertEqual(order.id, "order-000001")
        self.assertEqual(order.status, OrderStatus.PENDING)
        self.assertEqual(order.total, Decimal("24.00"))
        self.assertEqual(self.catalog.get_product("p1").stock, 3)
        self.assertEqual(self.catalog.get_product("p2").stock, 1)
        self.assertEqual(self.service.get_order(order.id), order)
        self.assertEqual(self.service.list_orders(), [order])

    def test_decimal_total_is_exact(self):
        order = self.service.create_order("u1", [OrderItem("p3", 3)])
        self.assertEqual(order.total, Decimal("0.30"))

    def test_order_is_immutable(self):
        order = self.service.create_order("u1", [OrderItem("p3", 1)])
        with self.assertRaises(FrozenInstanceError):
            order.status = OrderStatus.PAID  # type: ignore[misc]

    def test_empty_duplicate_and_malformed_items(self):
        for items in (
            [],
            [OrderItem("p1", 1), OrderItem("p1", 1)],
            [("p1", 1)],
            None,
        ):
            with self.subTest(items=items):
                with self.assertRaises(OrderValidationError):
                    self.service.create_order("u1", items)  # type: ignore[arg-type]
        self.assertEqual(self.catalog.get_product("p1").stock, 5)
        self.assertEqual(self.service.list_orders(), [])

    def test_unknown_or_inactive_user(self):
        with self.assertRaises(UserNotFoundError):
            self.service.create_order("missing", [OrderItem("p1", 1)])
        with self.assertRaises(UserInactiveError):
            self.service.create_order("u2", [OrderItem("p1", 1)])
        self.assertEqual(self.catalog.get_product("p1").stock, 5)
        self.assertEqual(self.service.list_orders(), [])

    def test_unknown_product_does_not_change_stock(self):
        with self.assertRaises(ProductNotFoundError):
            self.service.create_order(
                "u1", [OrderItem("p1", 1), OrderItem("missing", 1)]
            )
        self.assertEqual(self.catalog.get_product("p1").stock, 5)
        self.assertEqual(self.service.list_orders(), [])

    def test_insufficient_stock_rolls_back_previous_items(self):
        with self.assertRaises(InsufficientStockError):
            self.service.create_order(
                "u1", [OrderItem("p1", 1), OrderItem("p2", 3)]
            )
        self.assertEqual(self.catalog.get_product("p1").stock, 5)
        self.assertEqual(self.catalog.get_product("p2").stock, 2)
        self.assertEqual(self.service.list_orders(), [])

    def test_unexpected_error_after_reservation_rolls_back_stock(self):
        with patch.object(self.service, "_new_order_id", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                self.service.create_order(
                    "u1", [OrderItem("p1", 2), OrderItem("p2", 1)]
                )
        self.assertEqual(self.catalog.get_product("p1").stock, 5)
        self.assertEqual(self.catalog.get_product("p2").stock, 2)
        self.assertEqual(self.service.list_orders(), [])

    def test_pay_order(self):
        order = self.service.create_order("u1", [OrderItem("p1", 1)])
        paid = self.service.pay_order(order.id)
        self.assertEqual(paid.status, OrderStatus.PAID)
        self.assertEqual(self.service.get_order(order.id).status, OrderStatus.PAID)
        with self.assertRaises(OrderStatusError):
            self.service.pay_order(order.id)

    def test_cancel_pending_order_returns_stock_once(self):
        order = self.service.create_order(
            "u1", [OrderItem("p1", 2), OrderItem("p2", 1)]
        )
        cancelled = self.service.cancel_order(order.id)
        self.assertEqual(cancelled.status, OrderStatus.CANCELLED)
        self.assertEqual(self.catalog.get_product("p1").stock, 5)
        self.assertEqual(self.catalog.get_product("p2").stock, 2)
        with self.assertRaises(OrderStatusError):
            self.service.cancel_order(order.id)
        self.assertEqual(self.catalog.get_product("p1").stock, 5)

    def test_cancel_paid_order_returns_stock_and_blocks_payment(self):
        order = self.service.create_order("u1", [OrderItem("p2", 2)])
        self.service.pay_order(order.id)
        cancelled = self.service.cancel_order(order.id)
        self.assertEqual(cancelled.status, OrderStatus.CANCELLED)
        self.assertEqual(self.catalog.get_product("p2").stock, 2)
        with self.assertRaises(OrderStatusError):
            self.service.pay_order(order.id)

    def test_missing_order_operations(self):
        with self.assertRaises(OrderNotFoundError):
            self.service.get_order("missing")
        with self.assertRaises(OrderNotFoundError):
            self.service.pay_order("missing")
        with self.assertRaises(OrderNotFoundError):
            self.service.cancel_order("missing")

    def test_list_orders_filters(self):
        first = self.service.create_order("u1", [OrderItem("p1", 1)])
        second = self.service.create_order("u1", [OrderItem("p2", 1)])
        self.service.pay_order(second.id)

        self.assertEqual(
            self.service.list_orders(user_id="u1"),
            [first, self.service.get_order(second.id)],
        )
        self.assertEqual(self.service.list_orders(user_id="other"), [])
        self.assertEqual(self.service.list_orders(status=OrderStatus.PENDING), [first])
        self.assertEqual(
            self.service.list_orders(status=OrderStatus.PAID),
            [self.service.get_order(second.id)],
        )
        with self.assertRaises(OrderValidationError):
            self.service.list_orders(status="unknown")

    def test_order_model_validation(self):
        with self.assertRaises(OrderValidationError):
            Order("", "u1", (OrderItem("p1", 1),), OrderStatus.PENDING, Decimal("1"))
        with self.assertRaises(OrderValidationError):
            Order("o1", "u1", (), OrderStatus.PENDING, Decimal("1"))
        with self.assertRaises(OrderValidationError):
            Order("o1", "u1", (OrderItem("p1", 1),), "bad", Decimal("1"))
        with self.assertRaises(OrderValidationError):
            Order("o1", "u1", (OrderItem("p1", 1),), OrderStatus.PENDING, Decimal("-1"))


if __name__ == "__main__":
    unittest.main()
