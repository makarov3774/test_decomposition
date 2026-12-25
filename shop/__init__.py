"""Пакет приложения для управления интернет-магазином."""

from .orders import (
    Order,
    OrderError,
    OrderItem,
    OrderNotFoundError,
    OrderService,
    OrderStatus,
    OrderStatusError,
    OrderValidationError,
)
from .products import (
    InsufficientStockError,
    Product,
    ProductAlreadyExistsError,
    ProductCatalog,
    ProductError,
    ProductNotFoundError,
    ProductValidationError,
)
from .users import (
    DuplicateUserError,
    User,
    UserError,
    UserInactiveError,
    UserNotFoundError,
    UserStore,
    ValidationError,
)

__all__ = [
    # Товары
    "Product",
    "ProductCatalog",
    "ProductError",
    "ProductValidationError",
    "ProductNotFoundError",
    "ProductAlreadyExistsError",
    "InsufficientStockError",
    # Пользователи
    "User",
    "UserStore",
    "UserError",
    "ValidationError",
    "DuplicateUserError",
    "UserNotFoundError",
    "UserInactiveError",
    # Заказы
    "OrderItem",
    "Order",
    "OrderService",
    "OrderStatus",
    "OrderError",
    "OrderValidationError",
    "OrderNotFoundError",
    "OrderStatusError",
]
