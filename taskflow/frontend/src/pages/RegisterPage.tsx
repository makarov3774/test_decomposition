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
  User,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import "./AuthPages.css";

interface RegisterErrors {
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

function describeRegisterError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) {
      return "Пользователь с таким email уже зарегистрирован";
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
  return "Не удалось создать аккаунт. Попробуйте ещё раз.";
}

export function RegisterPage() {
  const { register, user, loading } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      navigate("/", { replace: true });
    }
  }, [loading, user, navigate]);

  function validate(): RegisterErrors {
    const nextErrors: RegisterErrors = {};
    if (!name.trim()) {
      nextErrors.name = "Введите имя";
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      nextErrors.email = "Введите email";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Введите корректный email";
    }

    if (!password) {
      nextErrors.password = "Введите пароль";
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = `Пароль должен содержать минимум ${MIN_PASSWORD_LENGTH} символов`;
    }

    if (!confirmPassword) {
      nextErrors.confirmPassword = "Подтвердите пароль";
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = "Пароли не совпадают";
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
      await register(name.trim(), email.trim(), password);
      navigate("/", { replace: true });
    } catch (error) {
      setFormError(describeRegisterError(error));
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
              Начните работать продуктивнее
            </p>
            <h2 className="auth-brand-title">
              Создайте аккаунт и соберите команду вокруг целей.
            </h2>
            <p className="auth-brand-subtitle">
              Пространство для проектов, задач и комментариев. Приглашайте
              участников и следите за прогрессом в реальном времени.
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
        <section className="auth-card-panel" aria-labelledby="register-title">
          <div className="auth-mobile-brand" aria-hidden="true">
            <span className="auth-brand-mark">TF</span>
            <span className="auth-brand-name">TaskFlow</span>
          </div>

          <header className="auth-header">
            <h1 id="register-title" className="auth-title">
              Регистрация
            </h1>
            <p className="auth-subtitle">
              Создайте аккаунт TaskFlow за пару минут — это бесплатно.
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
              <label className="label" htmlFor="register-name">
                Имя
              </label>
              <div className="auth-input-wrap">
                <User size={18} aria-hidden="true" />
                <input
                  id="register-name"
                  name="name"
                  type="text"
                  className="input auth-input"
                  placeholder="Как вас зовут?"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (errors.name) {
                      setErrors((prev) => ({ ...prev, name: undefined }));
                    }
                  }}
                  disabled={submitting}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? "register-name-error" : undefined}
                  required
                />
              </div>
              {errors.name ? (
                <p id="register-name-error" className="field-error">
                  {errors.name}
                </p>
              ) : null}
            </div>

            <div className="field">
              <label className="label" htmlFor="register-email">
                Email
              </label>
              <div className="auth-input-wrap">
                <Mail size={18} aria-hidden="true" />
                <input
                  id="register-email"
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
                  aria-describedby={errors.email ? "register-email-error" : undefined}
                  required
                />
              </div>
              {errors.email ? (
                <p id="register-email-error" className="field-error">
                  {errors.email}
                </p>
              ) : null}
            </div>

            <div className="field">
              <label className="label" htmlFor="register-password">
                Пароль
              </label>
              <div className="auth-input-wrap has-toggle">
                <Lock size={18} aria-hidden="true" />
                <input
                  id="register-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  className="input auth-input"
                  placeholder="Минимум 8 символов"
                  autoComplete="new-password"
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
                    errors.password
                      ? "register-password-error register-password-hint"
                      : "register-password-hint"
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
                <p id="register-password-error" className="field-error">
                  {errors.password}
                </p>
              ) : null}
              <p id="register-password-hint" className="field-hint">
                Минимум {MIN_PASSWORD_LENGTH} символов
              </p>
            </div>

            <div className="field">
              <label className="label" htmlFor="register-confirm-password">
                Подтверждение пароля
              </label>
              <div className="auth-input-wrap has-toggle">
                <Lock size={18} aria-hidden="true" />
                <input
                  id="register-confirm-password"
                  name="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  className="input auth-input"
                  placeholder="Повторите пароль"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    if (errors.confirmPassword) {
                      setErrors((prev) => ({
                        ...prev,
                        confirmPassword: undefined,
                      }));
                    }
                  }}
                  disabled={submitting}
                  aria-invalid={Boolean(errors.confirmPassword)}
                  aria-describedby={
                    errors.confirmPassword
                      ? "register-confirm-password-error"
                      : undefined
                  }
                  required
                />
                <button
                  type="button"
                  className="auth-toggle"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword
                      ? "Скрыть подтверждение пароля"
                      : "Показать подтверждение пароля"
                  }
                  aria-pressed={showConfirmPassword}
                  disabled={submitting}
                >
                  {showConfirmPassword ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.confirmPassword ? (
                <p id="register-confirm-password-error" className="field-error">
                  {errors.confirmPassword}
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
              <span>Создать аккаунт</span>
              {!submitting ? <ArrowRight size={17} aria-hidden="true" /> : null}
            </button>
          </form>

          <p className="auth-switch">
            Уже есть аккаунт? <Link to="/login">Войти</Link>
          </p>
        </section>
      </main>
    </div>
  );
}
