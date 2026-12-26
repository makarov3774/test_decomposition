# TaskFlow — Архитектура и API-контракт

Документ фиксирует фундамент TaskFlow (T1) и является обязательным контрактом для
всех feature-задач. Backend — FastAPI + SQLAlchemy 2.x (sync) + PostgreSQL
(psycopg3), frontend — React + TypeScript + Vite. Все JSON-поля — `snake_case`.

## 1. Структура репозитория

```text
taskflow/
  backend/
    requirements.txt
    pytest.ini
    alembic.ini
    alembic/
      env.py
      script.py.mako
      versions/
        0001_initial.py
    app/
      __init__.py
      main.py                 # create_app(), app, CORS, health, подключение роутеров
      core/
        config.py             # Settings(BaseSettings), get_settings()
        database.py           # engine, SessionLocal, Base, get_db()
        security.py           # bcrypt + PyJWT (HS256)
      models/
        __init__.py
        enums.py              # MemberRole, TaskStatus, TaskPriority
        user.py
        project.py
        project_member.py
        task.py
        comment.py
      schemas/
        __init__.py           # реэкспорт всех схем
        user.py
        project.py
        task.py
        comment.py
        stats.py
      api/
        __init__.py
        deps.py               # get_current_user, get_project_membership, require_project_owner
        auth.py               # T2
        users.py              # T2
        projects.py           # T3
        tasks.py              # T4
        stats.py              # T5
    tests/
      __init__.py
      conftest.py             # SQLite, фикстуры db_session/client/user_factory/auth_headers/project_factory/task_factory
      test_health.py
  frontend/
    package.json
    vite.config.ts
    tsconfig.json
    tsconfig.node.json
    index.html
    .env.example
    .gitignore
    src/
      main.tsx
      App.tsx                 # маршруты + провайдеры
      vite-env.d.ts
      types.ts                # TS-типы контракта
      api/client.ts           # api<T>(), ApiError, http-хелперы, TOKEN_KEY
      context/ThemeContext.tsx
      context/AuthContext.tsx
      components/
        Layout.tsx
        ProtectedRoute.tsx
        Button.tsx
        Modal.tsx
        Avatar.tsx
        Spinner.tsx
        EmptyState.tsx
        PriorityBadge.tsx
        StatusBadge.tsx
        NotFoundPage.tsx      # реэкспорт из pages/NotFoundPage.tsx
      pages/
        LoginPage.tsx         # заглушка (T6)
        RegisterPage.tsx      # заглушка (T6)
        ProjectsPage.tsx      # заглушка (T7)
        BoardPage.tsx         # заглушка (T8)
        StatsPage.tsx         # заглушка (T9)
        ProfilePage.tsx       # заглушка (T6)
        NotFoundPage.tsx
      styles/index.css        # дизайн-система на CSS-переменных
      test/
        setup.ts
        utils.tsx             # renderWithProviders(ui, { route, user, token, mockFetch })
        app.test.tsx
  docs/
    ARCHITECTURE.md
```

## 2. Конфигурация backend

`app/core/config.py` — `Settings(BaseSettings)`, `env_file=".env"`, `extra="ignore"`:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://taskflow:taskflow@localhost:5432/taskflow` | SQLAlchemy URL; для тестов/локально допускается `sqlite:///...` |
| `SECRET_KEY` | dev-значение | Секрет подписи JWT (HS256) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `10080` | Время жизни access-токена (7 дней) |
| `CORS_ORIGINS` | `http://localhost:3000,http://localhost:5173` | Список origin через запятую |
| `PROJECT_NAME` | `TaskFlow` | Заголовок OpenAPI |

`get_settings()` кэширован через `lru_cache`. `Settings.cors_origins_list` возвращает
список origin. `database.py` создаёт `engine`, `SessionLocal`, `Base(DeclarativeBase)`
и генератор `get_db()`. Для SQLite автоматически задаётся
`check_same_thread=False`, а для in-memory URL — `StaticPool`.

### Аутентификация

- Пароли: `bcrypt` (`hash_password`, `verify_password`), длина пароля ≥ 8.
- JWT: PyJWT, алгоритм `HS256`, payload `{"sub": "<user.id>", "iat": ..., "exp": ...}`.
  `create_access_token(subject: str, expires_minutes: int | None = None)`;
  `decode_access_token(token)` возвращает payload (ошибки `jwt.InvalidTokenError`
  обрабатываются в `deps.get_current_user`).
