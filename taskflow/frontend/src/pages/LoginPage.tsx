import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  BarChart3,
  Check,
  Eye,
  EyeOff,
  LayoutDashboard,
  Lock,
  Mail,
  Sparkles,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import "./AuthPages.css";

interface LoginErrors {
  email?: string;
  password?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function describeLoginError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 400) {
      return "Неверный email или пароль";
    }
    if (error.status === 422) {
      return "Проверьте правильность введённых данных";
    }
    if (error.status >= 500) {
      return "Сервер временно недоступен. Попробуйте позже.";
    }
  }
  if (error instanceof TypeError) {
    return "Не удалось подключиться к серверу. Проверьте соединение.";
  }
  return "Не удалось войти. Попробуйте ещё раз.";
}

export function LoginPage() {
  const { login, user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const state = location.state as { from?: unknown } | null;
  const redirectTo =
    typeof state?.from === "string" &&
    state.from.startsWith("/") &&
    !state.from.startsWith("//")
      ? state.from
      : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      navigate(redirectTo, { replace: true });
    }
  }, [loading, user, navigate, redirectTo]);

  function validate(): LoginErrors {
    const nextErrors: LoginErrors = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      nextErrors.email = "Введите email";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Введите корректный email";
    }
    if (!password) {
      nextErrors.password = "Введите пароль";
    }
    return nextErrors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validate();
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setFormError(describeLoginError(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-screen">
      <aside className="auth-brand" aria-label="О TaskFlow">
        <div className="auth-brand-top">
          <div className="auth-brand-logo">
            <span className="auth-brand-mark">TF</span>
            <span className="auth-brand-name">TaskFlow</span>
          </div>

          <div className="auth-brand-copy">
            <p className="auth-brand-eyebrow">
              <Sparkles size={14} aria-hidden="true" />
              Управление задачами без хаоса
            </p>
            <h2 className="auth-brand-title">
              Проекты, задачи и команда — в одном месте.
            </h2>
            <p className="auth-brand-subtitle">
              Планируйте спринты, отслеживайте прогресс и держите все дела под
              контролем — от идеи до готового результата.
            </p>
          </div>
        </div>

        <ul className="auth-features">
          <li className="auth-feature">
            <span className="auth-feature-icon">
              <LayoutDashboard size={17} aria-hidden="true" />
            </span>
            Канбан-доска, приоритеты и дедлайны
          </li>
          <li className="auth-feature">
            <span className="auth-feature-icon">
              <Check size={17} aria-hidden="true" />
            </span>
            Общие проекты и прозрачные роли
          </li>
          <li className="auth-feature">
            <span className="auth-feature-icon">
              <BarChart3 size={17} aria-hidden="true" />
            </span>
            Наглядная статистика и прогресс команды
          </li>
        </ul>
      </aside>

      <main className="auth-panel">
        <section className="auth-card-panel" aria-labelledby="login-title">
          <div className="auth-mobile-brand" aria-hidden="true">
            <span className="auth-brand-mark">TF</span>
            <span className="auth-brand-name">TaskFlow</span>
          </div>

          <header className="auth-header">
            <h1 id="login-title" className="auth-title">
              Вход
            </h1>
            <p className="auth-subtitle">
              Войдите в свой аккаунт, чтобы продолжить работу с проектами.
            </p>
          </header>

          {formError ? (
            <div className="auth-alert" role="alert">
              <Lock size={16} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label className="label" htmlFor="login-email">
                Email
              </label>
              <div className="auth-input-wrap">
                <Mail size={18} aria-hidden="true" />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  className="input auth-input"
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (errors.email) {
                      setErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  disabled={submitting}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? "login-email-error" : undefined}
                  required
                />
              </div>
              {errors.email ? (
                <p id="login-email-error" className="field-error">
                  {errors.email}
                </p>
              ) : null}
            </div>

            <div className="field">
              <label className="label" htmlFor="login-password">
                Пароль
              </label>
              <div className="auth-input-wrap has-toggle">
                <Lock size={18} aria-hidden="true" />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  className="input auth-input"
                  placeholder="Введите пароль"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (errors.password) {
                      setErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  disabled={submitting}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    errors.password ? "login-password-error" : undefined
                  }
                  required
                />
                <button
                  type="button"
                  className="auth-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                  aria-pressed={showPassword}
                  disabled={submitting}
                >
                  {showPassword ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password ? (
                <p id="login-password-error" className="field-error">
                  {errors.password}
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-lg btn-block auth-submit"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? (
                <span className="auth-btn-spinner" aria-hidden="true" />
              ) : null}
              <span>Войти</span>
              {!submitting ? <ArrowRight size={17} aria-hidden="true" /> : null}
            </button>
          </form>

          <p className="auth-switch">
            Нет аккаунта? <Link to="/register">Зарегистрироваться</Link>
          </p>
        </section>
      </main>
    </div>
  );
}
