# TaskFlow API

Справочник REST API TaskFlow, основанный на фактической реализации backend
(`taskflow/backend/app`). Документ описывает все маршруты, модели запросов и
ответов, права доступа, коды ошибок и примеры `curl`.

## Содержание

- [Общие сведения](#общие-сведения)
- [Аутентификация и права доступа](#аутентификация-и-права-доступа)
- [Формат ошибок и HTTP-коды](#формат-ошибок-и-http-коды)
- [Общие модели ответов](#общие-модели-ответов)
- [Эндпоинты](#эндпоинты)
  - [Health](#health)
  - [Auth](#auth)
  - [Users](#users)
  - [Projects и участники](#projects-и-участники)
  - [Tasks](#tasks)
  - [Comments](#comments)
  - [Stats](#stats)
- [Сводная таблица эндпоинтов](#сводная-таблица-эндпоинтов)
- [Примеры curl](#примеры-curl)
- [Интерактивная документация](#интерактивная-документация)

## Общие сведения

| Параметр | Значение |
|---|---|
| Базовый URL (напрямую к backend) | `http://localhost:8000/api` |
| Базовый URL через frontend (Docker/nginx) | `http://localhost:3000/api` |
| Формат данных | JSON, `Content-Type: application/json`, поля в `snake_case` |
| Идентификаторы | UUID (строка, например `11111111-1111-4111-8111-111111111111`) |
| Даты и время | ISO 8601, UTC (например `2026-12-26T10:00:00Z`); в запросах принимаются ISO-строки с таймзоной или без |
| Аутентификация | JWT Bearer: `Authorization: Bearer <token>` |
| Публичные эндпоинты | `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, документация `/docs`, `/openapi.json`, `/redoc` |

Frontend в Docker-режиме проксирует `/api/*` через nginx на `backend:8000`;
в dev-режиме Vite проксирует `/api` на `http://localhost:8000`. Поэтому в
примерах ниже базовый URL — `http://localhost:8000/api` (или `http://localhost:3000/api`
при обращении через frontend).

Контракт также зафиксирован в [`ARCHITECTURE.md`](ARCHITECTURE.md); при
расхождениях с этим документом актуально фактическое поведение кода,
описанное здесь.

## Аутентификация и права доступа

### JWT

- Алгоритм: `HS256`, секрет — `SECRET_KEY` из настроек backend.
- Payload: `{"sub": "<user_id UUID>", "iat": <unix ts>, "exp": <unix ts>}`.
- Срок жизни: `ACCESS_TOKEN_EXPIRE_MINUTES` (по умолчанию `10080` минут = 7
  дней).
- Передача: заголовок `Authorization: Bearer <token>`.
- Токен выдаётся в ответах `POST /api/auth/register` и `POST /api/auth/login`
  (поле `access_token`).
- При отсутствии заголовка: `401 {"detail": "Not authenticated"}`.
- При невалидном/просроченном токене или отсутствующем пользователе:
  `401 {"detail": "Could not validate credentials"}`. Оба ответа содержат
  заголовок `WWW-Authenticate: Bearer`.

### Роли и правила доступа

| Уровень | Кто | Что доступно |
|---|---|---|
| Публичный | без токена | `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, `/docs`, `/openapi.json`, `/redoc` |
| Аутентифицированный | любой пользователь с токеном | `GET /api/auth/me`, `GET/PATCH /api/users/me`, `POST /api/users/me/password`, `GET /api/users`, `GET/POST /api/projects` |
| Участник проекта | `project_members` с ролью `owner` или `member` | `GET /api/projects/{project_id}`, список участников, все операции с задачами проекта (`GET/POST /api/projects/{project_id}/tasks`, `GET/PATCH/DELETE /api/tasks/{task_id}`, `POST /api/tasks/{task_id}/move`), чтение/создание комментариев, `GET /api/projects/{project_id}/stats` |
| Только `owner` проекта | роль `owner` в проекте | `PATCH/DELETE /api/projects/{project_id}`, `POST /api/projects/{project_id}/members`, `PATCH/DELETE /api/projects/{project_id}/members/{user_id}`, удаление любого комментария в проекте |
| Автор комментария | автор `comment.author_id == current_user.id` | `PATCH /api/comments/{comment_id}`, `DELETE /api/comments/{comment_id}` |
| Участник (выход) | любой участник | `DELETE /api/projects/{project_id}/members/{user_id}` для своего `user_id` (если он не последний `owner`) |

Особенности проверки доступа:

- Проверка проекта идёт первой: если проекта нет — `404 Project not found`;
  если проект есть, но пользователь не участник — `403 Not a project member`.
- Для задач: если задачи нет — `404 Task not found`; если задача есть, но
  пользователь не участник её проекта — `403 Not a project member`.
- Назначать исполнителем задачи (`assignee_id`) можно только пользователя,
  который является участником проекта, иначе `400 Assignee must be a project
  member`.
- Редактировать комментарий может только его автор (проверяется только
  авторство, без проверки членства в проекте). Удалять комментарий может автор
  или `owner` проекта, в котором находится задача комментария.

## Формат ошибок и HTTP-коды

Все ошибки FastAPI/приложения возвращаются в формате `{"detail": ...}`:

```json
{"detail": "Project not found"}
```

Ошибки валидации Pydantic (`422`) содержат массив в `detail`:

```json
{
  "detail": [
    {
      "type": "string_too_short",
      "loc": ["body", "title"],
      "msg": "String should have at least 1 character",
      "input": ""
    }
  ]
}
```

| Код | Когда возникает |
|---|---|
| `200` | Успешное чтение, обновление, перемещение |
| `201` | Создание ресурса (регистрация, проект, участник, задача, комментарий) |
| `204` | Успешное удаление или смена пароля (тело ответа пустое) |
| `400` | Нарушение бизнес-правила: неверный текущий пароль (`Current password is incorrect`), попытка оставить проект без owner (`Project must have at least one owner`), исполнитель не участник проекта (`Assignee must be a project member`) |
| `401` | Нет/невалидный/просроченный токен, неверные email/пароль (`Invalid email or password`), отсутствует аутентификация (`Not authenticated`) |
| `403` | Недостаточно прав: не участник проекта (`Not a project member`), действие не для owner (`Only project owner can perform this action`), редактирование чужого комментария (`Only comment author can edit this comment`), удаление чужого комментария не owner (`Only comment author or project owner can delete this comment`) |
| `404` | Ресурс не найден: `Project not found`, `Task not found`, `Comment not found`, `User not found`, `Member not found` |
| `409` | Конфликт: `Email already registered`, `User is already a member` |
| `422` | Ошибка валидации тела, query-параметра или path-параметра (невалидный UUID, enum, слишком короткая строка, отсутствует обязательное поле и т.п.) |

## Общие модели ответов

### UserPublic

Краткая информация о пользователе (используется в проектах, задачах,
комментариях, статистике).

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID | Идентификатор пользователя |
| `email` | string | Email |
| `name` | string | Имя |
| `avatar_url` | string \| null | URL аватара |

```json
{
  "id": "11111111-1111-4111-8111-111111111111",
  "email": "alice@example.com",
  "name": "Алиса Иванова",
  "avatar_url": "https://ui-avatars.com/api/?name=Alice+Ivanova&background=6366f1&color=fff"
}
```

### UserOut

`UserPublic` + профильные поля.

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID | Идентификатор |
| `email` | string | Email |
| `name` | string | Имя |
| `avatar_url` | string \| null | URL аватара |
| `bio` | string \| null | О себе |
| `created_at` | datetime | Дата регистрации (ISO 8601, UTC) |

```json
{
  "id": "11111111-1111-4111-8111-111111111111",
  "email": "alice@example.com",
  "name": "Алиса Иванова",
  "avatar_url": null,
  "bio": null,
  "created_at": "2026-12-26T10:00:00Z"
}
```

### TokenResponse

| Поле | Тип | Описание |
|---|---|---|
| `access_token` | string | JWT для заголовка `Authorization: Bearer` |
| `token_type` | string | Всегда `"bearer"` |
| `user` | UserOut | Пользователь, для которого выдан токен |

### ProjectOut

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID | Идентификатор проекта |
| `name` | string | Название |
| `description` | string \| null | Описание |
| `color` | string | Цвет проекта (hex, по умолчанию `#6366f1`) |
| `owner_id` | UUID | Пользователь-владелец (`projects.owner_id`) |
| `created_at` | datetime | Создан |
| `updated_at` | datetime | Обновлён |
| `role` | `"owner"` \| `"member"` | Роль текущего пользователя в проекте |
| `members_count` | int | Количество участников |
| `tasks_count` | int | Количество задач проекта |

### ProjectDetail

`ProjectOut` + поле `members`.

| Поле | Тип | Описание |
|---|---|---|
| `members` | ProjectMemberOut[] | Участники проекта; сортировка: `joined_at asc`, затем owner раньше member, затем `user_id asc` |

```json
{
  "id": "22222222-2222-4222-8222-222222222222",
  "name": "Website Redesign",
  "description": "Новый сайт",
  "color": "#6366f1",
  "owner_id": "11111111-1111-4111-8111-111111111111",
  "created_at": "2026-12-26T10:00:00Z",
  "updated_at": "2026-12-26T10:00:00Z",
  "role": "owner",
  "members_count": 1,
  "tasks_count": 0,
  "members": [
    {
      "user": {
        "id": "11111111-1111-4111-8111-111111111111",
        "email": "alice@example.com",
        "name": "Алиса Иванова",
        "avatar_url": null
      },
      "role": "owner",
      "joined_at": "2026-12-26T10:00:00Z"
    }
  ]
}
```

### ProjectMemberOut

| Поле | Тип | Описание |
|---|---|---|
| `user` | UserPublic | Пользователь |
| `role` | `"owner"` \| `"member"` | Роль в проекте |
| `joined_at` | datetime | Когда добавлен в проект |

### TaskOut

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID | Идентификатор задачи |
| `project_id` | UUID | Проект |
| `title` | string | Название (1..200 символов) |
| `description` | string \| null | Описание |
| `status` | `"todo"` \| `"in_progress"` \| `"done"` | Статус/колонка |
| `priority` | `"low"` \| `"medium"` \| `"high"` \| `"urgent"` | Приоритет |
| `assignee_id` | UUID \| null | Исполнитель |
| `assignee` | UserPublic \| null | Вложенный объект исполнителя (если назначен) |
| `due_date` | datetime \| null | Срок |
| `position` | int | Позиция в колонке (0-based) |
| `created_by_id` | UUID \| null | Автор задачи |
| `created_at` | datetime | Создана |
| `updated_at` | datetime | Обновлена |
| `comments_count` | int | Количество комментариев к задаче |

```json
{
  "id": "33333333-3333-4333-8333-333333333333",
  "project_id": "22222222-2222-4222-8222-222222222222",
  "title": "Сверстать главную",
  "description": "Адаптивная вёрстка",
  "status": "todo",
  "priority": "high",
  "assignee_id": "11111111-1111-4111-8111-111111111111",
  "assignee": {
    "id": "11111111-1111-4111-8111-111111111111",
    "email": "alice@example.com",
    "name": "Алиса Иванова",
    "avatar_url": null
  },
  "due_date": "2027-01-05T12:00:00Z",
  "position": 0,
  "created_by_id": "11111111-1111-4111-8111-111111111111",
  "created_at": "2026-12-26T10:10:00Z",
  "updated_at": "2026-12-26T10:10:00Z",
  "comments_count": 2
}
```

### CommentOut

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID | Идентификатор комментария |
| `task_id` | UUID | Задача |
| `author_id` | UUID | Автор |
| `author` | UserPublic | Вложенный объект автора |
| `body` | string | Текст (1..5000 символов) |
| `created_at` | datetime | Создан |
| `updated_at` | datetime | Обновлён |

```json
{
  "id": "44444444-4444-4444-8444-444444444444",
  "task_id": "33333333-3333-4333-8333-333333333333",
  "author_id": "11111111-1111-4111-8111-111111111111",
  "author": {
    "id": "11111111-1111-4111-8111-111111111111",
    "email": "alice@example.com",
    "name": "Алиса Иванова",
    "avatar_url": null
  },
  "body": "Нужно добавить мобильное меню",
  "created_at": "2026-12-26T11:00:00Z",
  "updated_at": "2026-12-26T11:00:00Z"
}
```

### StatsOut

| Поле | Тип | Описание |
|---|---|---|
| `total_tasks` | int | Всего задач в проекте |
| `by_status` | object | Счётчики по статусам; всегда содержит ключи `todo`, `in_progress`, `done` |
| `by_priority` | object | Счётчики по приоритетам; всегда содержит ключи `low`, `medium`, `high`, `urgent` |
| `overdue_count` | int | Задачи с `due_date < now` и `status != done` |
| `completion_rate` | float | `round(done / total_tasks * 100, 1)`; `0.0` при `total_tasks == 0` |
| `unassigned_count` | int | Задачи с `assignee_id = null` |
| `by_assignee` | AssigneeStats[] | Статистика по исполнителям, назначенным хотя бы на одну задачу проекта; сортировка `total desc`, затем `user.name asc` |
| `due_soon_count` | int | Задачи не в `done` с `due_date` в окне `[now, now + 7 дней]` |

`AssigneeStats`:

| Поле | Тип | Описание |
|---|---|---|
| `user` | UserPublic | Исполнитель |
| `total` | int | Всего задач у исполнителя |
| `todo` | int | В статусе `todo` |
| `in_progress` | int | В статусе `in_progress` |
| `done` | int | В статусе `done` |
| `overdue` | int | Просрочено среди задач исполнителя |

## Эндпоинты

### Health

#### `GET /api/health`

Доступ: публичный. Проверка живости backend.

**Запрос:** без параметров и тела.

**Ответ `200`:**

```json
{"status": "ok"}
```

**Ошибки:** нет (кроме сетевых/инфраструктурных).

---

### Auth

#### `POST /api/auth/register`

Доступ: публичный. Регистрация пользователя и выдача JWT. Email нормализуется
(обрезаются пробелы, приводится к нижнему регистру); проверка дубликата
выполняется без учёта регистра.

**Тело (`RegisterRequest`):**

| Поле | Тип | Обязательное | Ограничения |
|---|---|---|---|
| `email` | string (EmailStr) | да | корректный email |
| `name` | string | да | 1..120 символов |
| `password` | string | да | минимум 8 символов |

```json
{
  "email": "alice@example.com",
  "name": "Алиса Иванова",
  "password": "password123"
}
```

**Ответ `201 TokenResponse`:**

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "user": {
    "id": "11111111-1111-4111-8111-111111111111",
    "email": "alice@example.com",
    "name": "Алиса Иванова",
    "avatar_url": null,
    "bio": null,
    "created_at": "2026-12-26T10:00:00Z"
  }
}
```

**Ошибки:** `409 {"detail": "Email already registered"}`; `422` — невалидный
email, короткий пароль, пустое имя, отсутствующие поля.

#### `POST /api/auth/login`

Доступ: публичный. Вход по email и паролю (email сравнивается без учёта
регистра и с обрезкой пробелов).

**Тело (`LoginRequest`):**

| Поле | Тип | Обязательное |
|---|---|---|
| `email` | string (EmailStr) | да |
| `password` | string | да |

```json
{"email": "alice@example.com", "password": "password123"}
```

**Ответ `200 TokenResponse`** — как в регистрации.

**Ошибки:** `401 {"detail": "Invalid email or password"}` (с заголовком
`WWW-Authenticate: Bearer`) при неверном email или пароле; `422` — невалидные
поля.

#### `GET /api/auth/me`

Доступ: аутентифицированный пользователь. Возвращает текущего пользователя.
Идентичен `GET /api/users/me`.

**Запрос:** заголовок `Authorization: Bearer <token>`.

**Ответ `200 UserOut`:**

```json
{
  "id": "11111111-1111-4111-8111-111111111111",
  "email": "alice@example.com",
  "name": "Алиса Иванова",
  "avatar_url": null,
  "bio": null,
  "created_at": "2026-12-26T10:00:00Z"
}
```

**Ошибки:** `401` (нет токена / невалидный токен).

---

### Users

#### `GET /api/users/me`

Доступ: аутентифицированный пользователь. Текущий профиль.

**Ответ `200 UserOut`** (как выше).

**Ошибки:** `401`.

#### `PATCH /api/users/me`

Доступ: аутентифицированный пользователь. Частичное обновление своего
профиля.

**Тело (`UserUpdate`)** — любое подмножество полей:

| Поле | Тип | Ограничения | Поведение при `null` |
|---|---|---|---|
| `name` | string \| null | 1..120 | Игнорируется (имя не меняется) |
| `email` | string \| null | корректный email | Игнорируется; непустое значение нормализуется (trim + lower) и проверяется на занятость другим пользователем |
| `bio` | string \| null | — | Очищает `bio` |
| `avatar_url` | string \| null | до 500 символов | Очищает `avatar_url` |

```json
{
  "name": "Алиса Купер",
  "bio": "Product designer",
  "avatar_url": "https://example.com/avatar.png"
}
```

**Ответ `200 UserOut`** с обновлёнными полями.

**Ошибки:** `401`; `409 {"detail": "Email already registered"}` при смене email
на занятый другим пользователем (указание своего же email разрешено); `422` —
невалидный email, пустое/слишком длинное имя, слишком длинный `avatar_url`,
неизвестный тип поля.

#### `POST /api/users/me/password`

Доступ: аутентифицированный пользователь. Смена пароля.

**Тело (`PasswordChange`):**

| Поле | Тип | Обязательное | Ограничения |
|---|---|---|---|
| `current_password` | string | да | должен совпадать с текущим паролем |
| `new_password` | string | да | минимум 8 символов |

```json
{
  "current_password": "password123",
  "new_password": "newpassword456"
}
```

**Ответ `204`** без тела.

**Ошибки:** `400 {"detail": "Current password is incorrect"}` при неверном
текущем пароле; `401`; `422` — новый пароль короче 8 символов или отсутствуют
поля.

#### `GET /api/users`

Доступ: аутентифицированный пользователь. Поиск других пользователей
(например, для приглашения в проект).

**Query-параметры:**

| Параметр | Тип | Обязательное | Поведение |
|---|---|---|---|
| `search` | string | нет | Подстрока без учёта регистра по `email` или `name`; пробелы по краям обрезаются. Если не задан или пуст — возвращаются первые 20 пользователей (кроме текущего) |

Текущий пользователь исключается из результатов. Сортировка: `name asc`.
Лимит: 20 записей.

**Ответ `200 list[UserPublic]`:**

```json
[
  {
    "id": "55555555-5555-4555-8555-555555555555",
    "email": "bob@example.com",
    "name": "Боб Петров",
    "avatar_url": null
  }
]
```

**Ошибки:** `401`.

---

### Projects и участники

#### `GET /api/projects`

Доступ: аутентифицированный пользователь. Возвращает проекты, в которых
пользователь является участником (любая роль). Сортировка: `updated_at desc`,
затем `id asc`.

**Ответ `200 list[ProjectOut]`:**

```json
[
  {
    "id": "22222222-2222-4222-8222-222222222222",
    "name": "Website Redesign",
    "description": "Новый сайт",
    "color": "#6366f1",
    "owner_id": "11111111-1111-4111-8111-111111111111",
    "created_at": "2026-12-26T10:00:00Z",
    "updated_at": "2026-12-26T10:00:00Z",
    "role": "owner",
    "members_count": 3,
    "tasks_count": 12
  }
]
```

**Ошибки:** `401`.

#### `POST /api/projects`

Доступ: аутентифицированный пользователь. Создаёт проект; создатель становится
`owner` и первым участником.

**Тело (`ProjectCreate`):**

| Поле | Тип | Обязательное | Ограничения / значение по умолчанию |
|---|---|---|---|
| `name` | string | да | 1..120 символов |
| `description` | string \| null | нет | по умолчанию `null` |
| `color` | string | нет | до 20 символов, по умолчанию `"#6366f1"` |

```json
{
  "name": "Website Redesign",
  "description": "Новый сайт",
  "color": "#6366f1"
}
```

**Ответ `201 ProjectDetail`:** `role = "owner"`, `owner_id = current_user.id`,
`members_count = 1`, `tasks_count = 0`, `members` содержит создателя с ролью
`owner`.

**Ошибки:** `401`; `422` — пустое/слишком длинное имя, слишком длинный цвет.

#### `GET /api/projects/{project_id}`

Доступ: участник проекта (любая роль). Детальная информация с участниками.

**Path-параметры:** `project_id` — UUID проекта.

**Ответ `200 ProjectDetail`:** поля `ProjectOut` + `members`; `role` — роль
текущего пользователя.

**Ошибки:** `401`; `404 {"detail": "Project not found"}`; `403 {"detail": "Not a
project member"}`; `422` — невалидный UUID.

#### `PATCH /api/projects/{project_id}`

Доступ: только `owner` проекта. Частичное обновление проекта.

**Тело (`ProjectUpdate`)** — любое подмножество:

| Поле | Тип | Ограничения | Поведение при `null` |
|---|---|---|---|
| `name` | string \| null | 1..120 | Игнорируется (название не меняется) |
| `description` | string \| null | — | Очищает описание |
| `color` | string \| null | до 20 символов | Игнорируется (цвет не меняется) |

```json
{
  "name": "Website v2",
  "description": null,
  "color": "#8b5cf6"
}
```

**Ответ `200 ProjectDetail`** (с `role = "owner"` и актуальными участниками).

**Ошибки:** `401`; `404 Project not found`; `403 Not a project member` (если не
участник) или `403 Only project owner can perform this action` (если `member`);
`422`.

#### `DELETE /api/projects/{project_id}`

Доступ: только `owner` проекта. Удаляет проект; каскадно удаляются участники,
задачи и комментарии задач.

**Ответ `204`** без тела.

**Ошибки:** `401`; `404 Project not found`; `403` (не участник или не owner);
`422`.

#### `GET /api/projects/{project_id}/members`

Доступ: участник проекта. Список участников.

**Ответ `200 list[ProjectMemberOut]`.** Сортировка: `joined_at asc`, затем
`owner` раньше `member`, затем `user_id asc`.

```json
[
  {
    "user": {
      "id": "11111111-1111-4111-8111-111111111111",
      "email": "alice@example.com",
      "name": "Алиса Иванова",
      "avatar_url": null
    },
    "role": "owner",
    "joined_at": "2026-12-26T10:00:00Z"
  }
]
```

**Ошибки:** `401`; `404 Project not found`; `403 Not a project member`; `422`.

#### `POST /api/projects/{project_id}/members`

Доступ: только `owner` проекта. Приглашает **существующего** пользователя по
email (поиск без учёта регистра, email обрезается и приводится к нижнему
регистру). Пользователь добавляется с ролью `member`.

**Тело (`MemberInvite`):**

| Поле | Тип | Обязательное | Ограничения |
|---|---|---|---|
| `email` | string (EmailStr) | да | email существующего пользователя |
| `role` | `"member"` | нет | принимается только значение `"member"` (по умолчанию); `"owner"` → `422`. Назначить owner можно через `PATCH .../members/{user_id}` |

```json
{"email": "bob@example.com", "role": "member"}
```

**Ответ `201 ProjectMemberOut`** с `role = "member"`.

**Ошибки:** `401`; `404 Project not found`; `403` (не участник / не owner);
`404 {"detail": "User not found"}` если пользователь с таким email не
зарегистрирован; `409 {"detail": "User is already a member"}`; `422` —
невалидный email или роль не `"member"`.

#### `PATCH /api/projects/{project_id}/members/{user_id}`

Доступ: только `owner` проекта. Смена роли участника.

**Path-параметры:** `project_id` — UUID проекта; `user_id` — UUID пользователя
(участника).

**Тело (`MemberUpdate`):**

| Поле | Тип | Обязательное | Допустимые значения |
|---|---|---|---|
| `role` | string | да | `"owner"` \| `"member"` |

```json
{"role": "owner"}
```

**Ответ `200 ProjectMemberOut`** с новой ролью.

Поведение:
- Повышение `member` → `owner` разрешено.
- Понижение `owner` → `member`, если это последний owner проекта, запрещено:
  `400 {"detail": "Project must have at least one owner"}`.
- Если понижаемый owner является `projects.owner_id` и в проекте есть другой
  owner, поле `projects.owner_id` переводится на другого owner (самого раннего
  по `joined_at`).

**Ошибки:** `401`; `404 Project not found`; `403` (не участник / не owner);
`404 {"detail": "Member not found"}` если пользователь не участник проекта;
`400` (последний owner); `422` — неверная роль/UUID.

#### `DELETE /api/projects/{project_id}/members/{user_id}`

Доступ:
- `owner` проекта может удалить любого участника;
- любой участник может удалить сам себя (выйти из проекта);
- `member` не может удалить другого участника →
  `403 {"detail": "Only project owner can perform this action"}`.

**Path-параметры:** `project_id` — UUID проекта; `user_id` — UUID удаляемого
пользователя.

**Ответ `204`** без тела.

Поведение:
- Нельзя удалить последнего `owner` (в том числе выйти последнему owner):
  `400 {"detail": "Project must have at least one owner"}`.
- Если удаляется owner, являющийся `projects.owner_id`, и остаётся другой
  owner, `owner_id` переводится на другого owner (самого раннего по
  `joined_at`).
- Удаление участника не удаляет его задачи/комментарии (задачи остаются с
  `assignee_id` удалённого пользователя, если пользователь не удалён из
  системы).

**Ошибки:** `401`; `404 Project not found`; `403 Not a project member` (текущий
пользователь не участник) или `403 Only project owner can perform this action`;
`404 {"detail": "Member not found"}`; `400` (последний owner); `422`.

---

### Tasks

Все эндпоинты задач требуют аутентификации и членства в проекте задачи.
Любой участник проекта (включая `member`) может создавать, читать,
редактировать, перемещать и удалять любые задачи проекта.

#### `GET /api/projects/{project_id}/tasks`

Доступ: участник проекта. Список задач проекта с фильтрацией и сортировкой.

**Query-параметры** (все необязательны, комбинируются через логическое И):

| Параметр | Тип | Поведение |
|---|---|---|
| `search` | string | Подстрока без учёта регистра в `title` или `description` (`ILIKE %search%`). Пустая строка игнорируется |
| `status` | `todo` \| `in_progress` \| `done` | Точное совпадение статуса |
| `priority` | `low` \| `medium` \| `high` \| `urgent` | Точное совпадение приоритета |
| `assignee_id` | UUID | Точное совпадение `assignee_id` |
| `overdue` | bool (по умолчанию `false`) | Только при `true`: `due_date IS NOT NULL AND due_date < now(UTC) AND status != 'done'`. При `false`/отсутствии фильтр не применяется |

**Сортировка ответа:** по колонкам `todo` → `in_progress` → `done`, внутри
колонки `position asc`, затем `created_at asc`, затем `id asc`.

**Ответ `200 list[TaskOut]`** (с полем `comments_count` для каждой задачи).

```json
[
  {
    "id": "33333333-3333-4333-8333-333333333333",
    "project_id": "22222222-2222-4222-8222-222222222222",
    "title": "Сверстать главную",
    "description": "Адаптивная вёрстка",
    "status": "todo",
    "priority": "high",
    "assignee_id": "11111111-1111-4111-8111-111111111111",
    "assignee": {
      "id": "11111111-1111-4111-8111-111111111111",
      "email": "alice@example.com",
      "name": "Алиса Иванова",
      "avatar_url": null
    },
    "due_date": "2027-01-05T12:00:00Z",
    "position": 0,
    "created_by_id": "11111111-1111-4111-8111-111111111111",
    "created_at": "2026-12-26T10:10:00Z",
    "updated_at": "2026-12-26T10:10:00Z",
    "comments_count": 2
  }
]
```

**Ошибки:** `401`; `404 Project not found`; `403 Not a project member`; `422` —
невалидный UUID/статус/приоритет/булево значение.

#### `POST /api/projects/{project_id}/tasks`

Доступ: участник проекта. Создание задачи в указанной колонке.

**Тело (`TaskCreate`):**

| Поле | Тип | Обязательное | По умолчанию | Ограничения |
|---|---|---|---|---|
| `title` | string | да | — | 1..200 символов |
| `description` | string \| null | нет | `null` | — |
| `status` | enum | нет | `"todo"` | `todo` \| `in_progress` \| `done` |
| `priority` | enum | нет | `"medium"` | `low` \| `medium` \| `high` \| `urgent` |
| `assignee_id` | UUID \| null | нет | `null` | если задан — пользователь должен быть участником проекта |
| `due_date` | datetime \| null | нет | `null` | ISO 8601 |

```json
{
  "title": "Сверстать главную",
  "description": "Адаптивная вёрстка",
  "status": "todo",
  "priority": "high",
  "assignee_id": "11111111-1111-4111-8111-111111111111",
  "due_date": "2027-01-05T12:00:00Z"
}
```

**Ответ `201 TaskOut`:**
- `created_by_id = current_user.id`;
- `comments_count = 0`;
- `position = max(position в колонке (project_id, status)) + 1`, либо `0`, если
  колонка пуста (задача добавляется в конец колонки).

**Ошибки:** `401`; `404 Project not found`; `403 Not a project member`;
`400 {"detail": "Assignee must be a project member"}`; `422` — пустой/длинный
`title`, неверный enum/дата/UUID.

#### `GET /api/tasks/{task_id}`

Доступ: участник проекта задачи. Получить задачу.

**Path-параметры:** `task_id` — UUID задачи.

**Ответ `200 TaskOut`** с актуальным `comments_count`.

**Ошибки:** `401`; `404 {"detail": "Task not found"}`; `403 {"detail": "Not a
project member"}`; `422` — невалидный UUID.

#### `PATCH /api/tasks/{task_id}`

Доступ: участник проекта задачи. Частичное обновление задачи.

**Тело (`TaskUpdate`)** — любое подмножество полей:

| Поле | Тип | Ограничения | Поведение при `null` / отсутствии |
|---|---|---|---|
| `title` | string \| null | 1..200 | `null` игнорируется (название не меняется) |
| `description` | string \| null | — | `null` очищает описание |
| `status` | enum \| null | `todo` \| `in_progress` \| `done` | `null` игнорируется; смена статуса запускает перемещение (см. ниже) |
| `priority` | enum \| null | `low` \| `medium` \| `high` \| `urgent` | `null` игнорируется |
| `assignee_id` | UUID \| null | если не `null` — участник проекта | `null` снимает исполнителя |
| `due_date` | datetime \| null | ISO 8601 | `null` очищает срок |
| `position` | int \| null | >= 0 | если передан — задача перемещается на позицию в колонке (см. ниже) |

```json
{
  "title": "Сверстать главную страницу",
  "description": null,
  "priority": "urgent",
  "assignee_id": null,
  "due_date": "2027-01-10T12:00:00Z"
}
```

Поведение `status`/`position`:
- Если `status` не изменился и `position` не передан — порядок в колонке не
  меняется.
- Если `status` изменён без `position` — задача добавляется в конец новой
  колонки, позиции исходной и целевой колонок перенумеровываются в `0..n-1`.
- Если передан `position` (с `status` или без) — выполняется тот же алгоритм,
  что и в `POST /api/tasks/{task_id}/move`: `status` берётся из тела, если
  передан непустой, иначе остаётся текущим; `position` зажимается в
  `[0, len(целевой колонки)]`.
- Если `status` передан без `position` и совпадает с текущим статусом —
  перемещения нет.

**Ответ `200 TaskOut`.**

**Ошибки:** `401`; `404 Task not found`; `403 Not a project member`;
`400 {"detail": "Assignee must be a project member"}`; `422` — пустой `title`,
неверный enum/UUID/дата, отрицательный `position`.

#### `DELETE /api/tasks/{task_id}`

Доступ: участник проекта задачи. Удаляет задачу; комментарии задачи удаляются
каскадно.

**Ответ `204`** без тела.

**Ошибки:** `401`; `404 Task not found`; `403 Not a project member`; `422`.

#### `POST /api/tasks/{task_id}/move`

Доступ: участник проекта задачи. Перемещение задачи между колонками и/или
изменение позиции внутри колонки.

**Тело (`TaskMove`):**

| Поле | Тип | Обязательное | Ограничения |
|---|---|---|---|
| `status` | enum | да | `todo` \| `in_progress` \| `done` |
| `position` | int | да | >= 0 |

```json
{"status": "in_progress", "position": 1}
```

**Ответ `200 TaskOut`** с новыми `status` и `position`.

Алгоритм:
1. Исходная колонка — задачи проекта с текущим статусом (кроме перемещаемой),
   упорядоченные по `position asc, created_at asc, id asc`.
2. Если целевой статус совпадает с исходным — целевой список равен исходному
   (без задачи); иначе целевой список — задачи проекта с `status = body.status`
   (кроме перемещаемой), упорядоченные так же.
3. `position` зажимается в `[0, len(целевой колонки)]`; задача вставляется в
   целевой список по этому индексу.
4. Позиции целевой колонки перенумеровываются `0..n-1`; если статус изменился,
   позиции исходной колонки также перенумеровываются `0..n-1`.
5. Обновляется `updated_at`, изменения сохраняются.

**Ошибки:** `401`; `404 Task not found`; `403 Not a project member`; `422` —
отсутствует `status`/`position`, неверный enum, `position < 0`, невалидный UUID.

---

### Comments

#### `GET /api/tasks/{task_id}/comments`

Доступ: участник проекта задачи. Комментарии задачи в порядке `created_at asc,
id asc`.

**Ответ `200 list[CommentOut]`:**

```json
[
  {
    "id": "44444444-4444-4444-8444-444444444444",
    "task_id": "33333333-3333-4333-8333-333333333333",
    "author_id": "11111111-1111-4111-8111-111111111111",
    "author": {
      "id": "11111111-1111-4111-8111-111111111111",
      "email": "alice@example.com",
      "name": "Алиса Иванова",
      "avatar_url": null
    },
    "body": "Нужно добавить мобильное меню",
    "created_at": "2026-12-26T11:00:00Z",
    "updated_at": "2026-12-26T11:00:00Z"
  }
]
```

**Ошибки:** `401`; `404 Task not found`; `403 Not a project member`; `422`.

#### `POST /api/tasks/{task_id}/comments`

Доступ: участник проекта задачи. Создаёт комментарий от имени текущего
пользователя.

**Тело (`CommentCreate`):**

| Поле | Тип | Обязательное | Ограничения |
|---|---|---|---|
| `body` | string | да | 1..5000 символов |

```json
{"body": "Нужно добавить мобильное меню"}
```

**Ответ `201 CommentOut`** с `author = current_user` и `author_id =
current_user.id`.

**Ошибки:** `401`; `404 Task not found`; `403 Not a project member`; `422` —
пустое или слишком длинное тело.

#### `PATCH /api/comments/{comment_id}`

Доступ: только автор комментария. Редактирование текста.

**Path-параметры:** `comment_id` — UUID комментария.

**Тело (`CommentCreate`):**

```json
{"body": "Обновлённый комментарий"}
```

**Ответ `200 CommentOut`** с обновлённым `body` и `updated_at`.

**Ошибки:** `401`; `404 {"detail": "Comment not found"}`; `403 {"detail": "Only
comment author can edit this comment"}`; `422` — пустое/длинное тело.

> Проверяется только авторство комментария; членство в проекте на этом
> эндпоинте отдельно не проверяется.

#### `DELETE /api/comments/{comment_id}`

Доступ: автор комментария или `owner` проекта, в котором находится задача
комментария.

**Path-параметры:** `comment_id` — UUID комментария.

**Ответ `204`** без тела.

**Ошибки:** `401`; `404 {"detail": "Comment not found"}`; `403 {"detail": "Only
comment author or project owner can delete this comment"}` (пользователь не
автор и не owner проекта); `422`.

---

### Stats

#### `GET /api/projects/{project_id}/stats`

Доступ: участник проекта. Агрегированная статистика по всем задачам проекта
(`now` — текущее время UTC).

**Path-параметры:** `project_id` — UUID проекта.

**Ответ `200 StatsOut`:**

```json
{
  "total_tasks": 10,
  "by_status": {"todo": 4, "in_progress": 3, "done": 3},
  "by_priority": {"low": 2, "medium": 4, "high": 3, "urgent": 1},
  "overdue_count": 1,
  "completion_rate": 30.0,
  "unassigned_count": 2,
  "by_assignee": [
    {
      "user": {
        "id": "55555555-5555-4555-8555-555555555555",
        "email": "bob@example.com",
        "name": "Боб Петров",
        "avatar_url": null
      },
      "total": 5,
      "todo": 1,
      "in_progress": 2,
      "done": 2,
      "overdue": 1
    }
  ],
  "due_soon_count": 2
}
```

Правила расчёта:
- `by_status` всегда содержит ключи `todo`, `in_progress`, `done` (включая
  нулевые значения).
- `by_priority` всегда содержит ключи `low`, `medium`, `high`, `urgent` (включая
  нулевые значения).
- `overdue_count` — число задач проекта с `due_date IS NOT NULL`, `due_date <
  now`, `status != done`.
- `due_soon_count` — число задач проекта с `status != done`, `due_date IS NOT
  NULL` и `now <= due_date <= now + 7 дней`.
- `completion_rate` — процент задач в `done`, округлённый до 1 знака после
  запятой (`0.0` при отсутствии задач).
- `unassigned_count` — число задач с `assignee_id = null`.
- `by_assignee` — только исполнители, назначенные хотя бы на одну задачу
  проекта; `total`/`todo`/`in_progress`/`done`/`overdue` считаются по задачам
  этого исполнителя; сортировка `total desc`, затем `user.name asc`.

**Ошибки:** `401`; `404 Project not found`; `403 Not a project member`; `422` —
невалидный UUID.

---

## Сводная таблица эндпоинтов

| Метод | Путь | Доступ | Успех |
|---|---|---|---|
| GET | `/api/health` | публичный | 200 |
| POST | `/api/auth/register` | публичный | 201 |
| POST | `/api/auth/login` | публичный | 200 |
| GET | `/api/auth/me` | аутентифицированный | 200 |
| GET | `/api/users/me` | аутентифицированный | 200 |
| PATCH | `/api/users/me` | аутентифицированный | 200 |
| POST | `/api/users/me/password` | аутентифицированный | 204 |
| GET | `/api/users` | аутентифицированный | 200 |
| GET | `/api/projects` | аутентифицированный | 200 |
| POST | `/api/projects` | аутентифицированный | 201 |
| GET | `/api/projects/{project_id}` | участник проекта | 200 |
| PATCH | `/api/projects/{project_id}` | owner проекта | 200 |
| DELETE | `/api/projects/{project_id}` | owner проекта | 204 |
| GET | `/api/projects/{project_id}/members` | участник проекта | 200 |
| POST | `/api/projects/{project_id}/members` | owner проекта | 201 |
| PATCH | `/api/projects/{project_id}/members/{user_id}` | owner проекта | 200 |
| DELETE | `/api/projects/{project_id}/members/{user_id}` | owner или сам участник | 204 |
| GET | `/api/projects/{project_id}/tasks` | участник проекта | 200 |
| POST | `/api/projects/{project_id}/tasks` | участник проекта | 201 |
| GET | `/api/tasks/{task_id}` | участник проекта задачи | 200 |
| PATCH | `/api/tasks/{task_id}` | участник проекта задачи | 200 |
| DELETE | `/api/tasks/{task_id}` | участник проекта задачи | 204 |
| POST | `/api/tasks/{task_id}/move` | участник проекта задачи | 200 |
| GET | `/api/tasks/{task_id}/comments` | участник проекта задачи | 200 |
| POST | `/api/tasks/{task_id}/comments` | участник проекта задачи | 201 |
| PATCH | `/api/comments/{comment_id}` | автор комментария | 200 |
| DELETE | `/api/comments/{comment_id}` | автор или owner проекта | 204 |
| GET | `/api/projects/{project_id}/stats` | участник проекта | 200 |

## Примеры curl

Примеры предполагают запущенный backend на `http://localhost:8000` и наличие
`jq` для извлечения полей из JSON (можно заменить на `python3 -c`).

### Переменные окружения

```bash
BASE=http://localhost:8000/api
```

### 1. Регистрация

```bash
curl -s -X POST "$BASE/auth/register" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "dave@example.com",
    "name": "Дэйв Смирнов",
    "password": "password123"
  }'
```

### 2. Логин и получение токена

Можно войти под демо-аккаунтом `alice@example.com` / `password123`:

```bash
TOKEN=$(curl -s -X POST "$BASE/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email": "alice@example.com", "password": "password123"}' \
  | jq -r '.access_token')

echo "$TOKEN"
```

### 3. Текущий пользователь

```bash
curl -s "$BASE/auth/me" \
  -H "Authorization: Bearer $TOKEN"
```

### 4. Создание проекта

```bash
PROJECT_ID=$(curl -s -X POST "$BASE/projects" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Запуск мобильной версии",
    "description": "Подготовка релиза TaskFlow для мобильных устройств",
    "color": "#0ea5e9"
  }' | jq -r '.id')

echo "$PROJECT_ID"
```

### 5. Поиск пользователя и приглашение в проект

```bash
BOB_ID=$(curl -s "$BASE/users?search=bob" \
  -H "Authorization: Bearer $TOKEN" | jq -r '.[0].id')

curl -s -X POST "$BASE/projects/$PROJECT_ID/members" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"email": "bob@example.com", "role": "member"}'
```

### 6. Создание задачи с исполнителем и сроком

```bash
TASK_ID=$(curl -s -X POST "$BASE/projects/$PROJECT_ID/tasks" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{
    \"title\": \"Собрать beta-сборку iOS\",
    \"description\": \"Прогнать смоук-тесты и выложить в TestFlight\",
    \"status\": \"todo\",
    \"priority\": \"high\",
    \"assignee_id\": \"$BOB_ID\",
    \"due_date\": \"2027-01-15T12:00:00Z\"
  }" | jq -r '.id')

echo "$TASK_ID"
```

### 7. Перемещение задачи по доске

```bash
curl -s -X POST "$BASE/tasks/$TASK_ID/move" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status": "in_progress", "position": 0}'
```

### 8. Комментарий к задаче

```bash
COMMENT_ID=$(curl -s -X POST "$BASE/tasks/$TASK_ID/comments" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"body": "Сборка готова, проверяю на тестовых устройствах."}' \
  | jq -r '.id')

curl -s "$BASE/tasks/$TASK_ID/comments" \
  -H "Authorization: Bearer $TOKEN"
```

### 9. Фильтры и поиск задач

```bash
# Поиск по названию/описанию + фильтр по приоритету и просроченным
curl -s "$BASE/projects/$PROJECT_ID/tasks?search=beta&priority=high&overdue=false" \
  -H "Authorization: Bearer $TOKEN"

# Задачи конкретного исполнителя в колонке in_progress
curl -s "$BASE/projects/$PROJECT_ID/tasks?status=in_progress&assignee_id=$BOB_ID" \
  -H "Authorization: Bearer $TOKEN"
```

### 10. Статистика проекта

```bash
curl -s "$BASE/projects/$PROJECT_ID/stats" \
  -H "Authorization: Bearer $TOKEN"
```

### 11. Редактирование и удаление (примеры)

```bash
# Частичное обновление задачи: очистить описание и срок, сменить приоритет
curl -s -X PATCH "$BASE/tasks/$TASK_ID" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"description": null, "due_date": null, "priority": "urgent"}'

# Смена роли участника (только owner проекта)
# curl -s -X PATCH "$BASE/projects/$PROJECT_ID/members/$BOB_ID" \
#   -H "Authorization: Bearer $TOKEN" \
#   -H "Content-Type: application/json" \
#   -d '{"role": "owner"}'

# Удаление комментария (автор или owner проекта)
curl -s -X DELETE "$BASE/comments/$COMMENT_ID" \
  -H "Authorization: Bearer $TOKEN" \
  -o /dev/null -w "%{http_code}\n"

# Удаление задачи (каскадно удаляет комментарии)
curl -s -X DELETE "$BASE/tasks/$TASK_ID" \
  -H "Authorization: Bearer $TOKEN" \
  -o /dev/null -w "%{http_code}\n"
```

### 12. Смена пароля и профиль

```bash
curl -s -X PATCH "$BASE/users/me" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "Алиса Купер", "bio": "Product manager"}'

curl -s -X POST "$BASE/users/me/password" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"current_password": "password123", "new_password": "newpassword456"}' \
  -o /dev/null -w "%{http_code}\n"
```

## Интерактивная документация

При запущенном backend доступны:

- **Swagger UI:** <http://localhost:8000/docs> — интерактивное выполнение
  запросов с авторизацией (кнопка **Authorize** → Bearer-токен).
- **OpenAPI-схема:** <http://localhost:8000/openapi.json>.
- **ReDoc:** <http://localhost:8000/redoc>.

При обращении через frontend в Docker-режиме используйте базовый URL
`http://localhost:3000/api`, а Swagger UI — по-прежнему на порту backend
(`http://localhost:8000/docs`).