- Заголовок: `Authorization: Bearer <token>`.
- Зависимости в `app/api/deps.py` (используются всеми роутерами):
  - `get_current_user`: `HTTPBearer(auto_error=False)`; нет/невалидный токен,
    несуществующий пользователь → `401 {"detail":"Not authenticated"}` или
    `401 {"detail":"Could not validate credentials"}` (с `WWW-Authenticate: Bearer`).
  - `get_project_membership(project_id, current_user, db)`: проекта нет → `404
    {"detail":"Project not found"}`; пользователь не участник → `403
    {"detail":"Not a project member"}`; иначе возвращает `ProjectMember`.
  - `require_project_owner`: поверх membership; роль не `owner` → `403
    {"detail":"Only project owner can perform this action"}`.

## 3. Модель данных

Все первичные ключи — `UUID` (`uuid4`, SQLAlchemy `Uuid(as_uuid=True)`), в SQLite
хранятся как `CHAR(32)`, в PostgreSQL — как `UUID`. Все временные поля —
`DateTime(timezone=True)`, UTC, сериализуются в ISO 8601. Enum-поля хранятся как
`VARCHAR` + `CHECK` (`native_enum=False, create_constraint=True`), значения —
строчные. Даты создания/обновления имеют `server_default=CURRENT_TIMESTAMP`;
`updated_at` обновляется ORM (`onupdate=func.now()`).

### users
| Поле | Тип | Ограничения |
|---|---|---|
| `id` | UUID | PK, default uuid4 |
| `email` | String(255) | NOT NULL, UNIQUE, index `ix_users_email` |
| `name` | String(120) | NOT NULL |
| `hashed_password` | String(255) | NOT NULL |
| `avatar_url` | String(500) | NULL |
| `bio` | Text | NULL |
| `created_at` | DateTime(tz) | NOT NULL, server default now |

### projects
| Поле | Тип | Ограничения |
|---|---|---|
| `id` | UUID | PK |
| `name` | String(120) | NOT NULL |
| `description` | Text | NULL |
| `color` | String(20) | NOT NULL, default `#6366f1` |
| `owner_id` | UUID | FK `users.id` ON DELETE CASCADE, NOT NULL |
| `created_at` | DateTime(tz) | NOT NULL |
| `updated_at` | DateTime(tz) | NOT NULL |

### project_members
| Поле | Тип | Ограничения |
|---|---|---|
| `project_id` | UUID | PK (composite), FK `projects.id` ON DELETE CASCADE |
| `user_id` | UUID | PK (composite), FK `users.id` ON DELETE CASCADE |
| `role` | Enum `member_role` | `owner` \| `member`, NOT NULL, default `member` |
| `joined_at` | DateTime(tz) | NOT NULL |

### tasks
| Поле | Тип | Ограничения |
|---|---|---|
| `id` | UUID | PK |
| `project_id` | UUID | FK `projects.id` ON DELETE CASCADE, NOT NULL |
| `title` | String(200) | NOT NULL |
| `description` | Text | NULL |
| `status` | Enum `task_status` | `todo` \| `in_progress` \| `done`, NOT NULL, default `todo` |
| `priority` | Enum `task_priority` | `low` \| `medium` \| `high` \| `urgent`, NOT NULL, default `medium` |
| `assignee_id` | UUID | FK `users.id` ON DELETE SET NULL, NULL |
| `due_date` | DateTime(tz) | NULL |
| `position` | Integer | NOT NULL, default `0` |
| `created_by_id` | UUID | FK `users.id` ON DELETE SET NULL, NULL |
| `created_at` | DateTime(tz) | NOT NULL |
| `updated_at` | DateTime(tz) | NOT NULL |

### comments
| Поле | Тип | Ограничения |
|---|---|---|
| `id` | UUID | PK |
| `task_id` | UUID | FK `tasks.id` ON DELETE CASCADE, NOT NULL |
| `author_id` | UUID | FK `users.id` ON DELETE CASCADE, NOT NULL |
| `body` | Text | NOT NULL (валидация 1..5000 в схеме) |
| `created_at` | DateTime(tz) | NOT NULL |
| `updated_at` | DateTime(tz) | NOT NULL |

### Связи и каскады

- `Project.owner` ↔ `User.projects_owned`; `Project.members` ↔ `ProjectMember.project`
  (`cascade="all, delete-orphan"`); `Project.tasks` ↔ `Task.project`
  (`cascade="all, delete-orphan"`).
