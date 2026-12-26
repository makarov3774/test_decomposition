import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  KeyRound,
  Save,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import { ApiError, patch, post } from "../api/client";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { Spinner } from "../components/Spinner";
import { useAuth } from "../context/AuthContext";
import type { User, UserUpdate } from "../types";
import "./ProfilePage.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ProfileFormState {
  name: string;
  email: string;
  bio: string;
  avatar_url: string;
}

interface ProfileFormErrors {
  name?: string;
  email?: string;
}

interface PasswordFormState {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

interface PasswordFormErrors {
  current_password?: string;
  new_password?: string;
  confirm_password?: string;
}

const EMPTY_PASSWORD_FORM: PasswordFormState = {
  current_password: "",
  new_password: "",
  confirm_password: "",
};

function formFromUser(user: User): ProfileFormState {
  return {
    name: user.name ?? "",
    email: user.email ?? "",
    bio: user.bio ?? "",
    avatar_url: user.avatar_url ?? "",
  };
}

const RU_MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

function formatRegistrationDate(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getDate()} ${RU_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function profileErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return "Этот email уже занят другим пользователем";
    if (error.status === 401) return "Сессия истекла. Войдите снова";
    if (error.status === 422) return "Проверьте корректность введённых данных";
    if (typeof error.detail === "string" && error.detail.length > 0) return error.detail;
    return error.message;
  }
  return "Не удалось сохранить изменения. Попробуйте ещё раз";
}

function passwordErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const detail = typeof error.detail === "string" ? error.detail : "";
    if (error.status === 400 || /current password/i.test(detail)) {
      return "Неверный текущий пароль";
    }
    if (error.status === 401) return "Сессия истекла. Войдите снова";
    if (error.status === 422) {
      return "Пароль должен содержать минимум 8 символов";
    }
    if (detail.length > 0) return detail;
    return error.message;
  }
  return "Не удалось изменить пароль. Попробуйте ещё раз";
}

