import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import {
  BoardPage,
  moveTaskOptimistically,
} from "../BoardPage";
import { renderWithProviders } from "../../test/utils";
import type { Comment, ProjectDetail, Task, User } from "../../types";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function noContent(): Response {
  return new Response(null, { status: 204 });
}

interface RecordedCall {
  path: string;
  method: string;
  body: unknown;
}

type Handler = (
  url: URL,
  method: string,
  body: unknown,
) => Response | Promise<Response> | undefined;

function createFetchMock(handler: Handler) {
  const calls: RecordedCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlString =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlString, "http://localhost");
    const method = (init?.method || "GET").toUpperCase();
    let body: unknown = null;
    if (typeof init?.body === "string" && init.body.length > 0) {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    calls.push({ path: url.pathname + url.search, method, body });
    const response = await handler(url, method, body);
    return response ?? jsonResponse({ detail: "Not found" }, 404);
  });
  return { fetchMock: fetchMock as unknown as typeof fetch, calls, raw: fetchMock };
}

const alice: User = {
  id: "u1",
  email: "alice@example.com",
  name: "Alice Owner",
  avatar_url: null,
};
const bob: User = {
  id: "u2",
  email: "bob@example.com",
  name: "Bob Member",
  avatar_url: null,
};

const project: ProjectDetail = {
  id: "p1",
  name: "Проект Альфа",
  description: "Описание проекта Альфа",
  color: "#6366f1",
  owner_id: "u1",
  created_at: "2026-01-01T10:00:00Z",
  updated_at: "2026-01-01T10:00:00Z",
  role: "owner",
  members_count: 2,
  tasks_count: 3,
  members: [
    { user: alice, role: "owner", joined_at: "2026-01-01T10:00:00Z" },
    { user: bob, role: "member", joined_at: "2026-01-02T10:00:00Z" },
  ],
};

const baseTasks: Task[] = [
  {
    id: "t1",
    project_id: "p1",
    title: "Сделать главную",
    description: "Вёрстка лендинга",
    status: "todo",
    priority: "high",
    assignee_id: "u2",
    assignee: bob,
    due_date: "2099-01-05T12:00:00Z",
    position: 0,
    created_by_id: "u1",
    created_at: "2026-01-03T10:00:00Z",
    updated_at: "2026-01-03T10:00:00Z",
    comments_count: 2,
  },
  {
    id: "t2",
    project_id: "p1",
    title: "Настроить API",
    description: "REST эндпоинты",
    status: "in_progress",
    priority: "urgent",
    assignee_id: null,
    assignee: null,
    due_date: "2020-01-01T10:00:00Z",
    position: 0,
    created_by_id: "u1",
    created_at: "2026-01-04T10:00:00Z",
    updated_at: "2026-01-04T10:00:00Z",
    comments_count: 0,
  },
  {
    id: "t3",
    project_id: "p1",
    title: "Инициализировать репозиторий",
    description: null,
    status: "done",
    priority: "low",
    assignee_id: null,
    assignee: null,
    due_date: null,
    position: 0,
    created_by_id: "u1",
    created_at: "2026-01-02T10:00:00Z",
    updated_at: "2026-01-02T10:00:00Z",
    comments_count: 1,
  },
];

function renderBoard(mockFetch: typeof fetch) {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<div>Список проектов</div>} />
      <Route path="/projects/:projectId" element={<BoardPage />} />
      <Route path="/projects/:projectId/stats" element={<div>Страница статистики</div>} />
    </Routes>,
    { route: "/projects/p1", token: "test-token", mockFetch },
  );
}