- `ProjectMember.user` ↔ `User.memberships`; `User.memberships` — delete-orphan.
- `Task.assignee` ↔ `User.assigned_tasks` (`foreign_keys=Task.assignee_id`);
  `Task.created_by` ↔ `User.created_tasks` (`foreign_keys=Task.created_by_id`);
  `Task.comments` ↔ `Comment.task` (`cascade="all, delete-orphan"`).
- `Comment.author` ↔ `User.comments` (`cascade="all, delete-orphan"`).
- Удаление пользователя удаляет его проекты (owner CASCADE), членства и комментарии;
  `assignee_id`/`created_by_id` в задачах обнуляются (SET NULL).

### Alembic

- `alembic/env.py` берёт URL из `get_settings().DATABASE_URL`, импортирует
  `app.models` и использует `Base.metadata` как `target_metadata`.
- Начальная ревизия `0001_initial` создаёт все 5 таблиц, индекс `ix_users_email`,
  CHECK-констрейнты enum-полей и поддерживает downgrade до `base`.
- Проверено: `DATABASE_URL=sqlite:////tmp/taskflow.db alembic upgrade head` и
  `downgrade base`.

## 4. Pydantic-схемы (`app/schemas`)

Все схемы — Pydantic v2, `model_config = ConfigDict(from_attributes=True)` для
выходных моделей, JSON в `snake_case`.

- **user.py**: `UserPublic(id, email, name, avatar_url)`; `UserOut(+bio, created_at)`;
  `UserUpdate(name?, email?, bio?, avatar_url?)`; `PasswordChange(current_password,
  new_password ≥ 8)`; `RegisterRequest(email: EmailStr, name 1..120, password ≥ 8)`;
  `LoginRequest(email, password)`; `TokenResponse(access_token,
  token_type="bearer", user: UserOut)`.
- **project.py**: `ProjectCreate(name 1..120, description?, color?="#6366f1")`;
  `ProjectUpdate(name?, description?, color?)`; `MemberInvite(email: EmailStr,
  role: Literal["member"]="member")`; `MemberUpdate(role: Literal["owner","member"])`;
  `ProjectMemberOut(user: UserPublic, role, joined_at)`;
  `ProjectOut(id, name, description, color, owner_id, created_at, updated_at, role,
  members_count, tasks_count)`; `ProjectDetail(ProjectOut + members:
  list[ProjectMemberOut])`.
- **task.py**: `TaskStatusEnum = TaskStatus`, `TaskPriorityEnum = TaskPriority`;
  `TaskCreate(title 1..200, description?, status="todo", priority="medium",
  assignee_id?, due_date?)`; `TaskUpdate(title?, description?, status?, priority?,
  assignee_id?, due_date?, position? ≥ 0)`; `TaskMove(status, position ≥ 0)`;
  `TaskOut(id, project_id, title, description, status, priority, assignee_id,
  assignee: UserPublic|None, due_date, position, created_by_id, created_at,
  updated_at, comments_count=0)`.
- **comment.py**: `CommentCreate(body 1..5000)`;
  `CommentOut(id, task_id, author_id, author: UserPublic, body, created_at,
  updated_at)`.
- **stats.py**: `AssigneeStats(user: UserPublic, total, todo, in_progress, done,
  overdue)`; `StatsOut(total_tasks, by_status: dict[str,int], by_priority:
  dict[str,int], overdue_count, completion_rate: float 0..100 (1 знак),
  unassigned_count, by_assignee: list[AssigneeStats], due_soon_count)`.
- `schemas/__init__.py` реэкспортирует все перечисленные имена.

## 5. Формат ошибок и HTTP-коды

FastAPI возвращает ошибки в формате `{"detail": ...}`:

```json
{"detail": "Project not found"}
```

Ошибки валидации Pydantic — `422`:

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

| Код | Когда |
|---|---|
| `200` | Успешное чтение/обновление/перемещение |
| `201` | Создание (регистрация, проект, участник, задача, комментарий) |
| `204` | Успешное удаление или смена пароля (тело пустое) |
| `400` | Нарушение бизнес-правила (неверный текущий пароль, последний owner, assignee не участник) |
| `401` | Нет/невалидный/просроченный токен, неверные email/пароль |
| `403` | Недостаточно прав (не участник проекта, не owner, чужая операция) |
| `404` | Ресурс не найден |
| `409` | Конфликт (email уже занят, пользователь уже участник проекта) |
| `422` | Ошибка валидации тела/параметров |

