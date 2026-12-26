import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "../../test/utils";
import type { ProjectDetail, Stats, User } from "../../types";
import { StatsPage } from "../StatsPage";

const authUser: User = {
  id: "u-1",
  email: "alice@example.com",
  name: "Alice",
  avatar_url: null,
  bio: null,
  created_at: "2026-12-26T10:00:00Z",
};

const projectFixture: ProjectDetail = {
  id: "p-1",
  name: "Website Redesign",
  description: "Новый сайт компании",
  color: "#6366f1",
  owner_id: "u-1",
  created_at: "2026-12-26T10:00:00Z",
  updated_at: "2026-12-26T10:00:00Z",
  role: "owner",
  members_count: 3,
  tasks_count: 10,
  members: [],
};

const statsFixture: Stats = {
  total_tasks: 10,
  by_status: { todo: 4, in_progress: 3, done: 3 },
  by_priority: { low: 2, medium: 4, high: 3, urgent: 1 },
  overdue_count: 1,
  completion_rate: 30,
  unassigned_count: 2,
  by_assignee: [
    {
      user: {
        id: "u-2",
        email: "bob@example.com",
        name: "Bob",
        avatar_url: null,
      },
      total: 5,
      todo: 1,
      in_progress: 2,
      done: 2,
      overdue: 1,
    },
    {
      user: {
        id: "u-3",
        email: "carol@example.com",
        name: "Carol",
        avatar_url: null,
      },
      total: 3,
      todo: 1,
      in_progress: 0,
      done: 2,
      overdue: 0,
    },
  ],
  due_soon_count: 2,
};

const emptyStatsFixture: Stats = {
  total_tasks: 0,
  by_status: { todo: 0, in_progress: 0, done: 0 },
  by_priority: { low: 0, medium: 0, high: 0, urgent: 0 },
  overdue_count: 0,
  completion_rate: 0,
  unassigned_count: 0,
  by_assignee: [],
  due_soon_count: 0,
};

type Handler = () => Response | Promise<Response>;

interface FetchConfig {
  project?: Handler;
  stats?: Handler;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createFetchMock(config: FetchConfig = {}) {
  const calls: string[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push(`${method} ${url}`);

    if (url.endsWith("/api/users/me")) {
      return jsonResponse(authUser);
    }
    if (url.endsWith("/api/projects/p-1")) {
      return config.project
        ? await config.project()
        : jsonResponse(projectFixture);
    }
    if (url.endsWith("/api/projects/p-1/stats")) {
      return config.stats ? await config.stats() : jsonResponse(statsFixture);
    }
    return jsonResponse({ detail: "Not found" }, 404);
  });

  return { fetchMock, calls };
}

function renderStats(mockFetch: typeof fetch) {
  return renderWithProviders(
    <Routes>
      <Route path="/projects/:projectId/stats" element={<StatsPage />} />
      <Route path="/projects/:projectId" element={<div>Доска проекта</div>} />
      <Route path="/" element={<div>Список проектов</div>} />
    </Routes>,
    {
      route: "/projects/p-1/stats",
      token: "test-token",
      user: authUser,
      mockFetch,
    },
  );
}

