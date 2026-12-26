import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ProjectsPage } from "../ProjectsPage";
import { renderWithProviders } from "../../test/utils";
import type { Project, ProjectMember, User } from "../../types";

const ownerUser: User = {
  id: "u-owner",
  email: "owner@example.com",
  name: "Alice Owner",
  avatar_url: null,
};

const memberUser: User = {
  id: "u-member",
  email: "member@example.com",
  name: "Bob Member",
  avatar_url: null,
};

const ownerProject: Project = {
  id: "p-1",
  name: "Website Redesign",
  description: "Новый сайт компании",
  color: "#6366f1",
  owner_id: ownerUser.id,
  created_at: "2026-12-26T10:00:00Z",
  updated_at: "2026-12-26T12:00:00Z",
  role: "owner",
  members_count: 3,
  tasks_count: 5,
};

const memberProject: Project = {
  id: "p-2",
  name: "Mobile App",
  description: "Приложение для клиентов",
  color: "#0ea5e9",
  owner_id: "u-other",
  created_at: "2026-12-20T10:00:00Z",
  updated_at: "2026-12-25T09:00:00Z",
  role: "member",
  members_count: 2,
  tasks_count: 4,
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface Handler {
  (url: string, init?: RequestInit): Response | Promise<Response> | undefined;
}

function createFetch(handler: Handler, meUser: User = ownerUser) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/api/users/me") && (init?.method || "GET") === "GET") {
      return jsonResponse(meUser);
    }
    const result = await handler(url, init);
    if (result) return result;
    return jsonResponse({ detail: "Not found" }, 404);
  });
}