## 6. Права доступа

- **Публично**: `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`,
  `/openapi.json`, `/docs`, `/redoc`.
- **Авторизованный пользователь**: свой профиль (`GET/PATCH /api/users/me`,
  `POST /api/users/me/password`), поиск пользователей, `GET /api/auth/me`.
- **Участник проекта** (`ProjectMember` с любой ролью): читать проект
  (`GET /api/projects/{project_id}`), список участников, задачи (список, чтение,
  создание, редактирование, удаление, перемещение), комментарии (чтение, создание,
  редактирование своего, удаление своего), статистику.
- **Только owner проекта** (`require_project_owner`): `PATCH/DELETE
  /api/projects/{project_id}`, приглашение участника (`POST .../members`), смена
  роли (`PATCH .../members/{user_id}`), удаление любого участника
  (`DELETE .../members/{user_id}`), а также удаление любого комментария в проекте.
- **Участник может выйти сам**: `DELETE .../members/{user_id}` где `user_id ==
  current_user.id` (если он не последний owner).
- **Профиль**: только владелец аккаунта может читать/менять свой профиль и пароль.
- **Комментарии**: редактирует только автор; удаляет автор или owner проекта.
- **Задачи**: любой участник проекта может создавать, редактировать, перемещать и
  удалять любые задачи; назначать исполнителем можно только участника проекта.
- Доступ к проекту/задаче/комментарию не-участником → `403` (если ресурс
  существует) или `404` (если ресурса нет). Проект проверяется первым: отсутствует
  → `404`, затем membership → `403`.

## 7. API-эндпоинты

Базовый префикс — `/api`. Роутеры подключаются в `app/main.py` так (менять это
нельзя):

| Роутер | Prefix | Итоговые пути |
|---|---|---|
| `auth.router` | `/api/auth` | `/register`, `/login`, `/me` |
| `users.router` | `/api/users` | `/me`, `/me/password`, `""` (поиск) |
| `projects.router` | `/api` | `/projects`, `/projects/{project_id}`, участники |
| `tasks.router` | `/api` | `/projects/{project_id}/tasks`, `/tasks/{task_id}`, `/tasks/{task_id}/move`, `/tasks/{task_id}/comments`, `/comments/{comment_id}` |
| `stats.router` | `/api` | `/projects/{project_id}/stats` |

Все защищённые эндпоинты требуют `Authorization: Bearer <token>`.

### 7.1 Health

`GET /api/health` → `200`

```json
{"status": "ok"}
```

### 7.2 Auth (`/api/auth`, T2)

#### POST `/api/auth/register`
Публичный. Тело `RegisterRequest`:

```json
{"email": "alice@example.com", "name": "Alice", "password": "password123"}
```

