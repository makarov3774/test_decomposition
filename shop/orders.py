"""Оформление и жизненный цикл заказов.

Модуль использует реальные :class:`ProductCatalog` и :class:`UserStore`,
не дублируя их бизнес-логику. Создание заказа атомарно: при нехватке любого
товара уже зарезервированные остатки возвращаются на склад.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from threading import RLock
from typing import Any, Iterable

from .products import ProductCatalog
from .users import UserInactiveError, UserStore


__all__ = [
    "OrderItem",
    "Order",
    "OrderService",
    "OrderStatus",
    "OrderError",
    "OrderValidationError",
    "OrderNotFoundError",
    "OrderStatusError",
]


def _validate_nonempty_text(value: Any, field: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise OrderValidationError(f"Поле {field} должно быть непустой строкой")
    return value.strip()


class OrderError(Exception):
    """Базовая ошибка модуля заказов."""


class OrderValidationError(OrderError, ValueError):
    """Некорректные данные заказа."""


class OrderNotFoundError(OrderError, LookupError):
    """Заказ не найден."""


class OrderStatusError(OrderError):
    """Недопустимый переход статуса заказа."""


class OrderStatus:
    """Строковые константы статусов заказа."""

    PENDING = "pending"
    PAID = "paid"
    CANCELLED = "cancelled"

    ALL = frozenset({PENDING, PAID, CANCELLED})


@dataclass(frozen=True)
class OrderItem:
    """Позиция заказа."""

    product_id: str
    quantity: int

    def __post_init__(self) -> None:
        object.__setattr__(
            self, "product_id", _validate_nonempty_text(self.product_id, "product_id")
        )
        if (
            isinstance(self.quantity, bool)
            or not isinstance(self.quantity, int)
            or self.quantity <= 0
        ):
            raise OrderValidationError("Количество товара должно быть целым числом > 0")

    def to_dict(self) -> dict[str, Any]:
        return {"product_id": self.product_id, "quantity": self.quantity}


@dataclass(frozen=True)
class Order:
    """Неизменяемая запись заказа."""

    id: str
    user_id: str
    items: tuple[OrderItem, ...]
    status: str
    total: Decimal

    def __post_init__(self) -> None:
        object.__setattr__(self, "id", _validate_nonempty_text(self.id, "id"))
        object.__setattr__(
            self, "user_id", _validate_nonempty_text(self.user_id, "user_id")
        )
        try:
            items_tuple = tuple(self.items)
        except TypeError as exc:
            raise OrderValidationError(
                "Позиции заказа должны быть итерируемыми"
            ) from exc
        if not items_tuple:
            raise OrderValidationError("Заказ должен содержать хотя бы одну позицию")
        if not all(isinstance(item, OrderItem) for item in items_tuple):
            raise OrderValidationError("Позиции заказа должны быть объектами OrderItem")
        object.__setattr__(self, "items", items_tuple)
        if self.status not in OrderStatus.ALL:
            raise OrderValidationError(f"Недопустимый статус заказа: {self.status!r}")
        if isinstance(self.total, bool):
            raise OrderValidationError("Сумма заказа должна быть числом")
        try:
            total = self.total if isinstance(self.total, Decimal) else Decimal(str(self.total))
        except (InvalidOperation, TypeError, ValueError) as exc:
            raise OrderValidationError("Сумма заказа должна быть числом") from exc
        if not total.is_finite() or total < 0:
            raise OrderValidationError("Сумма заказа должна быть конечной и >= 0")
        object.__setattr__(self, "total", total)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "items": [item.to_dict() for item in self.items],
            "status": self.status,
            "total": str(self.total),
        }


class OrderService:
    """Сервис оформления, оплаты и отмены заказов."""

    def __init__(
        self, catalog: ProductCatalog, users: UserStore
    ) -> None:
        if catalog is None or users is None:
            raise OrderValidationError("Нужны каталог товаров и хранилище пользователей")
        self._catalog = catalog
        self._users = users
        self._orders: dict[str, Order] = {}
        self._next_number = 1
        self._lock = RLock()

    def _new_order_id(self) -> str:
        order_id = f"order-{self._next_number:06d}"
        self._next_number += 1
        return order_id

    def _get_order_locked(self, order_id: str) -> Order:
        normalized_id = _validate_nonempty_text(order_id, "order_id")
        order = self._orders.get(normalized_id)
        if order is None:
            raise OrderNotFoundError(f"Заказ с id {normalized_id!r} не найден")
        return order

    @staticmethod
    def _normalize_items(items: Iterable[OrderItem]) -> tuple[OrderItem, ...]:
        try:
            raw_items = list(items)
        except TypeError as exc:
            raise OrderValidationError("Позиции заказа должны быть итерируемыми") from exc
        if not raw_items:
            raise OrderValidationError("Заказ должен содержать хотя бы одну позицию")
        normalized: list[OrderItem] = []
        seen: set[str] = set()
        for item in raw_items:
            if not isinstance(item, OrderItem):
                raise OrderValidationError(
                    "Каждая позиция заказа должна быть объектом OrderItem"
                )
            if item.product_id in seen:
                raise OrderValidationError(
                    f"Товар {item.product_id!r} указан в заказе несколько раз"
                )
            seen.add(item.product_id)
            normalized.append(item)
        return tuple(normalized)

    def create_order(self, user_id: str, items: Iterable[OrderItem]) -> Order:
        """Создать заказ, проверив пользователя, товары и остатки.

        При любой ошибке ранее уменьшенные остатки откатываются, а заказ не
        сохраняется.
        """

        normalized_items = self._normalize_items(items)
        normalized_user_id = _validate_nonempty_text(user_id, "user_id")

        with self._lock:
            user = self._users.get_user(normalized_user_id)
            if not user.is_active:
                raise UserInactiveError(
                    f"Пользователь {normalized_user_id!r} деактивирован"
                )

            total = Decimal("0")
            for item in normalized_items:
                product = self._catalog.get_product(item.product_id)
                total += product.price * item.quantity

            reserved: list[OrderItem] = []
            try:
                for item in normalized_items:
                    self._catalog.reduce_stock(item.product_id, item.quantity)
                    reserved.append(item)
                order_id = self._new_order_id()
                order = Order(
                    id=order_id,
                    user_id=normalized_user_id,
                    items=normalized_items,
                    status=OrderStatus.PENDING,
                    total=total,
                )
            except Exception:
                for item in reversed(reserved):
                    self._catalog.increase_stock(item.product_id, item.quantity)
                raise

            self._orders[order.id] = order
            return order

    def get_order(self, order_id: str) -> Order:
        with self._lock:
            return self._get_order_locked(order_id)

    def list_orders(
        self,
        *,
        user_id: str | None = None,
        status: str | None = None,
    ) -> list[Order]:
        """Вернуть заказы, при необходимости отфильтрованные."""

        if status is not None and status not in OrderStatus.ALL:
            raise OrderValidationError(f"Недопустимый статус заказа: {status!r}")
        if user_id is not None:
            user_id = _validate_nonempty_text(user_id, "user_id")
        with self._lock:
            return [
                order
                for order in self._orders.values()
                if (user_id is None or order.user_id == user_id)
                and (status is None or order.status == status)
            ]

    def pay_order(self, order_id: str) -> Order:
        """Перевести ожидающий заказ в статус оплаченного."""

        with self._lock:
            order = self._get_order_locked(order_id)
            if order.status != OrderStatus.PENDING:
                raise OrderStatusError(
                    f"Нельзя оплатить заказ в статусе {order.status!r}"
                )
            updated = Order(
                id=order.id,
                user_id=order.user_id,
                items=order.items,
                status=OrderStatus.PAID,
                total=order.total,
            )
            self._orders[order.id] = updated
            return updated

    def cancel_order(self, order_id: str) -> Order:
        """Отменить ожидающий или оплаченный заказ и вернуть остатки."""

        with self._lock:
            order = self._get_order_locked(order_id)
            if order.status == OrderStatus.CANCELLED:
                raise OrderStatusError("Заказ уже отменён")
            if order.status not in (OrderStatus.PENDING, OrderStatus.PAID):
                raise OrderStatusError(
                    f"Нельзя отменить заказ в статусе {order.status!r}"
                )

            # Сначала убеждаемся, что все товары ещё существуют, чтобы отмена
            # не оставила склад частично изменённым.
            for item in order.items:
                self._catalog.get_product(item.product_id)
            restored: list[OrderItem] = []
            try:
                for item in order.items:
                    self._catalog.increase_stock(item.product_id, item.quantity)
                    restored.append(item)
            except Exception:
                for item in reversed(restored):
                    self._catalog.reduce_stock(item.product_id, item.quantity)
                raise

            updated = Order(
                id=order.id,
                user_id=order.user_id,
                items=order.items,
                status=OrderStatus.CANCELLED,
                total=order.total,
            )
            self._orders[order.id] = updated
            return updated
