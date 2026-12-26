import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import App from "../App";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { useTheme } from "../context/ThemeContext";
import { renderWithProviders } from "./utils";

describe("TaskFlow scaffold", () => {
  it("renders login page when unauthenticated", async () => {
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Вход" })).toBeInTheDocument();
  });

  it("redirects protected route to /login when there is no token", async () => {
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<div>Страница входа</div>} />
        <Route
          path="/secret"
          element={
            <ProtectedRoute>
              <div>Секретная страница</div>
            </ProtectedRoute>
          }
        />
      </Routes>,
      { route: "/secret" },
    );

    expect(await screen.findByText("Страница входа")).toBeInTheDocument();
    expect(screen.queryByText("Секретная страница")).not.toBeInTheDocument();
  });

  it("switches data-theme and persists theme in localStorage", async () => {
    function ThemeProbe() {
      const { toggleTheme, resolvedTheme } = useTheme();
      return (
        <button type="button" onClick={toggleTheme}>
          {resolvedTheme}
        </button>
      );
    }

    renderWithProviders(<ThemeProbe />);
    const button = screen.getByRole("button");
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    await userEvent.click(button);
    await waitFor(() => {
      expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    });
    expect(window.localStorage.getItem("taskflow-theme")).toBe("dark");
  });
});