Ответ `201 TokenResponse`:

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIs...",
  "token_type": "bearer",
  "user": {
    "id": "0f2c...",
    "email": "alice@example.com",
    "name": "Alice",
    "avatar_url": null,
    "bio": null,
    "created_at": "2026-12-26T10:00:00Z"
  }
}
```

Ошибки: `409 {"detail":"Email already registered"}`; `422` — невалидные поля.

#### POST `/api/auth/login`
Публичный. Тело `LoginRequest`:

```json
{"email": "alice@example.com", "password": "password123"}
```

Ответ `200 TokenResponse` (как выше). Ошибки: `401 {"detail":"Invalid email or
password"}`; `422`.

#### GET `/api/auth/me`
Требует токен. Ответ `200 UserOut`:

```json
{
  "id": "0f2c...",
  "email": "alice@example.com",
  "name": "Alice",
  "avatar_url": null,
  "bio": null,
  "created_at": "2026-12-26T10:00:00Z"
}
```

Ошибки: `401`.

### 7.3 Users (`/api/users`, T2)

#### GET `/api/users/me`
Ответ `200 UserOut`. Ошибки: `401`.

#### PATCH `/api/users/me`
Частичное обновление своего профиля. Тело `UserUpdate` (любое подмножество):

```json
{"name": "Alice Cooper", "bio": "Product designer", "avatar_url": "https://example.com/a.png"}
```

Ответ `200 UserOut`. Ошибки: `401`; `409 {"detail":"Email already registered"}`
при смене email на занятый; `422`.

#### POST `/api/users/me/password`
Тело `PasswordChange`:

```json
{"current_password": "password123", "new_password": "newpassword456"}
```

Ответ `204` без тела. Ошибки: `400 {"detail":"Current password is incorrect"}`;
`401`; `422` (новый пароль < 8).

#### GET `/api/users?search=`
Поиск пользователей для приглашения. Query: `search` (опционально, строка;
поиск без учёта регистра по `name` и `email`, подстрока). Ответ `200
list[UserPublic]`, сортировка `name asc`, лимит 20. Ошибки: `401`.

### 7.4 Projects и участники (`/api`, T3)

Формат `ProjectOut`:

```json
{
  "id": "p-uuid",
  "name": "Website Redesign",
  "description": "Новый сайт",
  "color": "#6366f1",
  "owner_id": "u-uuid",
  "created_at": "2026-12-26T10:00:00Z",
  "updated_at": "2026-12-26T10:00:00Z",
  "role": "owner",
  "members_count": 3,
  "tasks_count": 12
}
```

`role` — роль текущего пользователя в проекте (`owner`/`member`),
`members_count` — число записей `project_members`, `tasks_count` — число задач
проекта. `ProjectDetail` = `ProjectOut` + `"members": ProjectMemberOut[]`.

`ProjectMemberOut`:

```json
{
  "user": {"id": "u-uuid", "email": "bob@example.com", "name": "Bob", "avatar_url": null},
  "role": "member",
  "joined_at": "2026-12-26T10:05:00Z"
}
```

#### GET `/api/projects`
Ответ `200 list[ProjectOut]` — только проекты, где текущий пользователь участник;
сортировка `updated_at desc`. Ошибки: `401`.

#### POST `/api/projects`
Тело `ProjectCreate`:

```json
{"name": "Website Redesign", "description": "Новый сайт", "color": "#6366f1"}
```

Ответ `201 ProjectDetail`; создатель становится `owner` и участником
(`role=owner`), `members_count=1`, `tasks_count=0`. Ошибки: `401`; `422`.

#### GET `/api/projects/{project_id}`
Ответ `200 ProjectDetail`. Ошибки: `401`; `404 Project not found`; `403 Not a
project member`.

#### PATCH `/api/projects/{project_id}`
Только owner. Тело `ProjectUpdate` (любые поля):

```json
{"name": "Website v2", "description": null, "color": "#8b5cf6"}
```

Ответ `200 ProjectDetail`. Ошибки: `401`; `403`; `404`; `422`.

#### DELETE `/api/projects/{project_id}`
Только owner. Ответ `204`. Каскадно удаляет участников, задачи и комментарии.
Ошибки: `401`; `403`; `404`.

#### GET `/api/projects/{project_id}/members`
Доступно участнику. Ответ `200 list[ProjectMemberOut]`, сортировка `joined_at
asc`. Ошибки: `401`; `403`; `404`.

#### POST `/api/projects/{project_id}/members`
Только owner. Тело `MemberInvite`:

```json
{"email": "bob@example.com", "role": "member"}
```

Находит существующего пользователя по email (без учёта регистра). Ответ `201
ProjectMemberOut` с `role=member`. Ошибки: `401`; `403`; `404 {"detail":"User not
found"}`; `409 {"detail":"User is already a member"}`; `422`.

#### PATCH `/api/projects/{project_id}/members/{user_id}`
Только owner. `user_id` — UUID пользователя. Тело `MemberUpdate`:

```json
{"role": "owner"}
```

Ответ `200 ProjectMemberOut`. Ошибки: `401`; `403`; `404 {"detail":"Member not
found"}`; `400 {"detail":"Project must have at least one owner"}` при понижении
единственного owner; `422`.

#### DELETE `/api/projects/{project_id}/members/{user_id}`
Owner может удалить любого участника; любой участник может удалить сам себя (выйти).
Нельзя удалить последнего owner → `400 {"detail":"Project must have at least one
owner"}`. Ответ `204`. Ошибки: `401`; `403`; `404 Member not found`; `400`.

### 7.5 Tasks и комментарии (`/api`, T4)

Формат `TaskOut`:

```json
{
  "id": "t-uuid",
  "project_id": "p-uuid",
  "title": "Сверстать главную",
  "description": "Адаптивная вёрстка",
  "status": "todo",
  "priority": "high",
  "assignee_id": "u-uuid",
  "assignee": {"id": "u-uuid", "email": "bob@example.com", "name": "Bob", "avatar_url": null},
  "due_date": "2027-01-05T12:00:00Z",
  "position": 0,
  "created_by_id": "u-uuid",
  "created_at": "2026-12-26T10:10:00Z",
  "updated_at": "2026-12-26T10:10:00Z",
  "comments_count": 2
}
```

#### GET `/api/projects/{project_id}/tasks`
Доступно участнику. Query-параметры (все опциональны, комбинируются через AND):

| Параметр | Тип | Поведение |
|---|---|---|
| `search` | string | Подстрока без учёта регистра в `title` или `description` |
| `status` | `todo` \| `in_progress` \| `done` | Точное совпадение |
| `priority` | `low` \| `medium` \| `high` \| `urgent` | Точное совпадение |
| `assignee_id` | UUID | Точное совпадение поля `assignee_id` |
| `overdue` | bool | Только при `overdue=true`: `due_date < now` и `status != done`; `false`/отсутствие — без фильтра |

Невалидный статус/приоритет/UUID → `422`. Ответ `200 list[TaskOut]`.

**Сортировка**: по колонкам статусов `todo` → `in_progress` → `done`, внутри
колонки `position asc`, затем `created_at asc`, затем `id asc`. Фронтенд
группирует список по `status`, сохраняя порядок элементов.

Ошибки: `401`; `403`; `404 Project not found`.

#### POST `/api/projects/{project_id}/tasks`
Доступно участнику. Тело `TaskCreate`:

```json
{
  "title": "Сверстать главную",
  "description": "Адаптивная вёрстка",
  "status": "todo",
  "priority": "high",
  "assignee_id": "u-uuid",
  "due_date": "2027-01-05T12:00:00Z"
}
```

Ответ `201 TaskOut`: `created_by_id = current_user.id`, `comments_count = 0`,
`position = max(position в колонке (project_id, status)) + 1` (или `0`, если
колонка пуста). Если `assignee_id` задан, пользователь обязан быть участником
проекта, иначе `400 {"detail":"Assignee must be a project member"}`. Ошибки:
`401`; `403`; `404`; `400`; `422`.

#### GET `/api/tasks/{task_id}`
Доступно участнику проекта задачи. Ответ `200 TaskOut`. Ошибки: `401`; `404
{"detail":"Task not found"}`; `403 Not a project member`.

#### PATCH `/api/tasks/{task_id}`
Доступно участнику. Тело `TaskUpdate` (любое подмножество полей; `null` очищает
`description`, `assignee_id`, `due_date`). Ответ `200 TaskOut`.

Поведение `position`/`status`:
- `status` не меняется и `position` не передан — порядок не меняется;
- `status` меняется без `position` — задача добавляется в конец новой колонки,
  позиции исходной и целевой колонок нормализуются в `0..n-1`;
- передан `position` (и/или `status`) — выполняется та же логика, что в
  `POST /api/tasks/{task_id}/move`.

`assignee_id` (если не `null`) должен быть участником проекта → иначе `400`.
Ошибки: `401`; `403`; `404 Task not found`; `400`; `422`.

#### DELETE `/api/tasks/{task_id}`
Доступно участнику. Ответ `204`; комментарии удаляются каскадно. Ошибки: `401`;
`403`; `404`.

#### POST `/api/tasks/{task_id}/move`
Доступно участнику. Тело `TaskMove`:

```json
{"status": "in_progress", "position": 1}
```

Ответ `200 TaskOut`. Алгоритм:
1. Убрать задачу из исходной колонки (если колонка та же — из списка колонки).
2. Целевая колонка — все остальные задачи проекта с `status = body.status`,
   упорядоченные по `position asc, created_at asc`.
3. `position` зажимается в `[0, len(целевой колонки)]`; задача вставляется в
   список по этому индексу.
4. Позиции исходной (если другая) и целевой колонок перенумеровываются `0..n-1`.
5. `updated_at` обновляется. Возвращается `TaskOut` с новыми `status`/`position`.

Ошибки: `401`; `403`; `404 Task not found`; `422` (`position < 0`, невалидный
`status`).

#### GET `/api/tasks/{task_id}/comments`
Доступно участнику. Ответ `200 list[CommentOut]`, сортировка `created_at asc, id
asc`. Ошибки: `401`; `403`; `404 Task not found`.

#### POST `/api/tasks/{task_id}/comments`
Доступно участнику. Тело `CommentCreate`:

```json
{"body": "Нужно добавить мобильное меню"}
```

Ответ `201 CommentOut` с `author = current_user`. Ошибки: `401`; `403`; `404`;
`422`.

Формат `CommentOut`:

```json
{
  "id": "c-uuid",
  "task_id": "t-uuid",
  "author_id": "u-uuid",
  "author": {"id": "u-uuid", "email": "alice@example.com", "name": "Alice", "avatar_url": null},
  "body": "Нужно добавить мобильное меню",
  "created_at": "2026-12-26T11:00:00Z",
  "updated_at": "2026-12-26T11:00:00Z"
}
```

#### PATCH `/api/comments/{comment_id}`
Только автор комментария. Тело `CommentCreate` (новый текст):

```json
{"body": "Обновлённый комментарий"}
```

Ответ `200 CommentOut`. Ошибки: `401`; `403 {"detail":"Only comment author can
edit this comment"}`; `404 Comment not found`; `422`.

#### DELETE `/api/comments/{comment_id}`
Автор комментария или owner проекта. Ответ `204`. Ошибки: `401`; `403 {"detail":
"Only comment author or project owner can delete this comment"}`; `404 Comment not
found`.

### 7.6 Статистика (`/api`, T5)

#### GET `/api/projects/{project_id}/stats`
Доступно участнику. Ответ `200 StatsOut`:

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
      "user": {"id": "u-uuid", "email": "bob@example.com", "name": "Bob", "avatar_url": null},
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

Правила расчёта (все данные — только задачи проекта, `now = UTC now`):
- `total_tasks` — общее число задач проекта.
- `by_status` всегда содержит ключи `todo`, `in_progress`, `done` (нули включены).
- `by_priority` всегда содержит ключи `low`, `medium`, `high`, `urgent` (нули
  включены).
- `overdue_count` — число задач с `due_date < now` и `status != done`.
- `completion_rate` — `round(done / total_tasks * 100, 1)`, при `total_tasks == 0`
  `0.0`; диапазон `0..100`.
- `unassigned_count` — число задач с `assignee_id is null`.
- `by_assignee` — по каждому пользователю, назначенному хотя бы на одну задачу
  проекта: `total`, `todo`, `in_progress`, `done`, `overdue` (в рамках его задач);
  сортировка `total desc`, затем `user.name asc`.
- `due_soon_count` — число задач с `status != done`, `due_date is not null` и
  `now <= due_date <= now + 7 дней`.

Ошибки: `401`; `403`; `404 Project not found`.

## 8. Frontend-контракт

### Маршруты (`src/App.tsx`)

| Путь | Компонент | Доступ |
|---|---|---|
| `/login` | `LoginPage` | публичный |
| `/register` | `RegisterPage` | публичный |
| `/` | `ProjectsPage` | защищённый (`Layout`) |
| `/projects/:projectId` | `BoardPage` | защищённый (`Layout`) |
| `/projects/:projectId/stats` | `StatsPage` | защищённый (`Layout`) |
| `/profile` | `ProfilePage` | защищённый (`Layout`) |
| `*` | `NotFoundPage` | публичный |

`ProtectedRoute` при `loading` показывает `Spinner`; без токена/пользователя
редиректит на `/login` (`replace`, `state.from = путь`). `App.tsx` менять не нужно:
feature-задачи заменяют содержимое своих файлов страниц.

### Контексты и клиент API

- **ThemeContext**: `theme: "light" | "dark" | "system"`, `resolvedTheme`,
  `setTheme`, `toggleTheme`; localStorage ключ `taskflow-theme`; применяет
  `data-theme="light|dark"` на `document.documentElement`; слушает
  `prefers-color-scheme` для `system`.
- **AuthContext**: localStorage ключ токена `taskflow_token`; состояние `token`,
  `user`, `loading`; `login(email, password)` → `POST /api/auth/login`; `register(name,
  email, password)` → `POST /api/auth/register`; `logout()`; `refreshUser()` →
  `GET /api/users/me` (при `401` очищает токен); `updateUser(user)` — обновляет
  пользователя в состоянии (после `PATCH /api/users/me`).
- **api/client.ts**: `api<T>(path, options)` — fetch-wrapper с базой
  `VITE_API_URL || "/api"`, добавляет `Authorization: Bearer` из localStorage
  (если не передан `token: null`), сериализует JSON, обрабатывает `204` и ошибки.
  `ApiError` содержит `status`, `detail`, `body`, `message`. Экспортируются
  `api`, `ApiError`, `TOKEN_KEY`, хелперы `get/post/patch/put/del` и `http`.
- **types.ts**: `User`, `Project`, `ProjectDetail`, `ProjectMember`, `Task`,
  `Comment`, `TaskStatus`, `TaskPriority`, `ProjectRole`, `Stats`,
  `AssigneeStats`, `AuthResponse`, `TaskFilters` и payload-типы.

### Дизайн-система

`src/styles/index.css` — CSS-переменные для светлой темы (`:root`) и тёмной
(`[data-theme="dark"]` + fallback `prefers-color-scheme`), системный шрифт /
Inter, indigo/violet акцент. Классы: `.btn` + `.btn-primary/.btn-secondary/
.btn-ghost/.btn-danger`, `.input/.textarea/.select/.field/.label`, `.card`,
`.badge` + `.priority-*`/`.status-*`, `.avatar`, `.modal-*`, `.sidebar`, утилиты
`.stack/.row/.row-between/.grow/.muted/.sr-only`. Tailwind не используется.
Страницы могут добавлять собственные CSS-файлы.

### Переиспользуемые компоненты

`Layout` (адаптивный сайдбар/мобильная навигация, Outlet, тема, выход),
`ProtectedRoute`, `Button` (`variant`, `size`, `loading`, `icon`), `Modal`
(`open`, `onClose`, `title`, `footer`, `size`), `Avatar` (`name`, `src`, `size`),
`Spinner`, `EmptyState`, `PriorityBadge`, `StatusBadge`, `NotFoundPage`.
Все компоненты экспортируют props-типы.

### Тесты frontend

`src/test/setup.ts` подключает `@testing-library/jest-dom/vitest` и очищает DOM,
localStorage и стабы после каждого теста. `renderWithProviders(ui, { route, user,
token, mockFetch })` оборачивает в `MemoryRouter + ThemeProvider + AuthProvider`;
при наличии `token` кладёт его в localStorage, при `token + user` без `mockFetch`
мокает `GET /api/users/me`. Базовые проверки — `src/test/app.test.tsx`.

## 9. Запуск и проверка

```bash
# backend (Python 3.12+)
cd taskflow/backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest
alembic upgrade head

# frontend (Node 18+)
cd taskflow/frontend
npm install
npm run build
npm run test:run
npm run dev   # http://localhost:5173, proxy /api -> http://localhost:8000
```

## 10. Карта будущих файлов (чтобы задачи не конфликтовали)

T1 (эта задача) создаёт только каркас и заглушки. Feature-задачи заменяют
указанные файлы, не меняя контракт без согласования:

| Задача | Владелец файлов |
|---|---|
| T2 — backend auth/users | `app/api/auth.py`, `app/api/users.py`; новые `tests/test_auth.py`, `tests/test_users.py` |
| T3 — backend projects/members | `app/api/projects.py`; `tests/test_projects.py` |
| T4 — backend tasks/comments | `app/api/tasks.py` (все маршруты `/projects/{project_id}/tasks`, `/tasks/...`, `/comments/...`); `tests/test_tasks.py`, `tests/test_comments.py` |
| T5 — backend stats | `app/api/stats.py`; `tests/test_stats.py` |
| T6 — frontend auth/profile | `src/pages/LoginPage.tsx`, `RegisterPage.tsx`, `ProfilePage.tsx` (+ при необходимости `src/pages/auth.css`); тесты страниц |
| T7 — frontend projects | `src/pages/ProjectsPage.tsx`; новые компоненты проектов/участников в `src/components/`; тесты |
| T8 — frontend board/tasks/comments | `src/pages/BoardPage.tsx`; компоненты доски/карточек/модалок/комментариев в `src/components/`; тесты |
| T9 — frontend stats | `src/pages/StatsPage.tsx`; компоненты графиков (`recharts`) в `src/components/`; тесты |
| T10/T11 — интеграция, UX и тесты | новые тесты/компоненты без перезаписи чужих файлов; правки `Layout`/`styles` только по своей задаче |
| T12 — Docker и README | `taskflow/README.md`, `taskflow/docker-compose.yml`, Dockerfile'ы, `.dockerignore` (T1 их не создаёт) |
| T13 — документация API | `taskflow/docs/API.md` (дополняет, не заменяет `ARCHITECTURE.md`) |

Правила для feature-задач: не менять `app/main.py` (префиксы уже зафиксированы),
`app/models/*`, `app/schemas/*`, `app/core/*`, `conftest.py` без необходимости;
новые общие поля/эндпоинты сначала фиксировать в этом документе. `shop/`, `tests/`
и корневой `README.md` к TaskFlow не относятся и не изменяются.