describe("ProjectsPage", () => {
  it("renders the list of projects with details and role", async () => {
    const fetchMock = createFetch((url) => {
      if (url.endsWith("/api/projects")) return jsonResponse([ownerProject, memberProject]);
      return undefined;
    });

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: ownerUser,
      mockFetch: fetchMock,
    });

    expect(await screen.findByText("Website Redesign")).toBeInTheDocument();
    expect(screen.getByText("Новый сайт компании")).toBeInTheDocument();
    expect(screen.getByText("Mobile App")).toBeInTheDocument();
    expect(screen.getByText("Участники: 3")).toBeInTheDocument();
    expect(screen.getByText("Задачи: 5")).toBeInTheDocument();
    const boardLinks = screen.getAllByRole("link", { name: "Открыть доску" });
    expect(boardLinks).toHaveLength(2);
    expect(boardLinks[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/projects/"),
    );
    expect(screen.getAllByRole("link", { name: /Статистика/ })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Участники" })).toHaveLength(2);
  });

  it("shows empty state when there are no projects", async () => {
    const fetchMock = createFetch((url) => {
      if (url.endsWith("/api/projects")) return jsonResponse([]);
      return undefined;
    });

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: ownerUser,
      mockFetch: fetchMock,
    });

    expect(await screen.findByText("Пока нет проектов")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Создать проект" })).toBeInTheDocument();
  });

  it("shows error state when projects fail to load", async () => {
    const fetchMock = createFetch((url) => {
      if (url.endsWith("/api/projects")) {
        return jsonResponse({ detail: "Server error" }, 500);
      }
      return undefined;
    });

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: ownerUser,
      mockFetch: fetchMock,
    });

    expect(await screen.findByText("Не удалось загрузить проекты")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Повторить" })).toBeInTheDocument();
  });

  it("creates a project from the modal and updates the list", async () => {
    const user = userEvent.setup();
    const projects: Project[] = [];
    let postedBody: unknown = null;

    const fetchMock = createFetch((url, init) => {
      const method = init?.method || "GET";
      if (url.endsWith("/api/projects") && method === "GET") {
        return jsonResponse(projects);
      }
      if (url.endsWith("/api/projects") && method === "POST") {
        postedBody = JSON.parse(String(init?.body));
        const created: Project = {
          ...ownerProject,
          id: "p-new",
          name: "Новый сайт",
          description: "Описание проекта",
          color: "#8b5cf6",
        };
        projects.unshift(created);
        return jsonResponse({ ...created, members: [] }, 201);
      }
      return undefined;
    });

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: ownerUser,
      mockFetch: fetchMock,
    });

    await screen.findByText("Пока нет проектов");
    await user.click(screen.getByRole("button", { name: "Новый проект" }));
    expect(screen.getByRole("dialog", { name: "Новый проект" })).toBeInTheDocument();

    // Empty name validation.
    await user.click(screen.getByRole("button", { name: "Создать" }));
    expect(screen.getByText("Введите название проекта")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Название"), "Новый сайт");
    await user.type(screen.getByLabelText("Описание"), "Описание проекта");
    await user.click(screen.getByRole("radio", { name: "Цвет #8b5cf6" }));
    await user.click(screen.getByRole("button", { name: "Создать" }));

    expect(await screen.findByText("Новый сайт")).toBeInTheDocument();
    expect(screen.getByText("Проект создан")).toBeInTheDocument();
    expect(postedBody).toEqual({
      name: "Новый сайт",
      description: "Описание проекта",
      color: "#8b5cf6",
    });
  });

  it("hides owner-only controls for a member", async () => {
    const fetchMock = createFetch((url) => {
      if (url.endsWith("/api/projects")) return jsonResponse([memberProject]);
      if (url.endsWith("/api/projects/p-2/members")) {
        return jsonResponse([
          { user: { ...ownerUser, id: "u-other", name: "Other Owner" }, role: "owner", joined_at: "2026-12-20T10:00:00Z" },
          { user: memberUser, role: "member", joined_at: "2026-12-21T10:00:00Z" },
        ]);
      }
      return undefined;
    }, memberUser);

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: memberUser,
      mockFetch: fetchMock,
    });

    expect(await screen.findByText("Mobile App")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Изменить" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Удалить" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Участники" }));
    expect(await screen.findByText("Other Owner")).toBeInTheDocument();
    expect(screen.queryByLabelText("Пригласить участника")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Роль/)).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Выйти из проекта" }),
    ).toBeEnabled();
  });

  it("edits and deletes an owned project with confirmation", async () => {
    const user = userEvent.setup();
    const projects: Project[] = [{ ...ownerProject }];
    let patchBody: unknown = null;

    const fetchMock = createFetch((url, init) => {
      const method = init?.method || "GET";
      if (url.endsWith("/api/projects") && method === "GET") {
        return jsonResponse(projects);
      }
      if (url.endsWith("/api/projects/p-1") && method === "PATCH") {
        patchBody = JSON.parse(String(init?.body));
        projects[0] = { ...projects[0], ...(patchBody as Partial<Project>) };
        return jsonResponse(projects[0]);
      }
      if (url.endsWith("/api/projects/p-1") && method === "DELETE") {
        projects.splice(0, 1);
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: ownerUser,
      mockFetch: fetchMock,
    });

    expect(await screen.findByText("Website Redesign")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Изменить" }));
    const nameInput = screen.getByLabelText("Название");
    await user.clear(nameInput);
    await user.type(nameInput, "Website v2");
    await user.click(screen.getByRole("button", { name: "Сохранить" }));

    expect(await screen.findByText("Website v2")).toBeInTheDocument();
    expect(patchBody).toMatchObject({ name: "Website v2" });

    await user.click(screen.getByRole("button", { name: "Удалить" }));
    expect(screen.getByRole("dialog", { name: "Удалить проект?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Удалить проект" }));

    await waitFor(() => {
      expect(screen.queryByText("Website v2")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Пока нет проектов")).toBeInTheDocument();
  });

  it("opens members modal, invites a member and handles 409 conflict", async () => {
    const user = userEvent.setup();
    const members: ProjectMember[] = [
      { user: ownerUser, role: "owner", joined_at: "2026-12-26T10:00:00Z" },
    ];
    let inviteAttempts = 0;

    const fetchMock = createFetch((url, init) => {
      const method = init?.method || "GET";
      if (url.endsWith("/api/projects") && method === "GET") {
        return jsonResponse([ownerProject]);
      }
      if (url.endsWith("/api/projects/p-1/members") && method === "GET") {
        return jsonResponse(members);
      }
      if (url.endsWith("/api/projects/p-1/members") && method === "POST") {
        inviteAttempts += 1;
        const body = JSON.parse(String(init?.body)) as { email: string };
        if (inviteAttempts === 1) {
          return jsonResponse({ detail: "User is already a member" }, 409);
        }
        if (body.email === "missing@example.com") {
          return jsonResponse({ detail: "User not found" }, 404);
        }
        const invited: ProjectMember = {
          user: { ...memberUser, email: body.email },
          role: "member",
          joined_at: "2026-12-26T12:00:00Z",
        };
        members.push(invited);
        return jsonResponse(invited, 201);
      }
      return undefined;
    });

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: ownerUser,
      mockFetch: fetchMock,
    });

    await screen.findByText("Website Redesign");
    await user.click(screen.getByRole("button", { name: "Участники" }));
    const dialog = await screen.findByRole("dialog", { name: "Участники" });
    expect(await within(dialog).findByText("Alice Owner")).toBeInTheDocument();

    const emailInput = within(dialog).getByLabelText("Пригласить участника");

    // First attempt triggers 409 and a clear message.
    await user.type(emailInput, "member@example.com");
    await user.click(within(dialog).getByRole("button", { name: "Пригласить" }));
    expect(
      await within(dialog).findByText("Пользователь уже является участником проекта"),
    ).toBeInTheDocument();

    // Successful invitation reloads the list.
    await user.clear(emailInput);
    await user.type(emailInput, "bob@example.com");
    await user.click(within(dialog).getByRole("button", { name: "Пригласить" }));
    expect(await within(dialog).findByText("bob@example.com")).toBeInTheDocument();
    expect(within(dialog).getByText("Bob Member")).toBeInTheDocument();

    // Closing by Escape works.
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Участники" })).not.toBeInTheDocument();
    });
  });

  it("lets the owner change roles and remove a member", async () => {
    const user = userEvent.setup();
    const members: ProjectMember[] = [
      { user: ownerUser, role: "owner", joined_at: "2026-12-26T10:00:00Z" },
      { user: memberUser, role: "member", joined_at: "2026-12-26T10:05:00Z" },
    ];
    let rolePatched: unknown = null;

    const fetchMock = createFetch((url, init) => {
      const method = init?.method || "GET";
      if (url.endsWith("/api/projects") && method === "GET") {
        return jsonResponse([ownerProject]);
      }
      if (url.endsWith("/api/projects/p-1/members") && method === "GET") {
        return jsonResponse(members);
      }
      if (url.endsWith(`/api/projects/p-1/members/${memberUser.id}`) && method === "PATCH") {
        rolePatched = JSON.parse(String(init?.body));
        members[1] = { ...members[1], role: "owner" };
        return jsonResponse(members[1]);
      }
      if (url.endsWith(`/api/projects/p-1/members/${memberUser.id}`) && method === "DELETE") {
        members.splice(1, 1);
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: ownerUser,
      mockFetch: fetchMock,
    });

    await screen.findByText("Website Redesign");
    await user.click(screen.getByRole("button", { name: "Участники" }));
    const dialog = await screen.findByRole("dialog", { name: "Участники" });
    const roleSelect = await within(dialog).findByLabelText("Роль Bob Member");
    await user.selectOptions(roleSelect, "owner");
    await waitFor(() => expect(rolePatched).toEqual({ role: "owner" }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText("Роль Bob Member")).toHaveValue("owner"),
    );

    await user.click(within(dialog).getByRole("button", { name: "Удалить Bob Member" }));
    await user.click(within(dialog).getByRole("button", { name: "Подтвердить" }));
    await waitFor(() => {
      expect(within(dialog).queryByText("Bob Member")).not.toBeInTheDocument();
    });
  });

  it("lets a member leave the project after confirmation", async () => {
    const user = userEvent.setup();
    const members: ProjectMember[] = [
      { user: { ...ownerUser, id: "u-other", name: "Other Owner" }, role: "owner", joined_at: "2026-12-20T10:00:00Z" },
      { user: memberUser, role: "member", joined_at: "2026-12-21T10:00:00Z" },
    ];
    let deletedUrl = "";

    const fetchMock = createFetch((url, init) => {
      const method = init?.method || "GET";
      if (url.endsWith("/api/projects") && method === "GET") {
        return jsonResponse([memberProject]);
      }
      if (url.endsWith("/api/projects/p-2/members") && method === "GET") {
        return jsonResponse(members);
      }
      if (url.includes("/api/projects/p-2/members/") && method === "DELETE") {
        deletedUrl = url;
        return new Response(null, { status: 204 });
      }
      return undefined;
    }, memberUser);

    renderWithProviders(<ProjectsPage />, {
      token: "token",
      user: memberUser,
      mockFetch: fetchMock,
    });

    await screen.findByText("Mobile App");
    await user.click(screen.getByRole("button", { name: "Участники" }));
    const dialog = await screen.findByRole("dialog", { name: "Участники" });
    const leaveButton = await within(dialog).findByRole("button", {
      name: "Выйти из проекта",
    });
    await user.click(leaveButton);
    await user.click(within(dialog).getByRole("button", { name: "Подтвердить выход" }));

    await waitFor(() => {
      expect(deletedUrl).toContain(`/api/projects/p-2/members/${memberUser.id}`);
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Участники" })).not.toBeInTheDocument();
    });
  });
});
