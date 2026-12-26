import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { useAuth } from "../../context/AuthContext";
import { renderWithProviders } from "../../test/utils";
import type { User } from "../../types";
import { ProfilePage } from "../ProfilePage";

const baseUser: User = {
  id: "u-1",
  email: "alice@example.com",
  name: "Alice",
  avatar_url: null,
  bio: "Product designer",
  created_at: "2026-12-26T10:00:00Z",
};

interface RecordedCall {
  url: string;
  method: string;
  body: unknown;
}

interface FetchConfig {
  patch?: (body: Record<string, unknown>) => Response;
  password?: (body: Record<string, unknown>) => Response;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createFetchMock(config: FetchConfig = {}) {
  const calls: RecordedCall[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();
    let parsedBody: unknown;
    if (typeof init?.body === "string") {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }
    calls.push({ url, method, body: parsedBody });

    if (url.endsWith("/api/users/me") && method === "GET") {
      return jsonResponse(baseUser);
    }
    if (url.endsWith("/api/users/me") && method === "PATCH") {
      const body = (parsedBody ?? {}) as Record<string, unknown>;
      if (config.patch) return config.patch(body);
      return jsonResponse({ ...baseUser, ...body });
    }
    if (url.endsWith("/api/users/me/password") && method === "POST") {
      const body = (parsedBody ?? {}) as Record<string, unknown>;
      if (config.password) return config.password(body);
      return new Response(null, { status: 204 });
    }
    return jsonResponse({ detail: "Not found" }, 404);
  });

  return { fetchMock, calls };
}

function UserProbe() {
  const { user } = useAuth();
  return (
    <div data-testid="auth-user">
      {user ? `${user.name}|${user.email}` : "none"}
    </div>
  );
}

function renderProfile(mockFetch: typeof fetch) {
  return renderWithProviders(
    <>
      <ProfilePage />
      <UserProbe />
    </>,
    {
      route: "/profile",
      token: "test-token",
      user: baseUser,
      mockFetch,
    },
  );
}

async function waitForProfileLoaded() {
  const nameInput = await screen.findByLabelText("Имя");
  await waitFor(() => expect(nameInput).toHaveValue("Alice"));
  return nameInput;
}

