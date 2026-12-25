import threading
import unittest
from decimal import Decimal

from shop.products import (
    InsufficientStockError,
    Product,
    ProductAlreadyExistsError,
    ProductCatalog,
    ProductNotFoundError,
    ProductValidationError,
)


class ProductTests(unittest.TestCase):
    def test_price_is_converted_to_decimal(self):
        product = Product("p1", "Чайник", 1999, 3)
        self.assertEqual(product.price, Decimal("1999"))
        self.assertIsInstance(product.price, Decimal)

    def test_to_dict_keeps_exact_price(self):
        product = Product("p1", "Чайник", Decimal("1999.90"), 3)
        self.assertEqual(
            product.to_dict(),
            {
                "id": "p1",
                "name": "Чайник",
                "price": "1999.90",
                "stock": 3,
            },
        )

    def test_invalid_fields_are_rejected(self):
        invalid_cases = [
            ("id", "", "Чайник", 10, 1),
            ("id", "   ", "Чайник", 10, 1),
            ("id", 42, "Чайник", 10, 1),
            ("name", "p1", "", 10, 1),
            ("name", "p1", 10, 10, 1),
            ("price", "p1", "Чайник", "-1", 1),
            ("price", "p1", "Чайник", "abc", 1),
            ("price", "p1", "Чайник", float("nan"), 1),
            ("price", "p1", "Чайник", float("inf"), 1),
            ("price", "p1", "Чайник", None, 1),
            ("price", "p1", "Чайник", True, 1),
            ("stock", "p1", "Чайник", 10, -1),
            ("stock", "p1", "Чайник", 10, 1.5),
            ("stock", "p1", "Чайник", 10, "1"),
            ("stock", "p1", "Чайник", 10, True),
        ]
        for field, product_id, name, price, stock in invalid_cases:
            with self.subTest(field=field, value=(product_id, name, price, stock)):
                with self.assertRaises(ProductValidationError):
                    Product(product_id, name, price, stock)

    def test_zero_price_and_stock_are_allowed(self):
        product = Product("free", "Подарок", 0, 0)
        self.assertEqual(product.price, Decimal("0"))
        self.assertEqual(product.stock, 0)


class ProductCatalogTests(unittest.TestCase):
    def setUp(self):
        self.catalog = ProductCatalog()
        self.product = self.catalog.add_product(
            Product("p1", "Чайник", Decimal("1999.90"), 10)
        )

    def test_add_get_and_list_sorted(self):
        self.catalog.add_product(Product("p2", "Чашка", Decimal("300"), 5))
        self.assertEqual([item.id for item in self.catalog.list_products()], ["p1", "p2"])
        self.assertEqual(self.product.id, "p1")

    def test_duplicate_id_is_rejected(self):
        with self.assertRaises(ProductAlreadyExistsError):
            self.catalog.add_product(Product("p1", "Другой", Decimal("1"), 1))

    def test_add_requires_product_instance(self):
        with self.assertRaises(ProductValidationError):
            self.catalog.add_product({"id": "p2"})  # type: ignore[arg-type]

    def test_get_missing_product(self):
        with self.assertRaises(ProductNotFoundError):
            self.catalog.get_product("missing")

    def test_returned_products_are_copies(self):
        product = self.catalog.get_product("p1")
        product.stock = 999
        product.name = "Изменённый"
        stored = self.catalog.get_product("p1")
        self.assertEqual(stored.stock, 10)
        self.assertEqual(stored.name, "Чайник")
        listed = self.catalog.list_products()
        listed[0].stock = 777
        self.assertEqual(self.catalog.get_product("p1").stock, 10)

    def test_update_product(self):
        updated = self.catalog.update_product(
            "p1", name="Чайник новый", price="2500.50", stock=7
        )
        self.assertEqual(updated.name, "Чайник новый")
        self.assertEqual(updated.price, Decimal("2500.50"))
        self.assertEqual(updated.stock, 7)
        self.assertEqual(self.catalog.get_product("p1"), updated)

    def test_update_invalid_value_does_not_change_catalog(self):
        with self.assertRaises(ProductValidationError):
            self.catalog.update_product("p1", price=-1)
        self.assertEqual(self.catalog.get_product("p1").price, Decimal("1999.90"))

    def test_update_missing_product(self):
        with self.assertRaises(ProductNotFoundError):
            self.catalog.update_product("missing", stock=1)

    def test_delete_product(self):
        self.catalog.delete_product("p1")
        with self.assertRaises(ProductNotFoundError):
            self.catalog.get_product("p1")
        with self.assertRaises(ProductNotFoundError):
            self.catalog.delete_product("p1")

    def test_reduce_and_increase_stock(self):
        after_reduce = self.catalog.reduce_stock("p1", 4)
        self.assertEqual(after_reduce.stock, 6)
        after_increase = self.catalog.increase_stock("p1", 2)
        self.assertEqual(after_increase.stock, 8)
        self.assertEqual(self.catalog.get_product("p1").stock, 8)

    def test_reduce_stock_is_atomic_when_insufficient(self):
        with self.assertRaises(InsufficientStockError):
            self.catalog.reduce_stock("p1", 11)
        self.assertEqual(self.catalog.get_product("p1").stock, 10)

    def test_invalid_quantities_are_rejected(self):
        for quantity in (0, -1, True, 1.5, "2"):
            with self.subTest(operation="reduce", quantity=quantity):
                with self.assertRaises(ProductValidationError):
                    self.catalog.reduce_stock("p1", quantity)
            with self.subTest(operation="increase", quantity=quantity):
                with self.assertRaises(ProductValidationError):
                    self.catalog.increase_stock("p1", quantity)
        self.assertEqual(self.catalog.get_product("p1").stock, 10)

    def test_missing_product_stock_operations(self):
        with self.assertRaises(ProductNotFoundError):
            self.catalog.reduce_stock("missing", 1)
        with self.assertRaises(ProductNotFoundError):
            self.catalog.increase_stock("missing", 1)

    def test_concurrent_reduce_does_not_oversell(self):
        catalog = ProductCatalog()
        catalog.add_product(Product("p1", "Товар", Decimal("10"), 37))
        errors: list[Exception] = []

        def worker() -> None:
            for _ in range(10):
                try:
                    catalog.reduce_stock("p1", 1)
                except InsufficientStockError as exc:
                    errors.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(5)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(catalog.get_product("p1").stock, 0)
        self.assertEqual(len(errors), 13)


if __name__ == "__main__":
    unittest.main()
