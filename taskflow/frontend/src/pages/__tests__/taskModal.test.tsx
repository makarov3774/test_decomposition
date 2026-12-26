import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  TaskModal,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from "../../components/TaskModal";
import { renderWithProviders } from "../../test/utils";
import type { ProjectDetail, Task, User } from "../../types";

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

function createFetchMock(
  handler: (url: URL, method: string, body: unknown) => Response | undefined,
) {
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
    calls.push({ path: url.pathname, method, body });
    return handler(url, method, body) ?? jsonResponse({ detail: "Not found" }, 404);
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
  description: null,
  color: "#6366f1",
  owner_id: "u1",
  created_at: "2026-01-01T10:00:00Z",
  updated_at: "2026-01-01T10:00:00Z",
  role: "owner",
  members_count: 2,
  tasks_count: 1,
  members: [
    { user: alice, role: "owner", joined_at: "2026-01-01T10:00:00Z" },
    { user: bob, role: "member", joined_at: "2026-01-02T10:00:00Z" },
  ],
};

const localDue = new Date(2027, 0, 5, 14, 30, 0, 0);

const existingTask: Task = {
  id: "t1",
  project_id: "p1",
  title: "Сверстать главную",
  description: "Адаптивная вёрстка",
  status: "todo",
  priority: "high",
  assignee_id: "u2",
  assignee: bob,
  due_date: localDue.toISOString(),
  position: 0,
  created_by_id: "u1",
  created_at: "2026-01-03T10:00:00Z",
  updated_at: "2026-01-03T10:00:00Z",
  comments_count: 0,
};

describe("TaskModal", () => {
  it("converts datetime-local values to and from ISO strings", () => {
    const local = toDateTimeLocalValue(localDue.toISOString());
    expect(local).toBe("2027-01-05T14:30");
    expect(fromDateTimeLocalValue("2027-01-05T14:30")).toBe(localDue.toISOString());
    expect(fromDateTimeLocalValue("")).toBeNull();
    expect(toDateTimeLocalValue(null)).toBe("");
  });

  it("validates the required title before creating a task", async () => {
    const user = userEvent.setup();
    const { fetchMock, calls } = createFetchMock((url, method) => {
      if (url.pathname === "/api/tasks/t1/comments" && method === "GET") return jsonResponse([]);
      return undefined;
    });
    renderWithProviders(
      <TaskModal
        open
        onClose={vi.fn()}
        project={project}
        task={null}
        onSaved={vi.fn()}
        onDeleted={vi.fn()}
      />,
      { mockFetch: fetchMock },
    );

    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(await screen.findByText("Введите название задачи")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("creates a task with all fields serialized for the API", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const onClose = vi.fn();
    const { fetchMock, calls } = createFetchMock((url, method, body) => {
      if (url.pathname === "/api/projects/p1/tasks" && method === "POST") {
        return jsonResponse(
          {
            ...existingTask,
            id: "t-created",
            ...(body as object),
            comments_count: 0,
          },
          201,
        );
      }
      return undefined;
    });
    renderWithProviders(
      <TaskModal
        open
        onClose={onClose}
        project={project}
        task={null}
        onSaved={onSaved}
        onDeleted={vi.fn()}
      />,
      { mockFetch: fetchMock },
    );

    await user.type(screen.getByLabelText(/Название/i), "Новая задача");
    await user.type(screen.getByLabelText("Описание"), "Описание задачи");
    await user.selectOptions(screen.getByLabelText("Статус"), "in_progress");
    await user.selectOptions(screen.getByLabelText("Приоритет"), "urgent");
    await user.selectOptions(screen.getByLabelText("Исполнитель"), "u1");
    fireEvent.change(screen.getByLabelText("Срок выполнения"), {
      target: { value: "2027-03-04T09:15" },
    });
    await user.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({
      title: "Новая задача",
      description: "Описание задачи",
      status: "in_progress",
      priority: "urgent",
      assignee_id: "u1",
      due_date: new Date("2027-03-04T09:15").toISOString(),
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("opens prefilled for editing, sends PATCH and shows API errors", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    let failPatch = false;
    const { fetchMock, calls } = createFetchMock((url, method, body) => {
      if (url.pathname === "/api/tasks/t1/comments" && method === "GET") return jsonResponse([]);
      if (url.pathname === "/api/tasks/t1" && method === "PATCH") {
        if (failPatch) return jsonResponse({ detail: "Assignee must be a project member" }, 400);
        return jsonResponse({ ...existingTask, ...(body as object) });
      }
      return undefined;
    });
    renderWithProviders(
      <TaskModal
        open
        onClose={vi.fn()}
        project={project}
        task={existingTask}
        onSaved={onSaved}
        onDeleted={vi.fn()}
      />,
      { mockFetch: fetchMock },
    );

    expect(screen.getByRole("heading", { name: "Редактирование задачи" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Название/i)).toHaveValue("Сверстать главную");
    expect(screen.getByLabelText("Описание")).toHaveValue("Адаптивная вёрстка");
    expect(screen.getByLabelText("Статус")).toHaveValue("todo");
    expect(screen.getByLabelText("Приоритет")).toHaveValue("high");
    expect(screen.getByLabelText("Исполнитель")).toHaveValue("u2");
    expect(screen.getByLabelText("Срок выполнения")).toHaveValue("2027-01-05T14:30");

    await user.clear(screen.getByLabelText(/Название/i));
    await user.type(screen.getByLabelText(/Название/i), "Обновлённая задача");
    await user.selectOptions(screen.getByLabelText("Статус"), "done");
    await user.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const patchCall = calls.find((call) => call.method === "PATCH");
    expect(patchCall?.body).toMatchObject({
      title: "Обновлённая задача",
      status: "done",
      priority: "high",
      assignee_id: "u2",
      description: "Адаптивная вёрстка",
    });

    failPatch = true;
    await user.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Assignee must be a project member",
    );
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("deletes a task only after confirmation", async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    const onClose = vi.fn();
    const { fetchMock, calls } = createFetchMock((url, method) => {
      if (url.pathname === "/api/tasks/t1/comments" && method === "GET") return jsonResponse([]);
      if (url.pathname === "/api/tasks/t1" && method === "DELETE") return noContent();
      return undefined;
    });
    renderWithProviders(
      <TaskModal
        open
        onClose={onClose}
        project={project}
        task={existingTask}
        onSaved={vi.fn()}
        onDeleted={onDeleted}
      />,
      { mockFetch: fetchMock },
    );

    await user.click(screen.getByRole("button", { name: "Удалить" }));
    expect(screen.getByText("Удалить задачу?")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);

    await user.click(screen.getByRole("button", { name: "Да, удалить" }));
    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledWith("t1");
      expect(onClose).toHaveBeenCalled();
    });
    expect(calls.some((call) => call.path === "/api/tasks/t1" && call.method === "DELETE")).toBe(
      true,
    );
  });
});