describe("ProfilePage", () => {
  it("renders profile header data and prefilled form fields", async () => {
    const { fetchMock } = createFetchMock();
    renderProfile(fetchMock);

    expect(
      await screen.findByRole("heading", { name: "Профиль" }),
    ).toBeInTheDocument();
    await waitForProfileLoaded();

    const hero = screen.getByLabelText("Шапка профиля");
    expect(within(hero).getByRole("heading", { name: "Alice" })).toBeInTheDocument();
    expect(within(hero).getByText("alice@example.com")).toBeInTheDocument();
    expect(within(hero).getByText("Product designer")).toBeInTheDocument();
    expect(within(hero).getByText("26 декабря 2026")).toBeInTheDocument();

    expect(screen.getByLabelText("Email")).toHaveValue("alice@example.com");
    expect(screen.getByLabelText("О себе")).toHaveValue("Product designer");
    expect(screen.getByLabelText("URL аватара")).toHaveValue("");
  });

  it("edits profile, sends PATCH and updates auth context", async () => {
    const { fetchMock, calls } = createFetchMock();
    renderProfile(fetchMock);

    const nameInput = await waitForProfileLoaded();
    const user = userEvent.setup();

    await user.clear(nameInput);
    await user.type(nameInput, "Alice Cooper");

    const emailInput = screen.getByLabelText("Email");
    await user.clear(emailInput);
    await user.type(emailInput, "alice.cooper@example.com");

    const bioInput = screen.getByLabelText("О себе");
    await user.clear(bioInput);
    await user.type(bioInput, "Team lead");

    await user.type(screen.getByLabelText("URL аватара"), "https://example.com/a.png");

    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    expect(await screen.findByText("Профиль успешно обновлён")).toBeInTheDocument();

    const patchCall = calls.find(
      (call) => call.method === "PATCH" && call.url.endsWith("/api/users/me"),
    );
    expect(patchCall).toBeTruthy();
    expect(patchCall?.body).toEqual({
      name: "Alice Cooper",
      email: "alice.cooper@example.com",
      bio: "Team lead",
      avatar_url: "https://example.com/a.png",
    });

    await waitFor(() => {
      expect(screen.getByTestId("auth-user")).toHaveTextContent(
        "Alice Cooper|alice.cooper@example.com",
      );
    });
    expect(
      screen.getByRole("heading", { name: "Alice Cooper" }),
    ).toBeInTheDocument();
  });

  it("validates name and email before sending a request", async () => {
    const { fetchMock, calls } = createFetchMock();
    renderProfile(fetchMock);

    const nameInput = await waitForProfileLoaded();
    const user = userEvent.setup();
    const saveButton = screen.getByRole("button", { name: "Сохранить изменения" });

    await user.clear(nameInput);
    await user.click(saveButton);
    expect(await screen.findByText("Введите имя")).toBeInTheDocument();

    const emailInput = screen.getByLabelText("Email");
    await user.clear(emailInput);
    await user.type(emailInput, "not-an-email");
    await user.click(saveButton);
    expect(await screen.findByText("Введите корректный email")).toBeInTheDocument();

    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(0);
  });

  it("shows a clear API error when the email is already taken", async () => {
    const { fetchMock } = createFetchMock({
      patch: () => jsonResponse({ detail: "Email already registered" }, 409),
    });
    renderProfile(fetchMock);

    await waitForProfileLoaded();
    const user = userEvent.setup();
    const emailInput = screen.getByLabelText("Email");
    await user.clear(emailInput);
    await user.type(emailInput, "taken@example.com");
    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    expect(
      await screen.findByText(/Этот email уже занят/),
    ).toBeInTheDocument();
    expect(screen.getByTestId("auth-user")).toHaveTextContent(
      "Alice|alice@example.com",
    );
  });

  it("rejects password change when passwords do not match", async () => {
    const { fetchMock, calls } = createFetchMock();
    renderProfile(fetchMock);

    await waitForProfileLoaded();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Текущий пароль"), "oldpassword");
    await user.type(screen.getByLabelText("Новый пароль"), "newpassword123");
    await user.type(
      screen.getByLabelText("Подтверждение нового пароля"),
      "differentpassword",
    );
    await user.click(screen.getByRole("button", { name: "Изменить пароль" }));

    expect(await screen.findByText("Пароли не совпадают")).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("requires the new password to be at least 8 characters", async () => {
    const { fetchMock, calls } = createFetchMock();
    renderProfile(fetchMock);

    await waitForProfileLoaded();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Текущий пароль"), "oldpassword");
    await user.type(screen.getByLabelText("Новый пароль"), "short");
    await user.type(screen.getByLabelText("Подтверждение нового пароля"), "short");
    await user.click(screen.getByRole("button", { name: "Изменить пароль" }));

    expect(
      await screen.findByText("Пароль должен содержать минимум 8 символов"),
    ).toBeInTheDocument();
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("changes password, shows success and clears the fields", async () => {
    const { fetchMock, calls } = createFetchMock();
    renderProfile(fetchMock);

    await waitForProfileLoaded();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Текущий пароль"), "oldpassword");
    await user.type(screen.getByLabelText("Новый пароль"), "newpassword123");
    await user.type(
      screen.getByLabelText("Подтверждение нового пароля"),
      "newpassword123",
    );
    await user.click(screen.getByRole("button", { name: "Изменить пароль" }));

    expect(await screen.findByText("Пароль успешно изменён")).toBeInTheDocument();

    const postCall = calls.find(
      (call) => call.method === "POST" && call.url.endsWith("/api/users/me/password"),
    );
    expect(postCall?.body).toEqual({
      current_password: "oldpassword",
      new_password: "newpassword123",
    });

    expect(screen.getByLabelText("Текущий пароль")).toHaveValue("");
    expect(screen.getByLabelText("Новый пароль")).toHaveValue("");
    expect(screen.getByLabelText("Подтверждение нового пароля")).toHaveValue("");
  });

  it("shows an API error when the current password is incorrect", async () => {
    const { fetchMock } = createFetchMock({
      password: () =>
        jsonResponse({ detail: "Current password is incorrect" }, 400),
    });
    renderProfile(fetchMock);

    await waitForProfileLoaded();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Текущий пароль"), "wrongpassword");
    await user.type(screen.getByLabelText("Новый пароль"), "newpassword123");
    await user.type(
      screen.getByLabelText("Подтверждение нового пароля"),
      "newpassword123",
    );
    await user.click(screen.getByRole("button", { name: "Изменить пароль" }));

    expect(await screen.findByText("Неверный текущий пароль")).toBeInTheDocument();
    expect(screen.getByLabelText("Текущий пароль")).toHaveValue("wrongpassword");
    expect(screen.queryByText("Пароль успешно изменён")).not.toBeInTheDocument();
  });
});
