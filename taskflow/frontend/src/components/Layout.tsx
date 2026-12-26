import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  FolderKanban,
  LogOut,
  Menu,
  Moon,
  Sun,
  Monitor,
  UserRound,
  X,
} from "lucide-react";

import { useAuth } from "../context/AuthContext";
import { useTheme, type Theme } from "../context/ThemeContext";
import { Avatar } from "./Avatar";

const themeOrder: Theme[] = ["light", "dark", "system"];
const themeLabels: Record<Theme, string> = {
  light: "Светлая",
  dark: "Тёмная",
  system: "Системная",
};

export function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout } = useAuth();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const navigate = useNavigate();

  const cycleTheme = () => {
    const next = themeOrder[(themeOrder.indexOf(theme) + 1) % themeOrder.length];
    setTheme(next);
  };

  const ThemeIcon = theme === "system" ? Monitor : resolvedTheme === "dark" ? Moon : Sun;

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `nav-link${isActive ? " active" : ""}`;

  return (
    <div className="app-shell">
      <aside className={`sidebar${mobileOpen ? " open" : ""}`}>
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">
            TF
          </span>
          <span className="brand-name">TaskFlow</span>
          <button
            type="button"
            className="btn btn-ghost icon-btn sidebar-close"
            aria-label="Закрыть меню"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Основная навигация">
          <NavLink to="/" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
            <FolderKanban size={18} />
            <span>Проекты</span>
          </NavLink>
          <NavLink
            to="/profile"
            className={navLinkClass}
            onClick={() => setMobileOpen(false)}
          >
            <UserRound size={18} />
            <span>Профиль</span>
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="nav-link theme-toggle"
            onClick={cycleTheme}
            title={`Тема: ${themeLabels[theme]}`}
          >
            <ThemeIcon size={18} />
            <span>Тема: {themeLabels[theme]}</span>
          </button>
          {user ? (
            <div className="sidebar-user">
              <Avatar name={user.name} src={user.avatar_url} size={34} />
              <div className="sidebar-user-info">
                <span className="sidebar-user-name">{user.name}</span>
                <span className="sidebar-user-email">{user.email}</span>
              </div>
            </div>
          ) : null}
          <button type="button" className="nav-link nav-link-danger" onClick={handleLogout}>
            <LogOut size={18} />
            <span>Выйти</span>
          </button>
        </div>
      </aside>

      {mobileOpen ? (
        <div
          className="sidebar-backdrop"
          role="presentation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <div className="app-main">
        <header className="mobile-header">
          <button
            type="button"
            className="btn btn-ghost icon-btn"
            aria-label="Открыть меню"
            onClick={() => setMobileOpen(true)}
          >
            <Menu size={20} />
          </button>
          <span className="brand-name">TaskFlow</span>
        </header>
        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
