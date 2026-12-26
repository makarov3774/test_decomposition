import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  FolderKanban,
  ListTodo,
  RefreshCw,
  UserX,
  Users,
} from "lucide-react";

import { ApiError, api } from "../api/client";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { PRIORITY_LABELS } from "../components/PriorityBadge";
import { Spinner } from "../components/Spinner";
import { STATUS_LABELS } from "../components/StatusBadge";
import type { ProjectDetail, Stats, TaskPriority, TaskStatus } from "../types";
import "./StatsPage.css";

const STATUS_ORDER: TaskStatus[] = ["todo", "in_progress", "done"];
const PRIORITY_ORDER: TaskPriority[] = ["low", "medium", "high", "urgent"];

const STATUS_COLORS: Record<TaskStatus, string> = {
  todo: "var(--color-text-muted)",
  in_progress: "var(--color-accent)",
  done: "var(--color-success)",
};

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  low: "var(--color-info)",
  medium: "var(--color-accent)",
  high: "var(--color-warning)",
  urgent: "var(--color-danger)",
};

const DONUT_RADIUS = 54;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

type LoadStatus = "loading" | "ready" | "error";

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function formatRate(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

function sharePercent(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((count / total) * 100);
}

export function StatsPage() {
  const { projectId } = useParams<{ projectId: string }>();

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>("loading");
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    if (!projectId) {
      setProject(null);
      setStats(null);
      setErrorStatus(404);
      setErrorMessage("Project not found");
      setLoadStatus("error");
      return;
    }

    setLoadStatus("loading");
    setErrorStatus(null);
    setErrorMessage("");

    const load = async () => {
      try {
        const [projectData, statsData] = await Promise.all([
          api<ProjectDetail>(`/projects/${projectId}`),
          api<Stats>(`/projects/${projectId}/stats`),
        ]);
        if (cancelled) return;
        setProject(projectData);
        setStats(statsData);
        setLoadStatus("ready");
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError) {
          setErrorStatus(error.status);
          setErrorMessage(
            typeof error.detail === "string" && error.detail.length > 0
              ? error.detail
              : error.message,
          );
        } else {
          setErrorStatus(null);
          setErrorMessage("Не удалось загрузить статистику проекта");
        }
        setLoadStatus("error");
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [projectId, reloadKey]);

  if (loadStatus === "loading") {
    return (
      <section className="page stats-page">
        <div className="card stats-state-card">
          <Spinner size={30} label="Загрузка" />
          <p className="stats-state-text">Загрузка статистики…</p>
        </div>
      </section>
    );
  }

  if (loadStatus === "error" || !project || !stats) {
    const title =
      errorStatus === 403
        ? "Нет доступа к проекту"
        : errorStatus === 404
          ? "Проект не найден"
          : "Не удалось загрузить статистику";
    const description =
      errorStatus === 403
        ? "У вас нет прав на просмотр статистики этого проекта. Возможно, вы не являетесь его участником."
        : errorStatus === 404
          ? "Возможно, проект был удалён или ссылка на него неверна."
          : errorMessage || "Попробуйте обновить страницу чуть позже.";

    return (
      <section className="page stats-page">
        <div className="card stats-state-card stats-error-card" role="alert">
          <span className="stats-state-icon" aria-hidden="true">
            <AlertTriangle size={26} />
          </span>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle stats-error-description">{description}</p>
          <div className="stats-error-actions">
            {errorStatus !== 404 && projectId ? (
              <Button
                variant="secondary"
                icon={<RefreshCw size={16} aria-hidden="true" />}
                onClick={() => setReloadKey((value) => value + 1)}
              >
                Повторить
              </Button>
            ) : null}
            <Link to="/" className="btn btn-secondary">
              К проектам
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const totalTasks = stats.total_tasks;
  const isEmpty = totalTasks === 0;
  const doneCount = stats.by_status.done ?? 0;
  const completionRate = clampPercent(stats.completion_rate);
  const completionLabel = formatRate(stats.completion_rate);

  let accumulatedLength = 0;
  const donutSegments = STATUS_ORDER.map((statusKey) => {
    const value = stats.by_status[statusKey] ?? 0;
    const fraction = totalTasks > 0 ? value / totalTasks : 0;
    const length = fraction * DONUT_CIRCUMFERENCE;
    const segment = {
      key: statusKey,
      value,
      length,
      offset: accumulatedLength,
    };
    accumulatedLength += length;
    return segment;
  });

  return (
    <section className="page stats-page">
      <header className="stats-header">
        <div className="stats-header-main">
          <span className="stats-header-icon" aria-hidden="true">
            <BarChart3 size={22} />
          </span>
          <div className="stats-header-titles">
            <span className="stats-eyebrow">Статистика проекта</span>
            <h1 className="page-title">{project.name}</h1>
            {project.description ? (
              <p className="page-subtitle">{project.description}</p>
            ) : null}
          </div>
        </div>
        <div className="stats-header-actions">
          <Link to={`/projects/${project.id}`} className="btn btn-secondary">
            <ArrowLeft size={16} aria-hidden="true" />
            Назад к доске
          </Link>
          <Link to="/" className="btn btn-ghost">
            <FolderKanban size={16} aria-hidden="true" />
            К проектам
          </Link>
        </div>
      </header>

      <div className="stats-kpi-grid">
        <article className="card stats-kpi-card" data-testid="kpi-total">
          <span className="stats-kpi-icon" aria-hidden="true">
            <ListTodo size={18} />
          </span>
          <div className="stats-kpi-body">
            <span className="stats-kpi-label">Всего задач</span>
            <strong className="stats-kpi-value">{totalTasks}</strong>
            <span className="stats-kpi-hint">В проекте</span>
          </div>
        </article>

        <article className="card stats-kpi-card" data-testid="kpi-done">
          <span className="stats-kpi-icon stats-kpi-icon-success" aria-hidden="true">
            <CheckCircle2 size={18} />
          </span>
          <div className="stats-kpi-body">
            <span className="stats-kpi-label">Выполнено</span>
            <strong className="stats-kpi-value">{completionLabel}</strong>
            <span className="stats-kpi-hint">
              Готово задач: {doneCount} из {totalTasks}
            </span>
          </div>
        </article>

        <article className="card stats-kpi-card" data-testid="kpi-overdue">
          <span className="stats-kpi-icon stats-kpi-icon-danger" aria-hidden="true">
            <AlertTriangle size={18} />
          </span>
          <div className="stats-kpi-body">
            <span className="stats-kpi-label">Просрочено</span>
            <strong className="stats-kpi-value">{stats.overdue_count}</strong>
            <span className="stats-kpi-hint">Срок истёк</span>
          </div>
        </article>

        <article className="card stats-kpi-card" data-testid="kpi-unassigned">
          <span className="stats-kpi-icon stats-kpi-icon-warning" aria-hidden="true">
            <UserX size={18} />
          </span>
          <div className="stats-kpi-body">
            <span className="stats-kpi-label">Без исполнителя</span>
            <strong className="stats-kpi-value">{stats.unassigned_count}</strong>
            <span className="stats-kpi-hint">Не назначены</span>
          </div>
        </article>

        <article
          className="card stats-kpi-card stats-kpi-card-wide"
          data-testid="kpi-due-soon"
        >
          <span className="stats-kpi-icon stats-kpi-icon-info" aria-hidden="true">
            <Clock size={18} />
          </span>
          <div className="stats-kpi-body">
            <span className="stats-kpi-label">Скоро дедлайн</span>
            <strong className="stats-kpi-value">{stats.due_soon_count}</strong>
          </div>
          <span className="stats-kpi-hint stats-kpi-wide-hint">
            Дедлайн в ближайшие 7 дней
          </span>
        </article>
      </div>

      <section className="card stats-progress-card" aria-labelledby="stats-progress-title">
        <div className="stats-progress-head">
          <div>
            <h2 className="card-title" id="stats-progress-title">
              Прогресс завершения
            </h2>
            <p className="card-subtitle">Доля выполненных задач проекта</p>
          </div>
          <span className="stats-progress-value">{completionLabel}</span>
        </div>
        <div
          className="stats-progress-track"
          role="progressbar"
          aria-label="Прогресс завершения проекта"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={completionRate}
        >
          <div
            className="stats-progress-fill"
            style={{ width: `${completionRate}%` }}
          />
        </div>
        <div className="stats-progress-meta">
          <span>Готово: {doneCount}</span>
          <span>Осталось: {Math.max(0, totalTasks - doneCount)}</span>
          <span>Всего: {totalTasks}</span>
        </div>
      </section>

      {isEmpty ? (
        <div className="card stats-empty-card">
          <EmptyState
            icon={<ListTodo size={22} />}
            title="В проекте пока нет задач"
            description="Создайте первую задачу на доске — статистика появится здесь автоматически."
            action={
              <Link to={`/projects/${project.id}`} className="btn btn-primary">
                Перейти к доске
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="stats-charts-grid">
            <section
              className="card stats-panel"
              aria-labelledby="stats-status-title"
            >
              <div className="stats-panel-header">
                <h2 className="card-title" id="stats-status-title">
                  Распределение по статусам
                </h2>
                <p className="card-subtitle">
                  Сколько задач находится на каждом этапе
                </p>
              </div>
              <div className="stats-donut-layout">
                <div className="stats-donut-wrap">
                  <svg
                    className="stats-donut-svg"
                    viewBox="0 0 140 140"
                    role="img"
                    aria-label={`Распределение задач по статусам, всего ${totalTasks}`}
                  >
                    <circle
                      className="stats-donut-track"
                      cx="70"
                      cy="70"
                      r={DONUT_RADIUS}
                    />
                    <g transform="rotate(-90 70 70)">
                      {donutSegments.map((segment) =>
                        segment.length > 0 ? (
                          <circle
                            key={segment.key}
                            className="stats-donut-segment"
                            data-status={segment.key}
                            cx="70"
                            cy="70"
                            r={DONUT_RADIUS}
                            stroke={STATUS_COLORS[segment.key]}
                            strokeDasharray={`${segment.length} ${Math.max(
                              0,
                              DONUT_CIRCUMFERENCE - segment.length,
                            )}`}
                            strokeDashoffset={-segment.offset}
                          />
                        ) : null,
                      )}
                    </g>
                    <text
                      className="stats-donut-total"
                      x="70"
                      y="67"
                      textAnchor="middle"
                    >
                      {totalTasks}
                    </text>
                    <text
                      className="stats-donut-caption"
                      x="70"
                      y="84"
                      textAnchor="middle"
                    >
                      задач
                    </text>
                  </svg>
                </div>
                <ul className="stats-legend" aria-label="Статусы задач">
                  {STATUS_ORDER.map((statusKey) => {
                    const value = stats.by_status[statusKey] ?? 0;
                    return (
                      <li
                        key={statusKey}
                        className="stats-legend-item"
                        data-status={statusKey}
                      >
                        <span
                          className="stats-legend-dot"
                          style={{ background: STATUS_COLORS[statusKey] }}
                          aria-hidden="true"
                        />
                        <span className="stats-legend-label">
                          {STATUS_LABELS[statusKey]}
                        </span>
                        <span className="stats-legend-value">{value}</span>
                        <span className="stats-legend-percent">
                          {sharePercent(value, totalTasks)}%
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>

            <section
              className="card stats-panel"
              aria-labelledby="stats-priority-title"
            >
              <div className="stats-panel-header">
                <h2 className="card-title" id="stats-priority-title">
                  Распределение по приоритетам
                </h2>
                <p className="card-subtitle">Насколько срочные задачи в проекте</p>
              </div>
              <div className="stats-priority-list">
                {PRIORITY_ORDER.map((priorityKey) => {
                  const value = stats.by_priority[priorityKey] ?? 0;
                  const percent = sharePercent(value, totalTasks);
                  return (
                    <div key={priorityKey} className="stats-priority-row">
                      <div className="stats-priority-head">
                        <span className="stats-priority-label">
                          <span
                            className="stats-legend-dot"
                            style={{ background: PRIORITY_COLORS[priorityKey] }}
                            aria-hidden="true"
                          />
                          {PRIORITY_LABELS[priorityKey]}
                        </span>
                        <span className="stats-priority-value">
                          {value}
                          <span className="stats-priority-percent">({percent}%)</span>
                        </span>
                      </div>
                      <div
                        className="stats-bar-track"
                        role="progressbar"
                        aria-label={`Приоритет: ${PRIORITY_LABELS[priorityKey]}`}
                        aria-valuemin={0}
                        aria-valuemax={totalTasks}
                        aria-valuenow={value}
                      >
                        <div
                          className="stats-bar-fill"
                          style={{
                            width: `${percent}%`,
                            background: PRIORITY_COLORS[priorityKey],
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <section
            className="card stats-panel stats-assignees-panel"
            aria-labelledby="stats-assignees-title"
          >
            <div className="stats-panel-header">
              <h2 className="card-title" id="stats-assignees-title">
                По исполнителям
              </h2>
              <p className="card-subtitle">
                Нагрузка и результативность участников команды
              </p>
            </div>

            {stats.by_assignee.length > 0 ? (
              <div className="stats-table-wrap">
                <table className="stats-table">
                  <thead>
                    <tr>
                      <th scope="col">Исполнитель</th>
                      <th scope="col">Всего</th>
                      <th scope="col">В работе</th>
                      <th scope="col">Готово</th>
                      <th scope="col">Просрочено</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.by_assignee.map((assignee) => (
                      <tr key={assignee.user.id}>
                        <td data-label="Исполнитель">
                          <div className="stats-assignee">
                            <Avatar
                              name={assignee.user.name}
                              src={assignee.user.avatar_url}
                              size={34}
                            />
                            <div className="stats-assignee-info">
                              <span className="stats-assignee-name">
                                {assignee.user.name}
                              </span>
                              <span className="stats-assignee-email">
                                {assignee.user.email}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td data-label="Всего">
                          <span className="stats-cell-value">{assignee.total}</span>
                        </td>
                        <td data-label="В работе">{assignee.in_progress}</td>
                        <td data-label="Готово">{assignee.done}</td>
                        <td data-label="Просрочено">
                          <span
                            className={
                              assignee.overdue > 0
                                ? "stats-overdue-pill"
                                : "stats-zero-value"
                            }
                          >
                            {assignee.overdue}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="stats-no-assignees">
                <Users size={18} aria-hidden="true" />
                <span>Пока ни одна задача не назначена исполнителю.</span>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
