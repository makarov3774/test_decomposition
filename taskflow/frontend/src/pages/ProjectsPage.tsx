import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  FolderKanban,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react";

import { ApiError, del, get, patch, post } from "../api/client";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { MembersModal } from "../components/MembersModal";
import { Modal } from "../components/Modal";
import { Spinner } from "../components/Spinner";
import { useAuth } from "../context/AuthContext";
import type { Project, ProjectCreate, ProjectUpdate } from "../types";
import "./ProjectsPage.css";

const COLOR_PALETTE = [
  "#6366f1",
  "#8b5cf6",
  "#0ea5e9",
  "#14b8a6",
  "#f59e0b",
  "#ec4899",
];

const DEFAULT_COLOR = COLOR_PALETTE[0];

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function apiError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Недостаточно прав для этого действия";
    if (error.status === 404) return "Проект не найден";
    if (error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function isProjectOwner(project: Project, userId?: string | null): boolean {
  if (project.role === "owner") return true;
  if (project.role === "member") return false;
  return Boolean(userId && project.owner_id === userId);
}

interface Notice {
  type: "success" | "error";
  text: string;
}

export function ProjectsPage() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [membersProject, setMembersProject] = useState<Project | null>(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await get<Project[]>("/projects");
      setProjects(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(apiError(err, "Не удалось загрузить проекты"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  function openCreate() {
    setEditing(null);
    setName("");
    setDescription("");
    setColor(DEFAULT_COLOR);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(project: Project) {
    setEditing(project);
    setName(project.name);
    setDescription(project.description ?? "");
    setColor(project.color || DEFAULT_COLOR);
    setFormError(null);
    setFormOpen(true);
  }

  function closeForm() {
    if (saving) return;
    setFormOpen(false);
    setEditing(null);
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Введите название проекта");
      return;
    }
    if (trimmedName.length > 120) {
      setFormError("Название не должно превышать 120 символов");
      return;
    }
    const payload: ProjectCreate = {
      name: trimmedName,
      description: description.trim() ? description.trim() : null,
      color,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        const updated = await patch<Project>(`/projects/${editing.id}`, payload as ProjectUpdate);
        setProjects((current) =>
          current.map((project) =>
            project.id === editing.id ? { ...project, ...updated } : project,
          ),
        );
        setNotice({ type: "success", text: "Проект обновлён" });
      } else {
        const created = await post<Project>("/projects", payload);
        setProjects((current) => [created, ...current]);
        setNotice({ type: "success", text: "Проект создан" });
      }
      setFormOpen(false);
      setEditing(null);
    } catch (err) {
      setFormError(apiError(err, "Не удалось сохранить проект"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await del(`/projects/${deleteTarget.id}`);
      setProjects((current) =>
        current.filter((project) => project.id !== deleteTarget.id),
      );
      setDeleteTarget(null);
      setNotice({ type: "success", text: "Проект удалён" });
    } catch (err) {
      setDeleteError(apiError(err, "Не удалось удалить проект"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="page projects-page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Проекты</h1>
          <p className="page-subtitle">
            Рабочие пространства, в которых вы участвуете
          </p>
        </div>
        <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
          Новый проект
        </Button>
      </header>

      {notice ? (
        <div
          className={`projects-notice projects-notice-${notice.type}`}
          role={notice.type === "error" ? "alert" : "status"}
        >
          {notice.type === "success" ? (
            <CheckCircle2 size={17} />
          ) : (
            <AlertCircle size={17} />
          )}
          <span className="grow">{notice.text}</span>
          <button
            type="button"
            className="projects-notice-close"
            aria-label="Закрыть уведомление"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="projects-loading" role="status" aria-live="polite">
          <Spinner size={28} label="Загрузка проектов…" />
          <div className="projects-grid" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="project-card project-card-skeleton card">
                <div className="skeleton-line skeleton-line-sm" />
                <div className="skeleton-line" />
                <div className="skeleton-line skeleton-line-md" />
                <div className="skeleton-line skeleton-line-lg" />
              </div>
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="projects-error card" role="alert">
          <div className="projects-error-icon">
            <AlertCircle size={22} />
          </div>
          <div className="grow">
            <h2 className="card-title">Не удалось загрузить проекты</h2>
            <p className="muted">{error}</p>
          </div>
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} />}
            onClick={() => void loadProjects()}
          >
            Повторить
          </Button>
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          title="Пока нет проектов"
          description="Создайте первый проект, чтобы начать планировать задачи и приглашать участников."
          icon={<FolderKanban size={22} />}
          action={
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
            >
              Создать проект
            </Button>
          }
        />
      ) : (
        <div className="projects-grid">
          {projects.map((project) => {
            const owner = isProjectOwner(project, user?.id);
            const accent = project.color || DEFAULT_COLOR;
            return (
              <article
                key={project.id}
                className="project-card card card-interactive"
              >
                <div
                  className="project-card-stripe"
                  style={{
                    background: `linear-gradient(90deg, ${accent}, ${accent}99)`,
                  }}
                  aria-hidden="true"
                />
                <div className="project-card-body">
                  <div className="project-card-head">
                    <div className="project-card-heading">
                      <span
                        className="project-color-dot"
                        style={{ backgroundColor: accent }}
                        aria-hidden="true"
                      />
                      <h2 className="project-card-title">
                        <Link to={`/projects/${project.id}`}>{project.name}</Link>
                      </h2>
                    </div>
                    <span className={`badge project-role-badge project-role-${project.role}`}>
                      {owner ? "Владелец" : "Участник"}
                    </span>
                  </div>

                  <p className="project-card-description">
                    {project.description || "Без описания"}
                  </p>

                  <div className="project-card-stats">
                    <span className="chip">
                      <Users size={14} />
                      Участники: {project.members_count}
                    </span>
                    <span className="chip">
                      <FolderKanban size={14} />
                      Задачи: {project.tasks_count}
                    </span>
                  </div>

                  {project.updated_at ? (
                    <div className="project-card-updated muted text-sm">
                      <CalendarDays size={14} />
                      Обновлён {formatDate(project.updated_at)}
                    </div>
                  ) : null}

                  <div className="project-card-actions">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setMembersProject(project)}
                      icon={<Users size={15} />}
                    >
                      Участники
                    </Button>
                    <Link
                      to={`/projects/${project.id}`}
                      className="btn btn-secondary btn-sm"
                    >
                      Открыть доску
                    </Link>
                    <Link
                      to={`/projects/${project.id}/stats`}
                      className="btn btn-ghost btn-sm"
                    >
                      <BarChart3 size={15} />
                      Статистика
                    </Link>
                    {owner ? (
                      <div className="project-card-owner-actions">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Pencil size={15} />}
                          onClick={() => openEdit(project)}
                        >
                          Изменить
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="project-delete-btn"
                          icon={<Trash2 size={15} />}
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(project);
                          }}
                        >
                          Удалить
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editing ? "Редактировать проект" : "Новый проект"}
        footer={
          <>
            <Button variant="ghost" onClick={closeForm} disabled={saving}>
              Отмена
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="project-form"
              loading={saving}
            >
              {editing ? "Сохранить" : "Создать"}
            </Button>
          </>
        }
      >
        <form id="project-form" className="form" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label className="label" htmlFor="project-name">
              Название
            </label>
            <input
              id="project-name"
              className="input"
              value={name}
              maxLength={120}
              placeholder="Например, Website Redesign"
              onChange={(event) => {
                setName(event.target.value);
                if (formError) setFormError(null);
              }}
              disabled={saving}
              autoFocus
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="project-description">
              Описание
            </label>
            <textarea
              id="project-description"
              className="textarea"
              value={description}
              placeholder="Кратко опишите цель проекта"
              onChange={(event) => setDescription(event.target.value)}
              disabled={saving}
            />
          </div>
          <div className="field">
            <span className="label" id="project-color-label">
              Цвет проекта
            </span>
            <div
              className="color-palette"
              role="radiogroup"
              aria-labelledby="project-color-label"
            >
              {COLOR_PALETTE.map((paletteColor) => (
                <button
                  key={paletteColor}
                  type="button"
                  role="radio"
                  aria-checked={color === paletteColor}
                  aria-label={`Цвет ${paletteColor}`}
                  className={`color-swatch${
                    color === paletteColor ? " selected" : ""
                  }`}
                  style={{ backgroundColor: paletteColor }}
                  onClick={() => setColor(paletteColor)}
                  disabled={saving}
                />
              ))}
            </div>
          </div>
          {formError ? (
            <p className="field-error" role="alert">
              {formError}
            </p>
          ) : null}
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Удалить проект?"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Отмена
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={() => void handleDelete()}
            >
              Удалить проект
            </Button>
          </>
        }
      >
        <p>
          Проект <strong>{deleteTarget?.name}</strong> будет удалён вместе со
          всеми задачами и комментариями. Это действие нельзя отменить.
        </p>
        {deleteError ? (
          <p className="field-error" role="alert">
            {deleteError}
          </p>
        ) : null}
      </Modal>

      <MembersModal
        open={Boolean(membersProject)}
        projectId={membersProject?.id ?? null}
        projectName={membersProject?.name}
        currentUserId={user?.id}
        currentUserRole={membersProject?.role}
        onClose={() => setMembersProject(null)}
        onChanged={() => void loadProjects()}
      />
    </section>
  );
}

export default ProjectsPage;