function defaultHandler(overrides?: {
  projectResponse?: () => Response;
  tasksResponse?: () => Response;
  tasks?: Task[];
  onPostTask?: (body: unknown) => Response;
  onMove?: (taskId: string, body: unknown) => Response;
  comments?: Comment[];
  onPostComment?: (body: unknown) => Response;
  onDeleteComment?: (id: string) => Response;
  onPatchTask?: (taskId: string, body: unknown) => Response;
}): Handler {
  const tasks = overrides?.tasks ?? baseTasks.map((task) => ({ ...task }));
  const comments = overrides?.comments ?? [];
  return (url, method, body) => {
    if (url.pathname === "/api/users/me" && method === "GET") return jsonResponse(alice);
    if (url.pathname === "/api/projects/p1" && method === "GET") {
      return overrides?.projectResponse ? overrides.projectResponse() : jsonResponse(project);
    }
    if (url.pathname === "/api/projects/p1/tasks" && method === "GET") {
      return overrides?.tasksResponse ? overrides.tasksResponse() : jsonResponse(tasks);
    }
    if (url.pathname === "/api/projects/p1/tasks" && method === "POST") {
      if (overrides?.onPostTask) return overrides.onPostTask(body);
      return jsonResponse(
        {
          ...baseTasks[0],
          id: "t-new",
          title: (body as { title?: string }).title ?? "Новая задача",
          description: (body as { description?: string | null }).description ?? null,
          status: (body as { status?: Task["status"] }).status ?? "todo",
          priority: (body as { priority?: Task["priority"] }).priority ?? "medium",
          assignee_id: (body as { assignee_id?: string | null }).assignee_id ?? null,
          assignee: null,
          due_date: (body as { due_date?: string | null }).due_date ?? null,
          position: 1,
          comments_count: 0,
        },
        201,
      );
    }
    if (url.pathname.startsWith("/api/tasks/") && url.pathname.endsWith("/move") && method === "POST") {
      const taskId = url.pathname.split("/")[3];
      if (overrides?.onMove) return overrides.onMove(taskId, body);
      const source = tasks.find((task) => task.id === taskId);
      const move = body as { status: Task["status"]; position: number };
      return jsonResponse({ ...source, status: move.status, position: move.position });
    }
    if (url.pathname.startsWith("/api/tasks/") && url.pathname.endsWith("/comments") && method === "GET") {
      return jsonResponse(comments);
    }
    if (url.pathname.startsWith("/api/tasks/") && url.pathname.endsWith("/comments") && method === "POST") {
      if (overrides?.onPostComment) return overrides.onPostComment(body);
      return jsonResponse(
        {
          id: "c-new",
          task_id: "t1",
          author_id: alice.id,
          author: alice,
          body: (body as { body?: string }).body ?? "",
          created_at: "2026-01-06T10:00:00Z",
          updated_at: "2026-01-06T10:00:00Z",
        },
        201,
      );
    }
    if (url.pathname.startsWith("/api/comments/") && method === "DELETE") {
      const commentId = url.pathname.split("/")[3];
      if (overrides?.onDeleteComment) return overrides.onDeleteComment(commentId);
      return noContent();
    }
    if (url.pathname.startsWith("/api/tasks/") && method === "PATCH") {
      const taskId = url.pathname.split("/")[3];
      if (overrides?.onPatchTask) return overrides.onPatchTask(taskId, body);
      const source = tasks.find((task) => task.id === taskId);
      return jsonResponse({ ...source, ...(body as object) });
    }
    return undefined;
  };
}