describe("StatsPage", () => {
  it("renders project header, KPI cards and all breakdowns", async () => {
    const { fetchMock, calls } = createFetchMock();
    renderStats(fetchMock);

    expect(
      await screen.findByRole("heading", { name: "Website Redesign" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Новый сайт компании")).toBeInTheDocument();

    expect(calls).toContain("GET /api/projects/p-1");
    expect(calls).toContain("GET /api/projects/p-1/stats");

    const totalCard = screen.getByTestId("kpi-total");
    expect(within(totalCard).getByText("Всего задач")).toBeInTheDocument();
    expect(within(totalCard).getByText("10")).toBeInTheDocument();

    const doneCard = screen.getByTestId("kpi-done");
    expect(within(doneCard).getByText("Выполнено")).toBeInTheDocument();
    expect(within(doneCard).getByText("30%")).toBeInTheDocument();
    expect(within(doneCard).getByText("Готово задач: 3 из 10")).toBeInTheDocument();

    const overdueCard = screen.getByTestId("kpi-overdue");
    expect(within(overdueCard).getByText("Просрочено")).toBeInTheDocument();
    expect(within(overdueCard).getByText("1")).toBeInTheDocument();

    const unassignedCard = screen.getByTestId("kpi-unassigned");
    expect(within(unassignedCard).getByText("Без исполнителя")).toBeInTheDocument();
    expect(within(unassignedCard).getByText("2")).toBeInTheDocument();

    const dueSoonCard = screen.getByTestId("kpi-due-soon");
    expect(within(dueSoonCard).getByText("Скоро дедлайн")).toBeInTheDocument();
    expect(within(dueSoonCard).getByText("2")).toBeInTheDocument();

    const progress = screen.getByRole("progressbar", {
      name: "Прогресс завершения проекта",
    });
    expect(progress).toHaveAttribute("aria-valuenow", "30");
    expect(screen.getByText("Готово: 3")).toBeInTheDocument();

    const statusHeading = screen.getByRole("heading", {
      name: "Распределение по статусам",
    });
    const statusPanel = statusHeading.closest("section") as HTMLElement;
    const statusList = within(statusPanel).getByLabelText("Статусы задач");
    expect(within(statusList).getByText("К выполнению")).toBeInTheDocument();
    expect(within(statusList).getByText("В работе")).toBeInTheDocument();
    expect(within(statusList).getByText("Готово")).toBeInTheDocument();

    const todoItem = statusList.querySelector('[data-status="todo"]') as HTMLElement;
    expect(within(todoItem).getByText("4")).toBeInTheDocument();
    expect(within(todoItem).getByText("40%")).toBeInTheDocument();

    const priorityHeading = screen.getByRole("heading", {
      name: "Распределение по приоритетам",
    });
    const priorityPanel = priorityHeading.closest("section") as HTMLElement;
    expect(within(priorityPanel).getByText("Низкий")).toBeInTheDocument();
    expect(within(priorityPanel).getByText("Средний")).toBeInTheDocument();
    expect(within(priorityPanel).getByText("Высокий")).toBeInTheDocument();
    expect(within(priorityPanel).getByText("Срочный")).toBeInTheDocument();
    expect(
      within(priorityPanel).getByRole("progressbar", {
        name: "Приоритет: Срочный",
      }),
    ).toHaveAttribute("aria-valuenow", "1");

    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("bob@example.com")).toBeInTheDocument();
    expect(screen.getByText("Carol")).toBeInTheDocument();

    const bobRow = screen.getByText("Bob").closest("tr") as HTMLElement;
    expect(within(bobRow).getByText("5")).toBeInTheDocument();
    expect(within(bobRow).getByText("1")).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: /Назад к доске/ }),
    ).toHaveAttribute("href", "/projects/p-1");
    expect(screen.getByRole("link", { name: /К проектам/ })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("navigates back to the board using the header link", async () => {
    const { fetchMock } = createFetchMock();
    renderStats(fetchMock);

    const backLink = await screen.findByRole("link", { name: /Назад к доске/ });
    const user = userEvent.setup();
    await user.click(backLink);

    expect(await screen.findByText("Доска проекта")).toBeInTheDocument();
  });

  it("shows a loading state while project data is loading", () => {
    const pending = new Promise<Response>(() => {});
    const { fetchMock } = createFetchMock({
      project: () => pending,
      stats: () => pending,
    });
    renderWithProviders(
      <Routes>
        <Route path="/projects/:projectId/stats" element={<StatsPage />} />
      </Routes>,
      {
        route: "/projects/p-1/stats",
        mockFetch: fetchMock,
      },
    );

    expect(screen.getByText("Загрузка статистики…")).toBeInTheDocument();
  });

  it("shows a not-found state for 404 responses", async () => {
    const { fetchMock } = createFetchMock({
      project: () => jsonResponse({ detail: "Project not found" }, 404),
      stats: () => jsonResponse({ detail: "Project not found" }, 404),
    });
    renderStats(fetchMock);

    expect(
      await screen.findByRole("heading", { name: "Проект не найден" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /К проектам/ })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("shows a forbidden state for 403 responses", async () => {
    const { fetchMock } = createFetchMock({
      project: () => jsonResponse({ detail: "Not a project member" }, 403),
      stats: () => jsonResponse({ detail: "Not a project member" }, 403),
    });
    renderStats(fetchMock);

    expect(
      await screen.findByRole("heading", { name: "Нет доступа к проекту" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Повторить" }),
    ).toBeInTheDocument();
  });

  it("shows a generic error state when the request fails unexpectedly", async () => {
    const { fetchMock } = createFetchMock({
      project: () => Promise.reject(new Error("Network error")),
      stats: () => Promise.reject(new Error("Network error")),
    });
    renderStats(fetchMock);

    expect(
      await screen.findByRole("heading", {
        name: "Не удалось загрузить статистику",
      }),
    ).toBeInTheDocument();
  });

  it("renders a friendly empty state when the project has no tasks", async () => {
    const { fetchMock } = createFetchMock({
      project: () =>
        jsonResponse({ ...projectFixture, tasks_count: 0, members_count: 1 }),
      stats: () => jsonResponse(emptyStatsFixture),
    });
    renderStats(fetchMock);

    expect(
      await screen.findByRole("heading", { name: "В проекте пока нет задач" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("kpi-total")).toHaveTextContent("0");
    expect(
      screen.getByRole("progressbar", { name: "Прогресс завершения проекта" }),
    ).toHaveAttribute("aria-valuenow", "0");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Перейти к доске" })).toHaveAttribute(
      "href",
      "/projects/p-1",
    );
  });

  it("handles a missing project id route parameter", async () => {
    const { fetchMock } = createFetchMock();
    renderWithProviders(
      <Routes>
        <Route path="/broken" element={<StatsPage />} />
      </Routes>,
      {
        route: "/broken",
        token: "test-token",
        user: authUser,
        mockFetch: fetchMock,
      },
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Проект не найден" }),
      ).toBeInTheDocument();
    });
  });
});