export function ProfilePage() {
  const { user, loading, updateUser } = useAuth();

  const [profileForm, setProfileForm] = useState<ProfileFormState>(() =>
    user ? formFromUser(user) : { name: "", email: "", bio: "", avatar_url: "" },
  );
  const [profileErrors, setProfileErrors] = useState<ProfileFormErrors>({});
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [passwordForm, setPasswordForm] = useState<PasswordFormState>(EMPTY_PASSWORD_FORM);
  const [passwordErrors, setPasswordErrors] = useState<PasswordFormErrors>({});
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setProfileForm(formFromUser(user));
    }
  }, [user]);

  const handleProfileChange = (
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { name, value } = event.target;
    setProfileForm((previous) => ({ ...previous, [name]: value }));
    setProfileErrors((previous) => ({ ...previous, [name]: undefined }));
  };

  const handleProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || savingProfile) return;

    const trimmedName = profileForm.name.trim();
    const trimmedEmail = profileForm.email.trim();
    const nextErrors: ProfileFormErrors = {};

    if (!trimmedName) {
      nextErrors.name = "Введите имя";
    } else if (trimmedName.length > 120) {
      nextErrors.name = "Имя не должно превышать 120 символов";
    }

    if (!trimmedEmail) {
      nextErrors.email = "Введите email";
    } else if (!EMAIL_RE.test(trimmedEmail)) {
      nextErrors.email = "Введите корректный email";
    }

    setProfileErrors(nextErrors);
    setProfileSuccess(null);
    setProfileError(null);
    if (Object.keys(nextErrors).length > 0) return;

    const trimmedBio = profileForm.bio.trim();
    const trimmedAvatar = profileForm.avatar_url.trim();
    const payload: UserUpdate = {
      name: trimmedName,
      email: trimmedEmail,
      bio: trimmedBio.length > 0 ? trimmedBio : null,
      avatar_url: trimmedAvatar.length > 0 ? trimmedAvatar : null,
    };

    setSavingProfile(true);
    try {
      const updatedUser = await patch<User>("/users/me", payload);
      updateUser(updatedUser);
      setProfileForm(formFromUser(updatedUser));
      setProfileSuccess("Профиль успешно обновлён");
    } catch (error) {
      setProfileError(profileErrorMessage(error));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setPasswordForm((previous) => ({ ...previous, [name]: value }));
    setPasswordErrors((previous) => ({ ...previous, [name]: undefined }));
  };

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingPassword) return;

    const nextErrors: PasswordFormErrors = {};
    if (!passwordForm.current_password) {
      nextErrors.current_password = "Введите текущий пароль";
    }
    if (!passwordForm.new_password) {
      nextErrors.new_password = "Введите новый пароль";
    } else if (passwordForm.new_password.length < 8) {
      nextErrors.new_password = "Пароль должен содержать минимум 8 символов";
    }
    if (!passwordForm.confirm_password) {
      nextErrors.confirm_password = "Подтвердите новый пароль";
    } else if (passwordForm.confirm_password !== passwordForm.new_password) {
      nextErrors.confirm_password = "Пароли не совпадают";
    }

    setPasswordErrors(nextErrors);
    setPasswordSuccess(null);
    setPasswordError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSavingPassword(true);
    try {
      await post<void>("/users/me/password", {
        current_password: passwordForm.current_password,
        new_password: passwordForm.new_password,
      });
      setPasswordForm(EMPTY_PASSWORD_FORM);
      setPasswordSuccess("Пароль успешно изменён");
    } catch (error) {
      setPasswordError(passwordErrorMessage(error));
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) {
    return (
      <section className="page profile-page">
        <header className="profile-page-header">
          <h1 className="page-title">Профиль</h1>
          <p className="page-subtitle">
            Управляйте личными данными и безопасностью аккаунта.
          </p>
        </header>
        <div className="card profile-loading">
          {loading ? (
            <>
              <Spinner size={28} label="Загрузка" />
              <p className="profile-loading-text">Загрузка профиля…</p>
            </>
          ) : (
            <p className="profile-loading-text">Не удалось загрузить данные профиля.</p>
          )}
        </div>
      </section>
    );
  }

  const registrationDate = formatRegistrationDate(user.created_at);

  return (
    <section className="page profile-page">
      <header className="profile-page-header">
        <h1 className="page-title">Профиль</h1>
        <p className="page-subtitle">
          Управляйте личными данными и безопасностью аккаунта.
        </p>
      </header>

      <section className="card profile-hero" aria-label="Шапка профиля">
        <div className="profile-hero-banner" aria-hidden="true" />
        <div className="profile-hero-content">
          <div className="profile-avatar-wrap">
            <Avatar name={user.name} src={user.avatar_url} size={96} />
          </div>
          <div className="profile-hero-info">
            <div className="profile-hero-top">
              <div className="profile-hero-titles">
                <h2 className="profile-name">{user.name}</h2>
                <p className="profile-email">{user.email}</p>
              </div>
              <span className="profile-chip">
                <ShieldCheck size={14} aria-hidden="true" />
                Аккаунт TaskFlow
              </span>
            </div>
            <p className={`profile-bio${user.bio ? "" : " profile-bio-empty"}`}>
              {user.bio || "Пока без описания — расскажите о себе в настройках."}
            </p>
            {registrationDate ? (
              <div className="profile-meta">
                <span className="profile-meta-item">
                  <CalendarDays size={15} aria-hidden="true" />
                  Дата регистрации:{" "}
                  <time dateTime={user.created_at}>{registrationDate}</time>
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className="profile-grid">
        <section className="card profile-section" aria-labelledby="profile-edit-title">
          <div className="profile-section-header">
            <span className="profile-section-icon" aria-hidden="true">
              <UserRound size={18} />
            </span>
            <div>
              <h2 className="card-title" id="profile-edit-title">
                Личные данные
              </h2>
              <p className="card-subtitle">
                Обновите имя, email, описание и ссылку на аватар.
              </p>
            </div>
          </div>

          {profileSuccess ? (
            <div className="profile-alert profile-alert-success" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{profileSuccess}</span>
            </div>
          ) : null}
          {profileError ? (
            <div className="profile-alert profile-alert-danger" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{profileError}</span>
            </div>
          ) : null}

          <form className="profile-form" onSubmit={handleProfileSubmit} noValidate>
            <div className="profile-form-row">
              <div className="field">
                <label className="label" htmlFor="profile-name">
                  Имя
                </label>
                <input
                  id="profile-name"
                  name="name"
                  className={`input${profileErrors.name ? " input-invalid" : ""}`}
                  value={profileForm.name}
                  onChange={handleProfileChange}
                  autoComplete="name"
                  maxLength={120}
                  aria-invalid={Boolean(profileErrors.name)}
                  aria-describedby={profileErrors.name ? "profile-name-error" : undefined}
                />
                {profileErrors.name ? (
                  <span className="field-error" id="profile-name-error">
                    {profileErrors.name}
                  </span>
                ) : null}
              </div>

              <div className="field">
                <label className="label" htmlFor="profile-email">
                  Email
                </label>
                <input
                  id="profile-email"
                  name="email"
                  type="email"
                  className={`input${profileErrors.email ? " input-invalid" : ""}`}
                  value={profileForm.email}
                  onChange={handleProfileChange}
                  autoComplete="email"
                  aria-invalid={Boolean(profileErrors.email)}
                  aria-describedby={profileErrors.email ? "profile-email-error" : undefined}
                />
                {profileErrors.email ? (
                  <span className="field-error" id="profile-email-error">
                    {profileErrors.email}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="field">
              <label className="label" htmlFor="profile-bio">
                О себе
              </label>
              <textarea
                id="profile-bio"
                name="bio"
                className="textarea"
                value={profileForm.bio}
                onChange={handleProfileChange}
                placeholder="Коротко расскажите о себе и своей роли в команде"
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="profile-avatar">
                URL аватара
              </label>
              <input
                id="profile-avatar"
                name="avatar_url"
                className="input"
                value={profileForm.avatar_url}
                onChange={handleProfileChange}
                placeholder="https://example.com/avatar.png"
                autoComplete="url"
              />
              <span className="field-hint">
                Необязательно. Ссылка на изображение для вашего профиля.
              </span>
            </div>

            <div className="profile-form-actions">
              <Button
                type="submit"
                loading={savingProfile}
                icon={<Save size={16} aria-hidden="true" />}
              >
                Сохранить изменения
              </Button>
            </div>
          </form>
        </section>

        <section
          className="card profile-section profile-password-section"
          aria-labelledby="profile-password-title"
        >
          <div className="profile-section-header">
            <span className="profile-section-icon profile-section-icon-violet" aria-hidden="true">
              <KeyRound size={18} />
            </span>
            <div>
              <h2 className="card-title" id="profile-password-title">
                Смена пароля
              </h2>
              <p className="card-subtitle">
                Используйте пароль длиной не менее 8 символов.
              </p>
            </div>
          </div>

          {passwordSuccess ? (
            <div className="profile-alert profile-alert-success" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{passwordSuccess}</span>
            </div>
          ) : null}
          {passwordError ? (
            <div className="profile-alert profile-alert-danger" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{passwordError}</span>
            </div>
          ) : null}

          <form className="profile-form" onSubmit={handlePasswordSubmit} noValidate>
            <div className="field">
              <label className="label" htmlFor="password-current">
                Текущий пароль
              </label>
              <input
                id="password-current"
                name="current_password"
                type="password"
                className={`input${passwordErrors.current_password ? " input-invalid" : ""}`}
                value={passwordForm.current_password}
                onChange={handlePasswordChange}
                autoComplete="current-password"
                aria-invalid={Boolean(passwordErrors.current_password)}
                aria-describedby={
                  passwordErrors.current_password ? "password-current-error" : undefined
                }
              />
              {passwordErrors.current_password ? (
                <span className="field-error" id="password-current-error">
                  {passwordErrors.current_password}
                </span>
              ) : null}
            </div>

            <div className="field">
              <label className="label" htmlFor="password-new">
                Новый пароль
              </label>
              <input
                id="password-new"
                name="new_password"
                type="password"
                className={`input${passwordErrors.new_password ? " input-invalid" : ""}`}
                value={passwordForm.new_password}
                onChange={handlePasswordChange}
                autoComplete="new-password"
                aria-invalid={Boolean(passwordErrors.new_password)}
                aria-describedby={
                  passwordErrors.new_password
                    ? "password-new-error"
                    : "password-new-hint"
                }
              />
              {passwordErrors.new_password ? (
                <span className="field-error" id="password-new-error">
                  {passwordErrors.new_password}
                </span>
              ) : (
                <span className="field-hint" id="password-new-hint">
                  Минимум 8 символов
                </span>
              )}
            </div>

            <div className="field">
              <label className="label" htmlFor="password-confirm">
                Подтверждение нового пароля
              </label>
              <input
                id="password-confirm"
                name="confirm_password"
                type="password"
                className={`input${passwordErrors.confirm_password ? " input-invalid" : ""}`}
                value={passwordForm.confirm_password}
                onChange={handlePasswordChange}
                autoComplete="new-password"
                aria-invalid={Boolean(passwordErrors.confirm_password)}
                aria-describedby={
                  passwordErrors.confirm_password
                    ? "password-confirm-error"
                    : undefined
                }
              />
              {passwordErrors.confirm_password ? (
                <span className="field-error" id="password-confirm-error">
                  {passwordErrors.confirm_password}
                </span>
              ) : null}
            </div>

            <div className="profile-form-actions">
              <Button
                type="submit"
                variant="secondary"
                loading={savingPassword}
                icon={<KeyRound size={16} aria-hidden="true" />}
              >
                Изменить пароль
              </Button>
            </div>
          </form>
        </section>
      </div>
    </section>
  );
}
