"""Управление товарами интернет-магазина.

Модуль использует только стандартную библиотеку Python и хранит данные в
памяти. Все операции каталога потокобезопасны, а возвращаемые наружу объекты
товаров являются копиями, поэтому внешний код не может обойти валидацию.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from decimal import Decimal, InvalidOperation
from threading import RLock
from typing import Any


__all__ = [
    "Product",
    "ProductCatalog",
    "ProductError",
    "ProductValidationError",
    "ProductNotFoundError",
    "ProductAlreadyExistsError",
    "InsufficientStockError",
]


class ProductError(Exception):
    """Базовая ошибка модуля товаров."""


class ProductValidationError(ProductError, ValueError):
    """Некорректные данные товара или операции."""


class ProductNotFoundError(ProductError, LookupError):
    """Товар не найден в каталоге."""


class ProductAlreadyExistsError(ProductError):
    """Товар с таким id уже существует."""


class InsufficientStockError(ProductError):
    """Недостаточно товара на складе."""


def _validate_id(value: Any, field: str = "id") -> str:
    if not isinstance(value, str) or not value.strip():
        raise ProductValidationError(f"Поле {field} должно быть непустой строкой")
    return value.strip()


def _validate_name(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ProductValidationError("Название товара должно быть непустой строкой")
    return value.strip()


def _validate_price(value: Any) -> Decimal:
    if isinstance(value, bool) or value is None:
        raise ProductValidationError("Цена товара должна быть неотрицательным числом")
    try:
        price = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ProductValidationError(
            "Цена товара должна быть неотрицательным числом"
        ) from exc
    if not price.is_finite() or price < 0:
        raise ProductValidationError("Цена товара должна быть конечной и >= 0")
    return price


def _validate_stock(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ProductValidationError(
            "Остаток товара должен быть целым числом >= 0"
        )
    return value


def _validate_quantity(value: Any, field: str = "quantity") -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise ProductValidationError(f"Поле {field} должно быть целым числом > 0")
    return value


@dataclass
class Product:
    """Товар каталога.

    ``price`` после инициализации всегда хранится как :class:`Decimal`.
    """

    id: str
    name: str
    price: Decimal
    stock: int

    def __post_init__(self) -> None:
        self.id = _validate_id(self.id)
        self.name = _validate_name(self.name)
        self.price = _validate_price(self.price)
        self.stock = _validate_stock(self.stock)

    def to_dict(self) -> dict[str, Any]:
        """Вернуть безопасное представление товара."""

        return {
            "id": self.id,
            "name": self.name,
            "price": str(self.price),
            "stock": self.stock,
        }


class ProductCatalog:
    """Потокобезопасный каталог товаров в памяти."""

    def __init__(self) -> None:
        self._products: dict[str, Product] = {}
        self._lock = RLock()

    def add_product(self, product: Product) -> Product:
        """Добавить товар и вернуть его копию."""

        if not isinstance(product, Product):
            raise ProductValidationError("Ожидается объект Product")
        with self._lock:
            if product.id in self._products:
                raise ProductAlreadyExistsError(
                    f"Товар с id {product.id!r} уже существует"
                )
            stored = replace(product)
            self._products[stored.id] = stored
            return replace(stored)

    def get_product(self, product_id: str) -> Product:
        """Получить копию товара по id."""

        normalized_id = _validate_id(product_id, "product_id")
        with self._lock:
            product = self._products.get(normalized_id)
            if product is None:
                raise ProductNotFoundError(
                    f"Товар с id {normalized_id!r} не найден"
                )
            return replace(product)

    def list_products(self) -> list[Product]:
        """Вернуть копии всех товаров, упорядоченные по id."""

        with self._lock:
            return [
                replace(self._products[product_id])
                for product_id in sorted(self._products)
            ]

    def update_product(
        self,
        product_id: str,
        *,
        name: Any = None,
        price: Any = None,
        stock: Any = None,
    ) -> Product:
        """Обновить переданные поля товара и вернуть его копию."""

        normalized_id = _validate_id(product_id, "product_id")
        with self._lock:
            current = self._products.get(normalized_id)
            if current is None:
                raise ProductNotFoundError(
                    f"Товар с id {normalized_id!r} не найден"
                )
            updated = replace(
                current,
                name=current.name if name is None else name,
                price=current.price if price is None else price,
                stock=current.stock if stock is None else stock,
            )
            self._products[normalized_id] = updated
            return replace(updated)

    def delete_product(self, product_id: str) -> None:
        """Удалить товар по id."""

        normalized_id = _validate_id(product_id, "product_id")
        with self._lock:
            if normalized_id not in self._products:
                raise ProductNotFoundError(
                    f"Товар с id {normalized_id!r} не найден"
                )
            del self._products[normalized_id]

    def reduce_stock(self, product_id: str, quantity: int) -> Product:
        """Атомарно уменьшить остаток товара."""

        normalized_id = _validate_id(product_id, "product_id")
        amount = _validate_quantity(quantity)
        with self._lock:
            current = self._products.get(normalized_id)
            if current is None:
                raise ProductNotFoundError(
                    f"Товар с id {normalized_id!r} не найден"
                )
            if current.stock < amount:
                raise InsufficientStockError(
                    f"Недостаточно товара {normalized_id!r}: "
                    f"в наличии {current.stock}, запрошено {amount}"
                )
            updated = replace(current, stock=current.stock - amount)
            self._products[normalized_id] = updated
            return replace(updated)

    def increase_stock(self, product_id: str, quantity: int) -> Product:
        """Атомарно увеличить остаток товара."""

        normalized_id = _validate_id(product_id, "product_id")
        amount = _validate_quantity(quantity)
        with self._lock:
            current = self._products.get(normalized_id)
            if current is None:
                raise ProductNotFoundError(
                    f"Товар с id {normalized_id!r} не найден"
                )
            updated = replace(current, stock=current.stock + amount)
            self._products[normalized_id] = updated
            return replace(updated)
