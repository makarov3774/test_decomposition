# TaskFlow

**TaskFlow** — веб-приложение для управления задачами небольшой команды
(Trello-подобное): канбан-доска с drag & drop, проекты и участники, задачи со
сроками и приоритетами, комментарии, поиск, фильтры и статистика.

Проект состоит из backend на **FastAPI** (REST API, JWT-аутентификация,
PostgreSQL) и frontend на **React + TypeScript + Vite**. Всё окружение
поднимается одной командой через **Docker Compose**.

## Содержание

- [Что это](#что-это)
- [Возможности](#возможности)
- [Стек](#стек)
- [Структура репозитория](#структура-репозитория)
- [Быстрый старт (Docker Compose)](#быстрый-старт-docker-compose)
- [Демо-данные](#демо-данные)
- [Переменные окружения](#переменные-окружения)
- [Локальная разработка без Docker](#локальная-разработка-без-docker)
- [Миграции базы данных](#миграции-базы-данных)
- [Тесты и сборка](#тесты-и-сборка)
- [Архитектура кратко](#архитектура-кратко)
- [Решение проблем](#решение-проблем)
- [Документация API](#документация-api)

## Что это

TaskFlow помогает команде вести проекты и задачи на канбан-доске:

- регистрация и вход по email/паролю, редактирование профиля и смена пароля;
- проекты с ролями `owner` / `member`, приглашение участников по email;
- три колонки доски: `todo`, `in_progress`, `done`, перемещение карточек
  мышью/с клавиатуры (drag & drop) с сохранением порядка;
- задачи с названием, описанием, исполнителем, приоритетом
  (`low` / `medium` / `high` / `urgent`), сроком и комментариями;
- поиск по названию/описанию, фильтры по статусу, приоритету, исполнителю и
  просроченным задачам;
- статистика проекта (распределение по статусам/приоритетам, просрочки,
  процент выполнения, нагрузка по исполнителям);
- светлая/тёмная/системная тема и адаптивная вёрстка (включая мобильную
  навигацию и горизонтальную прокрутку доски).

## Возможности

| Область | Что реализовано |
|---|---|
| Аутентификация | Регистрация (`POST /api/auth/register`), вход (`POST /api/auth/login`), JWT Bearer-токен (HS256, срок жизни по умолчанию 7 дней), пароли хранятся как bcrypt-хеши |
| Профиль | Просмотр и редактирование имени, email, био, аватара; смена пароля с проверкой текущего |
| Проекты | Создание, просмотр, редактирование и удаление проектов; цвет проекта; счётчики участников и задач |
| Участники | Список участников, приглашение существующего пользователя по email, смена роли (`owner` / `member`), удаление участника и выход из проекта; защита от удаления последнего owner |
| Канбан-доска | Колонки `todo` / `in_progress` / `done`, drag & drop карточек (`@dnd-kit`), оптимистичное обновление и синхронизация позиций через `POST /api/tasks/{task_id}/move` |
| Задачи | Создание, чтение, частичное редактирование, удаление; название, описание, статус, приоритет, исполнитель, срок, позиция; назначение только участников проекта |
| Комментарии | Лента комментариев к задаче, создание, редактирование автором, удаление автором или owner проекта |
| Поиск и фильтры | Поиск по названию/описанию, фильтры по статусу, приоритету, исполнителю, просрочке (`overdue=true`) |
| Статистика | Всего задач, по статусам и приоритетам, просрочено, срок ≤ 7 дней, без исполнителя, процент выполнения, разбивка по исполнителям |
| UI/UX | Светлая/тёмная/системная тема (`localStorage`), адаптивный сайдбар, модальные окна, состояния загрузки/ошибок/пустых списков |
| Тесты | Backend: pytest (56 тестов); frontend: vitest + Testing Library (57 тестов) |

## Стек

**Backend**

- Python 3.12+ (в Docker — `python:3.12-slim`)
- FastAPI, Uvicorn
- SQLAlchemy 2.x (sync), Alembic
- Pydantic v2 + pydantic-settings, email-validator
- PostgreSQL 16 (в Docker — `postgres:16-alpine`), драйвер `psycopg` 3
- PyJWT (HS256), bcrypt
- pytest, pytest-cov, httpx/TestClient

**Frontend**

- React 18.3 + TypeScript 5.6
- Vite 6
- React Router 6
- `@dnd-kit` (drag & drop), Recharts (графики статистики), `lucide-react` (иконки)
- Vitest + Testing Library + jsdom
- nginx 1.27 (раздача production-сборки и прокси `/api/` в Docker)

**Инфраструктура**

- Docker Compose: `db` (PostgreSQL), `backend` (FastAPI), `frontend` (nginx)
- `Makefile` с командами-обёртками

## Структура репозитория

```text
taskflow/
├── docker-compose.yml          # db + backend + frontend
├── .env.example                # пример переменных окружения Compose
├── Makefile                    # up/down/logs/test и др.
├── README.md                   # этот файл
├── docs/
│   ├── ARCHITECTURE.md         # архитектура и контракт (T1)
│   └── API.md                  # справочник REST API
├── backend/
│   ├── Dockerfile
│   ├── docker-entrypoint.sh    # ожидание БД, alembic upgrade, seed, uvicorn
│   ├── requirements.txt
│   ├── alembic.ini
│   ├── alembic/
│   │   ├── env.py
│   │   └── versions/0001_initial.py
│   ├── app/
│   │   ├── main.py             # create_app(), CORS, /api/health, роутеры
│   │   ├── core/               # config.py, database.py, security.py
│   │   ├── models/             # User, Project, ProjectMember, Task, Comment, enums
│   │   ├── schemas/            # Pydantic-схемы запросов/ответов
│   │   ├── services/           # auth_service.py, project_service.py
│   │   ├── api/                # deps.py, auth.py, users.py, projects.py, tasks.py, stats.py
│   │   └── seed.py             # демо-данные (идемпотентно)
│   └── tests/                  # pytest: auth, users, projects, tasks, comments, stats, seed, health
└── frontend/
    ├── Dockerfile              # node build + nginx
    ├── nginx.conf              # SPA fallback, прокси /api/ -> backend:8000
    ├── package.json
    ├── vite.config.ts          # dev-сервер :5173, proxy /api -> http://localhost:8000
    ├── .env.example            # VITE_API_URL=/api
    ├── index.html
    └── src/
        ├── main.tsx, App.tsx   # маршруты и провайдеры
        ├── api/client.ts       # fetch-обёртка, ApiError, Bearer-токен
        ├── context/            # AuthContext, ThemeContext
        ├── components/         # Layout, KanbanColumn, TaskCard, TaskModal, FilterBar, MembersModal...
        ├── pages/              # Login, Register, Projects, Board, Stats, Profile, NotFound
        ├── styles/index.css    # дизайн-система и темы
        └── test/               # setup, utils, app.test.tsx
```

> Корневые `shop/`, `tests/` и корневой `README.md` относятся к другому
> учебному проекту (интернет-магазин) и к TaskFlow не относятся.

## Быстрый старт (Docker Compose)

Требуется установленный Docker с плагином Docker Compose v2.

### Запуск одной командой

```bash
cd taskflow
docker compose up --build
```

Эквивалентная команда из корня репозитория (Compose сам разрешает
относительные build-контексты и `.env` относительно каталога
`taskflow/docker-compose.yml`):

```bash
docker compose -f taskflow/docker-compose.yml up --build
```

При первом запуске собираются образы backend и frontend, поднимается
PostgreSQL, backend ждёт готовности БД, применяет миграции Alembic, при
`SEED_DEMO_DATA=true` загружает демо-данные и стартует Uvicorn. Frontend
начинает обслуживаться только после успешного health-check backend.

### Адреса после запуска

| Сервис | URL |
|---|---|
| Приложение (UI) | <http://localhost:3000> |
| Swagger UI (интерактивная документация API) | <http://localhost:8000/docs> |
| OpenAPI-схема | <http://localhost:8000/openapi.json> |
| ReDoc | <http://localhost:8000/redoc> |
| Health-check API | <http://localhost:8000/api/health> |
| PostgreSQL (проброшен на хост) | `localhost:5432` |

Frontend в Docker раздаётся nginx: SPA-маршруты отдают `index.html`, а запросы
`/api/*` проксируются на `http://backend:8000`, поэтому браузер обращается к
API по тому же origin `http://localhost:3000`.

### Остановка

```bash
# Остановить контейнеры, сохранить данные БД в volume postgres_data
docker compose down

# Остановить и удалить volume с данными PostgreSQL (полный сброс)
docker compose down -v

# Логи всех сервисов
docker compose logs -f

# Логи только backend
docker compose logs -f backend
```

### Makefile

Из каталога `taskflow/` доступны цели:

| Команда | Действие |
|---|---|
| `make up` | `docker compose up --build` |
| `make down` | `docker compose down` |
| `make logs` | `docker compose logs -f` |
| `make build` | `docker compose build` |
| `make backend-test` | `cd backend && python -m pytest` |
| `make frontend-test` | `cd frontend && npm run test -- --run && npm run build` |
| `make test` | backend- и frontend-тесты |

## Демо-данные

При старте backend с `SEED_DEMO_DATA=true` (значение по умолчанию) скрипт
`python -m app.seed` создаёт демо-окружение. Загрузка **идемпотентна**:
повторный запуск не создаёт дублей (пользователи ищутся по email, проекты — по
названию, задачи — по заголовку, комментарии — по тексту).

### Демо-аккаунты

Пароль у всех аккаунтов: `password123`.

| Email | Имя | Роль в проектах |
|---|---|---|
| `alice@example.com` | Алиса Иванова | `owner` в обоих проектах |
| `bob@example.com` | Боб Петров | `member` в обоих проектах |
| `carol@example.com` | Каролина Сидорова | `member` в «Разработка TaskFlow» |

### Демо-проекты

| Проект | Участники | Задач | Описание |
|---|---|---|---|
| «Разработка TaskFlow» | alice (owner), bob, carol | 12 | Задачи по backend/frontend с разными статусами, приоритетами, сроками и комментариями, включая просроченные |
| «Маркетинг и запуск» | alice (owner), bob | 5 | Контент, соцсети, рассылки; есть задачи в `todo`, `in_progress`, `done` |

Всего сид создаёт 3 пользователя, 2 проекта, 5 членств, 17 задач и 20
комментариев. Даты сроков задаются относительно текущего времени, поэтому
часть задач выглядит просроченной или с близким дедлайном.

### Перезапустить seed

```bash
# В запущенном Docker-окружении (из каталога taskflow)
docker compose exec backend python -m app.seed

# Локально без Docker (из каталога taskflow/backend с настроенным DATABASE_URL)
python -m app.seed
```

### Отключить или сбросить демо-данные

- Отключить загрузку при старте: задать `SEED_DEMO_DATA=false` в
  `taskflow/.env` (или переменной окружения перед `docker compose up`) и
  пересоздать контейнер backend:
  `docker compose up --build --force-recreate` (при работающих контейнерах
  достаточно `docker compose up -d --force-recreate backend`).
- Полностью удалить все данные (включая демо) и начать с чистой БД:
  `docker compose down -v` и снова `docker compose up --build`.

## Переменные окружения

Файл `taskflow/.env.example` содержит все переменные Docker Compose. Все они
необязательны: без `.env` Compose использует значения по умолчанию.

### Создание `.env`

```bash
cd taskflow
cp .env.example .env
# при необходимости отредактируйте .env (секрет, порты и т.д.)
```

Файл `.env` добавлен в `.gitignore` и не должен попадать в репозиторий.

### Переменные Docker Compose (`taskflow/.env`)

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `POSTGRES_USER` | `taskflow` | Пользователь PostgreSQL в контейнере `db` и в `DATABASE_URL` backend |
| `POSTGRES_PASSWORD` | `taskflow` | Пароль PostgreSQL (смените в production) |
| `POSTGRES_DB` | `taskflow` | Имя базы данных |
| `POSTGRES_PORT` | `5432` | Порт PostgreSQL на хосте (`5432:5432`) |
| `SECRET_KEY` | `change-me-in-production-use-a-long-random-secret` | Секрет подписи JWT (HS256); смена инвалидирует старые токены |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `10080` | Время жизни access-токена в минутах (7 дней) |
| `SEED_DEMO_DATA` | `true` | Загружать демо-данные при старте backend (`true/1/yes/on` — да, иное — нет) |
| `CORS_ORIGINS` | `http://localhost:3000,http://localhost:5173` | Разрешённые origin через запятую |
| `FRONTEND_PORT` | `3000` | Порт nginx-фронтенда на хосте (`3000:80`) |
| `BACKEND_PORT` | `8000` | Порт backend на хосте (`8000:8000`) |

Внутри Compose backend получает `DATABASE_URL`, собранный из
`POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` и адреса `db:5432`.

### Дополнительные настройки backend (локальный запуск)

`app/core/config.py` (`Settings(BaseSettings)`) читает переменные окружения и
файл `.env` в текущем каталоге:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://taskflow:taskflow@localhost:5432/taskflow` | SQLAlchemy URL; поддерживается PostgreSQL и SQLite |
| `SECRET_KEY` | dev-значение | Секрет JWT |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `10080` | Срок жизни токена |
| `CORS_ORIGINS` | `http://localhost:3000,http://localhost:5173` | CORS origin через запятую |
| `PROJECT_NAME` | `TaskFlow` | Заголовок приложения/OpenAPI |

### Настройки frontend

`frontend/.env.example`:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `VITE_API_URL` | `/api` | Базовый URL API для fetch-клиента. Читается Vite на этапе сборки/запуска dev-сервера. В Docker и при dev-прокси достаточно `/api` |

## Локальная разработка без Docker

Требования: Python 3.12+ (проверено на 3.14), Node.js 20+ и npm. Для варианта
с PostgreSQL нужен запущенный PostgreSQL (можно поднять только БД:
`cd taskflow && docker compose up -d db`).

### Backend

```bash
cd taskflow/backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Выберите базу данных:

**Вариант 1 — PostgreSQL (как в production).** Поднимите PostgreSQL и укажите
URL подключения (через переменную окружения или файл `taskflow/backend/.env`):

```bash
export DATABASE_URL="postgresql+psycopg://taskflow:taskflow@localhost:5432/taskflow"
```

**Вариант 2 — SQLite для быстрого старта (проверено).** PostgreSQL не нужен,
файл БД создаётся рядом с backend:

```bash
export DATABASE_URL="sqlite:///./taskflow.db"
```

> SQLite подходит только для локальной разработки и тестов. Путь в
> `sqlite:///./taskflow.db` относительный — относительно каталога, из которого
> запускается команда (то есть `taskflow/backend`).

Примените миграции и (опционально) демо-данные, затем запустите сервер:

```bash
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --port 8000
```

Backend будет доступен на <http://localhost:8000>, Swagger UI —
<http://localhost:8000/docs>, health-check —
<http://localhost:8000/api/health>.

> Можно также создать `taskflow/backend/.env` с нужными переменными — Settings
> подхватит его автоматически. Файл `.env` игнорируется git.

### Frontend

```bash
cd taskflow/frontend
npm install        # или npm ci (есть package-lock.json)
npm run dev
```

Dev-сервер Vite запустится на <http://localhost:5173>. В `vite.config.ts`
настроен прокси: запросы `/api/*` уходят на `http://localhost:8000`, поэтому
backend должен быть запущен на порту 8000. Дополнительный `.env` обычно не
нужен (`VITE_API_URL` по умолчанию `/api`); при необходимости скопируйте
`frontend/.env.example` в `frontend/.env`.

Полезные команды frontend:

```bash
npm run dev        # dev-сервер на :5173
npm run build      # проверка типов (tsc --noEmit) + production-сборка в dist/
npm run preview    # предпросмотр собранного dist/
npm run test       # vitest в watch-режиме
npm run test -- --run   # однократный прогон тестов
npm run test:run   # то же самое (алиас)
npm run coverage   # покрытие тестами
```

## Миграции базы данных

Alembic берёт URL БД из `get_settings().DATABASE_URL` (переменная окружения
`DATABASE_URL` или `.env`), а не из `sqlalchemy.url` в `alembic.ini`. Все
команды выполняются из каталога `taskflow/backend` с активированным
виртуальным окружением (или через `docker compose exec backend ...` в
Docker-окружении).

```bash
cd taskflow/backend

# Применить все миграции до последней
alembic upgrade head

# Текущая ревизия
alembic current

# История ревизий
alembic history

# Создать новую миграцию по изменениям моделей (БД должна быть на head)
alembic revision --autogenerate -m "add task labels"

# Откатить последнюю миграцию
alembic downgrade -1

# Откатить все миграции (до base)
alembic downgrade base
```

- Начальная ревизия — `alembic/versions/0001_initial.py` (`revision =
  "0001_initial"`): создаёт таблицы `users`, `projects`, `project_members`,
  `tasks`, `comments`, индекс `ix_users_email` и CHECK-ограничения enum-полей.
- Поддерживается `downgrade base`; для SQLite включён `render_as_batch`.
- После изменения моделей проверьте сгенерированную миграцию вручную и
  закоммитьте её вместе с кодом.
- В Docker миграции автоматически выполняются в `docker-entrypoint.sh`
  (`alembic upgrade head`) до запуска seed и Uvicorn. Ручной запуск:
  `docker compose exec backend alembic upgrade head`.

## Тесты и сборка

### Backend

```bash
cd taskflow/backend
python -m pytest
```

- Тесты используют SQLite в памяти (`sqlite:///:memory:`) с подменой
  `get_db` и `StaticPool`, поэтому PostgreSQL и запущенный сервер не нужны.
- Покрытие (56 тестов, все проходят):
  - `tests/test_health.py` — `/api/health`, доступность `/openapi.json`;
  - `tests/test_auth.py` — регистрация, нормализация email, дубликаты, валидация,
    логин, `/api/auth/me`, отсутствие/невалидность токена;
  - `tests/test_users.py` — профиль `GET/PATCH /api/users/me`, смена email и
    пароля, поиск пользователей;
  - `tests/test_projects.py` — CRUD проектов, права доступа, каскадное удаление,
    приглашение, роли, защита последнего owner, выход из проекта;
  - `tests/test_tasks.py` — создание задач и позиции в колонках, назначение
    исполнителя, доступы, сортировка, фильтры (`search/status/priority/
    assignee_id/overdue`), частичный `PATCH` и `null`, перемещение `move`,
    каскадное удаление комментариев;
  - `tests/test_comments.py` — создание/список/сортировка, права на удаление и
    редактирование, валидация;
  - `tests/test_stats.py` — пустой проект, расчёт всех метрик, права доступа;
  - `tests/test_seed.py` — состав демо-данных, пароли, позиции задач,
    комментарии, идемпотентность.
- Покрытие кода:

```bash
python -m pytest --cov=app --cov-report=term-missing
```

### Frontend

```bash
cd taskflow/frontend
npm run test -- --run     # vitest, однократный прогон (7 файлов, 57 тестов)
npm run build             # tsc --noEmit && vite build
```

- Тесты (vitest + Testing Library + jsdom):
  - `src/test/app.test.tsx` — базовые маршруты/заглушки;
  - `src/pages/__tests__/auth.test.tsx` — страницы входа и регистрации;
  - `src/pages/__tests__/profile.test.tsx` — профиль и смена пароля;
  - `src/pages/__tests__/projects.test.tsx` — список/создание/редактирование
    проектов и участники;
  - `src/pages/__tests__/board.test.tsx` — доска, фильтры, перемещение задач;
  - `src/pages/__tests__/taskModal.test.tsx` — модальное окно задачи и
    валидация;
  - `src/pages/__tests__/stats.test.tsx` — страница статистики.
- `npm run build` проверяет типы TypeScript и собирает production-бандл в
  `dist/`.

### Все проверки одной командой

```bash
cd taskflow
make test
# backend: python -m pytest
# frontend: npm run test -- --run && npm run build
```

## Архитектура кратко

```text
┌──────────────┐   HTTP :3000 (Docker) / :5173 (Vite dev)
│   Браузер    │──────────────────────────────────────────────┐
└──────────────┘                                              │
                                                              ▼
                                              ┌────────────────────────────┐
                                              │ Frontend: React + TS + Vite│
                                              │ nginx (Docker) / Vite proxy│
                                              └──────────────┬─────────────┘
                                                             │ /api/* (JSON, Bearer JWT)
                                                             ▼
                                              ┌────────────────────────────┐
                                              │ Backend: FastAPI + Uvicorn │
                                              │ app/api → app/services →   │
                                              │ app/models (SQLAlchemy)    │
                                              └──────────────┬─────────────┘
                                                             │ SQL (psycopg)
                                                             ▼
                                              ┌────────────────────────────┐
                                              │ PostgreSQL 16 (volume)     │
                                              └────────────────────────────┘
```

### Backend

- **Слои**:
  - `app/api/` — FastAPI-роутеры (`auth`, `users`, `projects`, `tasks`, `stats`)
    и зависимости (`get_current_user`, `get_project_membership`,
    `require_project_owner` в `deps.py`);
  - `app/services/` — бизнес-логика аутентификации и проектов/участников;
  - `app/models/` — ORM-модели SQLAlchemy 2.0 и enum-ы;
  - `app/schemas/` — Pydantic-схемы запросов/ответов (JSON в `snake_case`);
  - `app/core/` — настройки (`config.py`), подключение к БД (`database.py`),
    bcrypt и JWT (`security.py`).
- **Модель данных** (подробно в `docs/ARCHITECTURE.md`):
  - `users`: id (UUID), email (уникальный), name, hashed_password, avatar_url,
    bio, created_at;
  - `projects`: id, name, description, color, owner_id → users, created_at,
    updated_at;
  - `project_members`: составной PK (project_id, user_id), role
    (`owner`/`member`), joined_at;
  - `tasks`: id, project_id, title, description, status
    (`todo`/`in_progress`/`done`), priority (`low`/`medium`/`high`/`urgent`),
    assignee_id, due_date, position, created_by_id, created_at, updated_at;
  - `comments`: id, task_id, author_id, body, created_at, updated_at.
  - Каскады: удаление проекта удаляет участников, задачи и комментарии;
    удаление задачи — её комментарии; удаление пользователя обнуляет
    `assignee_id`/`created_by_id` задач (SET NULL).
- **Аутентификация и авторизация**:
  - пароли — bcrypt; JWT — HS256, payload `sub` (id пользователя), `iat`,
    `exp`; передаётся в заголовке `Authorization: Bearer <token>`;
  - роли проекта: `owner` управляет проектом, участниками и может удалять
    любые комментарии; `member` работает с задачами и комментариями; автор
    может редактировать/удалять свои комментарии;
  - не-участник проекта получает `403` (если ресурс существует), отсутствующий
    ресурс — `404`.
- **Ошибки**: формат `{"detail": ...}`; коды `200/201/204`, `400`, `401`,
  `403`, `404`, `409`, `422` (полный разбор — в `docs/API.md`).

### Frontend

- `src/App.tsx` — маршруты: `/login`, `/register` (публичные), `/` (проекты),
  `/projects/:projectId` (доска), `/projects/:projectId/stats` (статистика),
  `/profile` (профиль) — защищены `ProtectedRoute`.
- `src/context/AuthContext.tsx` — хранение JWT в `localStorage` (ключ
  `taskflow_token`), login/register/logout/refreshUser.
- `src/context/ThemeContext.tsx` — темы `light`/`dark`/`system`, ключ
  `taskflow-theme`, атрибут `data-theme` на `<html>`.
- `src/api/client.ts` — `api<T>()`, `ApiError`, хелперы `get/post/patch/put/del`,
  базовый URL из `VITE_API_URL || "/api"`, автоматическая подстановка Bearer.
- `src/components/` — переиспользуемые компоненты (`Layout`, `KanbanColumn`,
  `TaskCard`, `TaskModal`, `FilterBar`, `CommentsSection`, `MembersModal`,
  `Modal`, `Button`, `Avatar`, бейджи, `Spinner`, `EmptyState`).
- `src/pages/` — страницы приложения; `src/styles/index.css` — дизайн-система
  на CSS-переменных без UI-фреймворков.

### Документация

- `docs/ARCHITECTURE.md` — архитектура, схема БД, контракт frontend/backend.
- `docs/API.md` — полный справочник REST API: эндпоинты, модели, права,
  ошибки, примеры `curl`.
- Swagger UI на запущенном backend: <http://localhost:8000/docs>,
  OpenAPI JSON: <http://localhost:8000/openapi.json>.

## Решение проблем

### Порты уже заняты

Ошибка вида `Bind for 0.0.0.0:3000 failed: port is already allocated` означает,
что порт занят. Варианты:

1. Изменить порты в `taskflow/.env`:
   ```env
   FRONTEND_PORT=3100
   BACKEND_PORT=8100
   POSTGRES_PORT=5433
   ```
   и перезапустить `docker compose up --build` (приложение будет на
   <http://localhost:3100>, API — на <http://localhost:8100>).
2. Найти и остановить процесс на порту: `ss -ltnp | grep :3000` (или
   `lsof -i :3000`).

### Нужно пересобрать/пересоздать контейнеры

```bash
cd taskflow
docker compose up --build --force-recreate
```

Полная пересборка без кэша:

```bash
docker compose build --no-cache
docker compose up
```

После изменения кода или Dockerfile достаточно `--build`; `--force-recreate`
гарантированно пересоздаст контейнеры с новыми настройками.

### Сбросить базу данных (volume)

```bash
cd taskflow
docker compose down -v   # удаляет volume postgres_data — все данные пропадут
docker compose up --build
```

При следующем старте миграции и демо-данные (если `SEED_DEMO_DATA=true`)
применятся заново.

### CORS

- По умолчанию backend разрешает origin `http://localhost:3000` и
  `http://localhost:5173`.
- Если frontend открывается с другого адреса/порта (например, после смены
  `FRONTEND_PORT` или при прямых запросах с http://localhost:4000), добавьте
  origin в `CORS_ORIGINS` в `.env` и пересоздайте backend:
  `CORS_ORIGINS=http://localhost:3000,http://localhost:5173,http://localhost:4000`.
- В штатном Docker-режиме запросы идут на тот же origin через nginx-прокси
  `/api/`, а в dev-режиме — через прокси Vite, поэтому CORS обычно не
  затрагивается.

### Seed не загрузился или данные не появились

1. Проверьте, что `SEED_DEMO_DATA` не отключён (`true` по умолчанию).
2. Посмотрите логи backend: `docker compose logs backend` — entrypoint печатает
   `Seeding demo data...` и сводку созданных сущностей (или `Skipping demo
   seed`).
3. Запустите seed вручную: `docker compose exec backend python -m app.seed`
   (команда идемпотентна).
4. Убедитесь, что миграции применены: `docker compose exec backend alembic
   current` (должна быть `0001_initial`).

### Backend долго стартует / не подключается к БД

Backend ждёт доступности PostgreSQL (до 60 попыток с интервалом 2 секунды) и
зависит от healthcheck сервиса `db`. Проверьте:

```bash
docker compose ps
docker compose logs db
docker compose logs backend
```

Также убедитесь, что порт `POSTGRES_PORT` на хосте не занят другим PostgreSQL
(или смените его в `.env`).

### Ошибки 401 после перезапуска/смены настроек

- Токен живёт `ACCESS_TOKEN_EXPIRE_MINUTES` минут (по умолчанию 7 дней).
- Смена `SECRET_KEY` инвалидирует все выданные ранее токены — войдите заново.
- В браузере токен хранится в `localStorage` под ключом `taskflow_token`;
  очистка localStorage или выход из аккаунта сбрасывают сессию.

### Frontend не видит API

- Проверьте backend напрямую: `curl http://localhost:8000/api/health` должен
  вернуть `{"status":"ok"}`.
- В dev-режиме backend должен слушать порт 8000 (прокси Vite настроен на
  `http://localhost:8000`).
- `VITE_API_URL` подставляется при сборке/старте Vite: после его изменения
  перезапустите `npm run dev` или пересоберите образ frontend.

### Локальный запуск с SQLite

- Убедитесь, что `DATABASE_URL` начинается с `sqlite:///` и задан до запуска
  Alembic/Uvicorn.
- Сбросить локальную БД: удалить файл `taskflow.db` и повторить
  `alembic upgrade head` и `python -m app.seed`.
- Для production и Docker используйте PostgreSQL.

### Ошибки валидации 422

FastAPI возвращает `422` с массивом деталей в `detail` (например, слишком
короткий пароль < 8 символов, невалидный email, неверный enum статуса).
Формат ответа и все ограничения полей описаны в `docs/API.md`.

## Документация API

- Полный справочник эндпоинтов с примерами запросов/ответов, правами и
  ошибками: [`docs/API.md`](docs/API.md).
- Архитектура и контракт: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
- Интерактивная документация запущенного backend: <http://localhost:8000/docs>
  (Swagger UI), <http://localhost:8000/openapi.json> (OpenAPI-схема),
  <http://localhost:8000/redoc> (ReDoc).
