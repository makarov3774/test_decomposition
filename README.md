# Интернет-магазин на Python

Учебное приложение для управления интернет-магазином. Реализовано на
стандартной библиотеке Python без внешних зависимостей. Данные хранятся в
памяти в потокобезопасных хранилищах.

## Возможности

- **Товары** (`shop/products.py`) — каталог с CRUD-операциями, валидацией,
  точными ценами `Decimal`, атомарным изменением остатков и защитой от
  перепродажи при конкурентном доступе.
- **Пользователи** (`shop/users.py`) — регистрация, аутентификация по id или
  email, обновление, деактивация и удаление. Пароли хранятся только как
  PBKDF2-HMAC-SHA256 со случайной солью (`secrets`), сравнение хешей —
  `hmac.compare_digest`.
- **Заказы** (`shop/orders.py`) — оформление, оплата, отмена и фильтрация
  заказов. Используются настоящие `ProductCatalog` и `UserStore`; при нехватке
  товара остатки откатываются, а заказ не создаётся.
- **Тесты** (`tests/`) — модульные и интеграционные проверки, включая
  конкурентное оформление заказов.

## Структура

```text
shop/
  __init__.py      # публичный реэкспорт API
  products.py      # Product, ProductCatalog и исключения товаров
  users.py         # User, UserStore и исключения пользователей
  orders.py        # OrderItem, Order, OrderService и статусы заказов
tests/
  test_products.py
  test_users.py
  test_orders.py
  test_integration.py
```

## Требования

- Python 3.10+ (проверено на Python 3.14).
- Внешние библиотеки не требуются.

## Быстрый старт

```python
from decimal import Decimal
from shop import OrderItem, OrderService, Product, ProductCatalog, UserStore

catalog = ProductCatalog()
catalog.add_product(Product("tea", "Чай", Decimal("0.10"), 10))
catalog.add_product(Product("cup", "Чашка", Decimal("150.00"), 3))

users = UserStore()
users.register_user("alice", "alice@example.com", "Алиса", "strong-password")
assert users.authenticate("alice@example.com", "strong-password")

orders = OrderService(catalog, users)
order = orders.create_order(
    "alice",
    [OrderItem("tea", 3), OrderItem("cup", 1)],
)
print(order.to_dict())
# {'id': 'order-000001', 'user_id': 'alice', ... 'status': 'pending', 'total': '150.30'}

orders.pay_order(order.id)
orders.cancel_order(order.id)  # остатки товаров возвращаются на склад
```

## Публичный API

### Товары

- `Product(id, name, price, stock)` — цена приводится к `Decimal` и должна быть
  конечной и `>= 0`; остаток — целое число `>= 0`; `to_dict()` возвращает цену
  строкой без потери точности.
- `ProductCatalog`:
  - `add_product(product) -> Product`
  - `get_product(product_id) -> Product`
  - `list_products() -> list[Product]`
  - `update_product(product_id, *, name=None, price=None, stock=None) -> Product`
  - `delete_product(product_id) -> None`
  - `reduce_stock(product_id, quantity) -> Product`
  - `increase_stock(product_id, quantity) -> Product`
- Исключения: `ProductError`, `ProductValidationError`,
  `ProductNotFoundError`, `ProductAlreadyExistsError`,
  `InsufficientStockError`.

Каталог возвращает копии товаров, поэтому изменение полученного объекта не
меняет состояние склада.

### Пользователи

- `User(id, email, name, active=True)` — свойства `is_active`, `to_dict()`.
  Пароль и хеш в объект не попадают.
- `UserStore(iterations=200_000)`:
  - `register_user(user_id=None, email=None, name=None, password=None, *, id=None) -> User`
  - `get_user(user_id) -> User`
  - `list_users() -> list[User]`
  - `authenticate(identifier, password) -> bool` — `identifier` может быть id
    или email; для неактивного пользователя возвращается `False`;
  - `update_user(user_id, *, email=None, name=None, password=None) -> User`
  - `deactivate_user(user_id) -> User`
  - `delete_user(user_id) -> None`
- Исключения: `UserError`, `ValidationError`, `DuplicateUserError`,
  `UserNotFoundError`, `UserInactiveError`.

### Заказы

- `OrderItem(product_id, quantity)` — неизменяемая позиция заказа.
- `Order(id, user_id, items, status, total)` — неизменяемая запись заказа;
  `items` хранится как кортеж, `total` — как `Decimal`.
- `OrderService(catalog, users)`:
  - `create_order(user_id, items) -> Order`
  - `get_order(order_id) -> Order`
  - `list_orders(*, user_id=None, status=None) -> list[Order]`
  - `pay_order(order_id) -> Order`
  - `cancel_order(order_id) -> Order`
- Статусы (`OrderStatus`): `pending` → `paid`; из `pending` или `paid` можно
  перейти в `cancelled`. Повторная оплата или отмена запрещены.
- Исключения: `OrderError`, `OrderValidationError`, `OrderNotFoundError`,
  `OrderStatusError`.

При создании заказа проверяются существование и активность пользователя,
наличие товаров, положительность количества, отсутствие дублирующихся позиций
и достаточность остатков. Если любая позиция не проходит проверку, ранее
списанные остатки возвращаются, а заказ не сохраняется. При отмене заказа
остатки всех его позиций возвращаются на склад.

## Запуск тестов

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -v
```

## Ограничения

- Хранилища работают только в памяти процесса; сохранение между запусками не
  предусмотрено.
- Платежи и возвраты денежных средств не эмулируются: статус `paid`
  выставляется методом `pay_order`, а отмена оплаченного заказа меняет статус
  на `cancelled` и возвращает товары на склад.
- Блокировки рассчитаны на один процесс Python.