describe("BoardPage", () => {
  it("renders the board header, three columns, task cards and counters", async () => {
    const { fetchMock } = createFetchMock(defaultHandler());
    renderBoard(fetchMock);

    expect(await screen.findByRole("heading", { name: "Проект Альфа" })).toBeInTheDocument();
    expect(screen.getByText("Описание проекта Альфа")).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "К выполнению" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "В работе" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Готово" })).toBeInTheDocument();

    expect(screen.getByTestId("column-count-todo")).toHaveTextContent("1");
    expect(screen.getByTestId("column-count-in_progress")).toHaveTextContent("1");
    expect(screen.getByTestId("column-count-done")).toHaveTextContent("1");

    expect(screen.getByRole("button", { name: "Сделать главную" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Настроить API" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Инициализировать репозиторий" }),
    ).toBeInTheDocument();

    // Assignee avatar/name and comment counter on the first card.
    const card = screen.getByRole("button", { name: "Сделать главную" }).closest("article")!;
    expect(within(card).getByText("Bob Member")).toBeInTheDocument();
    expect(within(card).getByLabelText("Комментариев: 2")).toBeInTheDocument();
    // Overdue highlight on the in-progress task.
    expect(within(card).queryByTitle("Срок задачи просрочен")).not.toBeInTheDocument();
    const overdueCard = screen.getByRole("button", { name: "Настроить API" }).closest("article")!;
    expect(within(overdueCard).getByTitle("Срок задачи просрочен")).toBeInTheDocument();
  });

  it("shows a clear access error when loading fails with 403", async () => {
    const { fetchMock } = createFetchMock(
      defaultHandler({
        projectResponse: () => jsonResponse({ detail: "Not a project member" }, 403),
        tasksResponse: () => jsonResponse({ detail: "Not a project member" }, 403),
      }),
    );
    renderBoard(fetchMock);

    expect(await screen.findByRole("heading", { name: "Нет доступа к проекту" })).toBeInTheDocument();
    expect(screen.getByText(/не являетесь участником/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Назад к проектам/i })).toBeInTheDocument();
  });

  it("shows a not found error for a missing project", async () => {
    const { fetchMock } = createFetchMock(
      defaultHandler({
        projectResponse: () => jsonResponse({ detail: "Project not found" }, 404),
        tasksResponse: () => jsonResponse({ detail: "Project not found" }, 404),
      }),
    );
    renderBoard(fetchMock);

    expect(await screen.findByRole("heading", { name: "Проект не найден" })).toBeInTheDocument();
  });

  it("creates a new task through the modal and adds it to the board", async () => {
    const user = userEvent.setup();
    const { fetchMock, calls } = createFetchMock(defaultHandler());
    renderBoard(fetchMock);

    await screen.findByRole("heading", { name: "Проект Альфа" });
    await user.click(screen.getByRole("button", { name: "Новая задача" }));

    expect(screen.getByRole("heading", { name: "Новая задача" })).toBeInTheDocument();
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Название/i), "Проверить релиз");
    await user.type(within(dialog).getByLabelText("Описание"), "Финальный чек-лист");
    await user.selectOptions(within(dialog).getByLabelText("Статус"), "in_progress");
    await user.selectOptions(within(dialog).getByLabelText("Приоритет"), "high");
    await user.selectOptions(within(dialog).getByLabelText("Исполнитель"), "u2");
    fireEvent.change(within(dialog).getByLabelText("Срок выполнения"), {
      target: { value: "2027-02-03T14:30" },
    });
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Новая задача" })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("button", { name: "Проверить релиз" })).toBeInTheDocument();
    expect(screen.getByTestId("column-count-in_progress")).toHaveTextContent("2");

    const postCall = calls.find(
      (call) => call.path === "/api/projects/p1/tasks" && call.method === "POST",
    );
    expect(postCall).toBeDefined();
    expect(postCall!.body).toEqual({
      title: "Проверить релиз",
      description: "Финальный чек-лист",
      status: "in_progress",
      priority: "high",
      assignee_id: "u2",
      due_date: new Date("2027-02-03T14:30").toISOString(),
    });
  });

  it("filters tasks by debounced search, selects, overdue checkbox and resets", async () => {
    const user = userEvent.setup();
    const { fetchMock } = createFetchMock(defaultHandler());
    renderBoard(fetchMock);

    await screen.findByRole("button", { name: "Сделать главную" });

    // Search by description with debounce.
    const search = screen.getByLabelText("Поиск задач");
    await user.type(search, "лендинга");
    await waitFor(
      () => {
        expect(screen.queryByRole("button", { name: "Настроить API" })).not.toBeInTheDocument();
      },
      { timeout: 2000 },
    );
    expect(screen.getByRole("button", { name: "Сделать главную" })).toBeInTheDocument();
    expect(screen.getByTestId("column-count-todo")).toHaveTextContent("1");
    expect(screen.getByTestId("column-count-in_progress")).toHaveTextContent("0");

    await user.click(screen.getByRole("button", { name: "Сбросить" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Настроить API" })).toBeInTheDocument();
    });

    // Status filter.
    await user.selectOptions(screen.getByLabelText("Фильтр по статусу"), "in_progress");
    expect(screen.getByRole("button", { name: "Настроить API" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Сделать главную" })).not.toBeInTheDocument();
    expect(screen.getByTestId("column-count-todo")).toHaveTextContent("0");

    // Priority + unassigned + overdue combined.
    await user.selectOptions(screen.getByLabelText("Фильтр по приоритету"), "urgent");
    await user.selectOptions(screen.getByLabelText("Фильтр по исполнителю"), "__unassigned__");
    await user.click(screen.getByLabelText("Просроченные"));
    expect(screen.getByRole("button", { name: "Настроить API" })).toBeInTheDocument();

    // Filtering yields no results -> empty state.
    await user.selectOptions(screen.getByLabelText("Фильтр по приоритету"), "low");
    expect(screen.getByText("Задачи не найдены")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Сбросить" }));
    expect(screen.getByRole("button", { name: "Сделать главную" })).toBeInTheDocument();
    expect(screen.getByLabelText("Поиск задач")).toHaveValue("");
    expect(screen.getByLabelText("Фильтр по статусу")).toHaveValue("");
    expect(screen.getByLabelText("Просроченные")).not.toBeChecked();
  });

  it("calls the move API when changing status via the card select and rolls back on error", async () => {
    const user = userEvent.setup();
    let failMove = false;
    const { fetchMock, calls } = createFetchMock(
      defaultHandler({
        onMove: (taskId, body) => {
          if (failMove) return jsonResponse({ detail: "Move failed" }, 500);
          const move = body as { status: Task["status"]; position: number };
          const source = baseTasks.find((task) => task.id === taskId)!;
          return jsonResponse({ ...source, status: move.status, position: move.position });
        },
      }),
    );
    renderBoard(fetchMock);

    await screen.findByRole("button", { name: "Сделать главную" });
    await user.selectOptions(
      screen.getByLabelText("Статус задачи Сделать главную"),
      "done",
    );

    await waitFor(() => {
      expect(screen.getByTestId("column-count-done")).toHaveTextContent("2");
    });
    const moveCall = calls.find(
      (call) => call.path === "/api/tasks/t1/move" && call.method === "POST",
    );
    expect(moveCall?.body).toEqual({ status: "done", position: 1 });

    failMove = true;
    await user.selectOptions(
      screen.getByLabelText("Статус задачи Сделать главную"),
      "in_progress",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/Не удалось переместить задачу/);
    expect(screen.getByTestId("column-count-done")).toHaveTextContent("2");
    expect(screen.getByTestId("column-count-todo")).toHaveTextContent("0");
  });

  it("opens the edit modal, loads comments, adds and deletes a comment", async () => {
    const user = userEvent.setup();
    const existingComment: Comment = {
      id: "c1",
      task_id: "t1",
      author_id: "u2",
      author: bob,
      body: "Первый комментарий",
      created_at: "2026-01-05T10:00:00Z",
      updated_at: "2026-01-05T10:00:00Z",
    };
    const { fetchMock, calls } = createFetchMock(
      defaultHandler({ comments: [existingComment] }),
    );
    renderBoard(fetchMock);

    await user.click(await screen.findByRole("button", { name: "Сделать главную" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Редактирование задачи" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Название/i)).toHaveValue("Сделать главную");
    expect(within(dialog).getByLabelText("Статус")).toHaveValue("todo");
    expect(within(dialog).getByLabelText("Приоритет")).toHaveValue("high");

    expect(await within(dialog).findByText("Первый комментарий")).toBeInTheDocument();
    const commentsSection = within(dialog).getByLabelText("Комментарии");
    expect(within(commentsSection).getByText("Bob Member")).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("Текст комментария"), "Новый комментарий");
    await user.click(within(dialog).getByRole("button", { name: "Отправить" }));

    expect(await within(dialog).findByText("Новый комментарий")).toBeInTheDocument();
    const postComment = calls.find(
      (call) => call.path === "/api/tasks/t1/comments" && call.method === "POST",
    );
    expect(postComment?.body).toEqual({ body: "Новый комментарий" });

    // Owner can delete any comment.
    const newCommentItem = within(dialog).getByText("Новый комментарий").closest("li")!;
    await user.click(within(newCommentItem).getByRole("button", { name: "Удалить комментарий" }));
    await waitFor(() => {
      expect(within(dialog).queryByText("Новый комментарий")).not.toBeInTheDocument();
    });
    expect(
      calls.some((call) => call.path === "/api/comments/c-new" && call.method === "DELETE"),
    ).toBe(true);
  });

  it("reorders and moves tasks with the optimistic helper", () => {
    const movedBetween = moveTaskOptimistically(baseTasks, "t1", "done", 0);
    const doneColumn = movedBetween
      .filter((task) => task.status === "done")
      .sort((a, b) => a.position - b.position);
    expect(doneColumn.map((task) => task.id)).toEqual(["t1", "t3"]);
    expect(doneColumn.map((task) => task.position)).toEqual([0, 1]);
    expect(movedBetween.find((task) => task.id === "t2")?.status).toBe("in_progress");

    const reordered = moveTaskOptimistically(
      [
        ...baseTasks,
        {
          ...baseTasks[0],
          id: "t4",
          title: "Вторая задача todo",
          position: 1,
        },
      ],
      "t1",
      "todo",
      1,
    );
    const todoColumn = reordered
      .filter((task) => task.status === "todo")
      .sort((a, b) => a.position - b.position);
    expect(todoColumn.map((task) => task.id)).toEqual(["t4", "t1"]);
    expect(todoColumn.map((task) => task.position)).toEqual([0, 1]);
  });
});
