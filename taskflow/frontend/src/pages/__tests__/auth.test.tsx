import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { TOKEN_KEY } from "../../api/client";
import { AuthProvider } from "../../context/AuthContext";
import { ThemeProvider } from "../../context/ThemeContext";
import { renderWithProviders } from "../../test/utils";
import type { User } from "../../types";
import { LoginPage } from "../LoginPage";
import { RegisterPage } from "../RegisterPage";

const testUser: User = {
  id: "user-1",
  email: "alice@example.com",
  name: "Alice",
  avatar_url: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function authResponse(token = "test-token") {
  return {
    access_token: token,
    token_type: "bearer",
    user: testUser,
  };
}

function AuthRoutes({ initial = "login" }: { initial?: "login" | "register" }) {
  return (
    <Routes>
      {initial === "login" ? (
        <Route path="/login" element={<LoginPage />} />
      ) : (
        <Route path="/register" element={<RegisterPage />} />
      )}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/" element={<div>Главная страница</div>} />
      <Route path="/projects/42" element={<div>Проект 42</div>} />
    </Routes>
  );
}

describe("LoginPage", () => {
  it("renders the login form with accessible fields and navigation link", () => {
    renderWithProviders(<AuthRoutes initial="login" />, { route: "/login" });

    expect(
      screen.getByRole("heading", { name: "Вход" }),
    ).toBeInTheDocument();

    const email = screen.getByLabelText("Email");
    expect(email).toHaveAttribute("type", "email");
    expect(email).toHaveAttribute("autocomplete", "email");

    const password = screen.getByLabelText("Пароль");
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveAttribute("autocomplete", "current-password");

    expect(screen.getByRole("button", { name: "Войти" })).toHaveAttribute(
      "type",
      "submit",
    );
    expect(
      screen.getByRole("link", { name: "Зарегистрироваться" }),
    ).toHaveAttribute("href", "/register");
  });

  it("shows validation errors for empty fields and does not call the API", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    renderWithProviders(<AuthRoutes initial="login" />, {
      route: "/login",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(screen.getByText("Введите email")).toBeInTheDocument();
    expect(screen.getByText("Введите пароль")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("Пароль")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates email format", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    renderWithProviders(<AuthRoutes initial="login" />, {
      route: "/login",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(screen.getByText("Введите корректный email")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("toggles password visibility", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuthRoutes initial="login" />, { route: "/login" });

    const password = screen.getByLabelText("Пароль");
    expect(password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Показать пароль" }));
    expect(password).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: "Скрыть пароль" }));
    expect(password).toHaveAttribute("type", "password");
  });

  it("logs in, stores the token and redirects to the home page", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/api/auth/login")) {
          expect(init?.method).toBe("POST");
          expect(JSON.parse(String(init?.body))).toEqual({
            email: "alice@example.com",
            password: "password123",
          });
          return jsonResponse(authResponse("login-token"));
        }
        return jsonResponse({ detail: "Not found" }, 404);
      },
    );

    renderWithProviders(<AuthRoutes initial="login" />, {
      route: "/login",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByText("Главная страница")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe("login-token");
  });

  it("redirects back to location.state.from after a successful login", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => jsonResponse(authResponse()));
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/login", state: { from: "/projects/42" } }]}
      >
        <ThemeProvider>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/projects/42" element={<div>Проект 42</div>} />
              <Route path="/" element={<div>Главная страница</div>} />
            </Routes>
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByText("Проект 42")).toBeInTheDocument();
  });

  it("disables the submit button while the request is in flight", async () => {
    const user = userEvent.setup();
    let resolveRequest: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    renderWithProviders(<AuthRoutes initial="login" />, {
      route: "/login",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    const submit = screen.getByRole("button", { name: "Войти" });
    await user.click(submit);

    await waitFor(() => {
      expect(submit).toBeDisabled();
      expect(submit).toHaveAttribute("aria-busy", "true");
    });

    resolveRequest?.(jsonResponse(authResponse()));
    expect(await screen.findByText("Главная страница")).toBeInTheDocument();
  });

  it("shows a clear message when the server rejects credentials", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () =>
      jsonResponse({ detail: "Invalid email or password" }, 401),
    );

    renderWithProviders(<AuthRoutes initial="login" />, {
      route: "/login",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Неверный email или пароль");
    expect(screen.queryByText("Главная страница")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Войти" })).toBeEnabled();
  });

  it("redirects an already authenticated user to the home page", async () => {
    renderWithProviders(<AuthRoutes initial="login" />, {
      route: "/login",
      token: "existing-token",
      user: testUser,
    });

    expect(await screen.findByText("Главная страница")).toBeInTheDocument();
  });
});

describe("RegisterPage", () => {
  it("renders the registration form with password hint and login link", () => {
    renderWithProviders(<AuthRoutes initial="register" />, {
      route: "/register",
    });

    expect(
      screen.getByRole("heading", { name: "Регистрация" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Имя")).toHaveAttribute("autocomplete", "name");
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Пароль")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Пароль")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByLabelText("Подтверждение пароля")).toHaveAttribute(
      "type",
      "password",
    );
    expect(screen.getByText("Минимум 8 символов")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Создать аккаунт" })).toHaveAttribute(
      "type",
      "submit",
    );
    expect(screen.getByRole("link", { name: "Войти" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("shows validation errors for empty fields", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    renderWithProviders(<AuthRoutes initial="register" />, {
      route: "/register",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.click(screen.getByRole("button", { name: "Создать аккаунт" }));

    expect(screen.getByText("Введите имя")).toBeInTheDocument();
    expect(screen.getByText("Введите email")).toBeInTheDocument();
    expect(screen.getByText("Введите пароль")).toBeInTheDocument();
    expect(screen.getByText("Подтвердите пароль")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates password length and confirmation match", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    renderWithProviders(<AuthRoutes initial="register" />, {
      route: "/register",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Имя"), "Alice");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "short");
    await user.type(screen.getByLabelText("Подтверждение пароля"), "short");
    await user.click(screen.getByRole("button", { name: "Создать аккаунт" }));

    expect(
      screen.getByText("Пароль должен содержать минимум 8 символов"),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    const password = screen.getByLabelText("Пароль");
    const confirmation = screen.getByLabelText("Подтверждение пароля");
    await user.clear(password);
    await user.type(password, "password123");
    await user.clear(confirmation);
    await user.type(confirmation, "password124");
    await user.click(screen.getByRole("button", { name: "Создать аккаунт" }));

    expect(screen.getByText("Пароли не совпадают")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("toggles password visibility on both password fields", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AuthRoutes initial="register" />, {
      route: "/register",
    });

    const password = screen.getByLabelText("Пароль");
    const confirmation = screen.getByLabelText("Подтверждение пароля");

    await user.click(screen.getByRole("button", { name: "Показать пароль" }));
    expect(password).toHaveAttribute("type", "text");
    expect(confirmation).toHaveAttribute("type", "password");

    await user.click(
      screen.getByRole("button", { name: "Показать подтверждение пароля" }),
    );
    expect(confirmation).toHaveAttribute("type", "text");
  });

  it("registers a user, stores the token and redirects to the home page", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.endsWith("/api/auth/register")) {
          expect(init?.method).toBe("POST");
          expect(JSON.parse(String(init?.body))).toEqual({
            name: "Alice",
            email: "alice@example.com",
            password: "password123",
          });
          return jsonResponse(authResponse("register-token"), 201);
        }
        return jsonResponse({ detail: "Not found" }, 404);
      },
    );

    renderWithProviders(<AuthRoutes initial="register" />, {
      route: "/register",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Имя"), "Alice");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.type(
      screen.getByLabelText("Подтверждение пароля"),
      "password123",
    );
    await user.click(screen.getByRole("button", { name: "Создать аккаунт" }));

    expect(await screen.findByText("Главная страница")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe("register-token");
  });

  it("shows a clear message when the email is already registered", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () =>
      jsonResponse({ detail: "Email already registered" }, 409),
    );

    renderWithProviders(<AuthRoutes initial="register" />, {
      route: "/register",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Имя"), "Alice");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.type(
      screen.getByLabelText("Подтверждение пароля"),
      "password123",
    );
    await user.click(screen.getByRole("button", { name: "Создать аккаунт" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Пользователь с таким email уже зарегистрирован",
    );
    expect(screen.queryByText("Главная страница")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Создать аккаунт" })).toBeEnabled();
  });

  it("handles 422 validation errors from the server", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          detail: [
            {
              type: "string_too_short",
              loc: ["body", "password"],
              msg: "String should have at least 8 characters",
              input: "short",
            },
          ],
        },
        422,
      ),
    );

    renderWithProviders(<AuthRoutes initial="register" />, {
      route: "/register",
      mockFetch: fetchMock as unknown as typeof fetch,
    });

    await user.type(screen.getByLabelText("Имя"), "Alice");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.type(
      screen.getByLabelText("Подтверждение пароля"),
      "password123",
    );
    await user.click(screen.getByRole("button", { name: "Создать аккаунт" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Проверьте правильность введённых данных",
    );
  });
});
