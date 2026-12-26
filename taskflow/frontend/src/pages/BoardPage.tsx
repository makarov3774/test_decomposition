import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragCancelEvent,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Over,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Lock,
  Plus,
  RotateCcw,
} from "lucide-react";

import { ApiError, get, post } from "../api/client";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { FilterBar, EMPTY_BOARD_FILTERS, hasActiveBoardFilters, UNASSIGNED_FILTER, type BoardFilters } from "../components/FilterBar";
import { KanbanColumn } from "../components/KanbanColumn";
import { TaskCardOverlay, isTaskOverdue } from "../components/TaskCard";
import { TaskModal } from "../components/TaskModal";
import { Spinner } from "../components/Spinner";
import type { ProjectDetail, Task, TaskStatus } from "../types";
import "./BoardPage.css";

const STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];

const STATUS_ORDER: Record<TaskStatus, number> = {
  todo: 0,
  in_progress: 1,
  done: 2,
};

interface LoadError {
  status?: number;
  title: string;
  description: string;
}

type ModalState = { mode: "create" } | { mode: "edit"; taskId: string } | null;

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Неизвестная ошибка";
}

export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    if (a.position !== b.position) return a.position - b.position;
    const createdDiff = a.created_at.localeCompare(b.created_at);
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Optimistically move a task to a target column at a target index, renumbering
 * positions in the affected columns. Exported for unit tests.
 */
export function moveTaskOptimistically(
  tasks: Task[],
  taskId: string,
  targetStatus: TaskStatus,
  targetIndex: number,
): Task[] {
  const task = tasks.find((item) => item.id === taskId);
  if (!task) return tasks;

  const sourceStatus = task.status;
  const sorted = sortTasks(tasks);
  const targetColumn = sorted.filter(
    (item) => item.status === targetStatus && item.id !== taskId,
  );
  const index = Math.max(0, Math.min(targetIndex, targetColumn.length));
  const movedTask: Task = { ...task, status: targetStatus, position: index };
  targetColumn.splice(index, 0, movedTask);
  const normalizedTarget = targetColumn.map((item, idx) => ({
    ...item,
    status: targetStatus,
    position: idx,
  }));

  if (sourceStatus === targetStatus) {
    const byId = new Map(normalizedTarget.map((item) => [item.id, item]));
    return sortTasks(sorted.map((item) => byId.get(item.id) ?? item));
  }

  const normalizedSource = sorted
    .filter((item) => item.status === sourceStatus && item.id !== taskId)
    .map((item, idx) => ({ ...item, position: idx }));
  const unaffected = sorted.filter(
    (item) => item.status !== sourceStatus && item.status !== targetStatus,
  );
  return sortTasks([...unaffected, ...normalizedSource, ...normalizedTarget]);
}

function normalizePositions(tasks: Task[]): Task[] {
  const result: Task[] = [];
  for (const status of STATUSES) {
    const column = sortTasks(tasks.filter((task) => task.status === status));
    column.forEach((task, index) => {
      result.push(task.position === index ? task : { ...task, position: index });
    });
  }
  return result;
}

function resolveDropTarget(
  over: Over,
  tasks: Task[],
  activeId: string,
): { status: TaskStatus; index: number } | null {
  const data = over.data.current as { type?: string; status?: TaskStatus } | undefined;
  if (data?.type === "task") {
    const overTask = tasks.find((task) => task.id === over.id);
    if (!overTask) return null;
    const column = sortTasks(tasks.filter((task) => task.status === overTask.status));
    const overIndex = column.findIndex((task) => task.id === overTask.id);
    if (overTask.status === tasks.find((task) => task.id === activeId)?.status) {
      // Same column: keep the original index including the dragged task to
      // mirror arrayMove behaviour.
      return { status: overTask.status, index: overIndex < 0 ? column.length : overIndex };
    }
    const withoutActive = column.filter((task) => task.id !== activeId);
    const index = withoutActive.findIndex((task) => task.id === overTask.id);
    return {
      status: overTask.status,
      index: index < 0 ? withoutActive.length : index,
    };
  }

  let status: TaskStatus | null = null;
  if (data?.type === "column" && data.status) {
    status = data.status;
  } else if (STATUSES.includes(over.id as TaskStatus)) {
    status = over.id as TaskStatus;
  }
  if (!status) return null;
  const targetColumn = tasks.filter(
    (task) => task.status === status && task.id !== activeId,
  );
  return { status, index: targetColumn.length };
}

function buildLoadError(error: unknown): LoadError {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return {
        status: 403,
        title: "Нет доступа к проекту",
        description: "Вы не являетесь участником этого проекта, поэтому доска недоступна.",
      };
    }
    if (error.status === 404) {
      return {
        status: 404,
        title: "Проект не найден",
        description: "Возможно, проект был удалён или ссылка указана неверно.",
      };
    }
    return {
      status: error.status,
      title: "Не удалось загрузить проект",
      description: error.message,
    };
  }
  return {
    title: "Не удалось загрузить проект",
    description: error instanceof Error ? error.message : "Попробуйте повторить попытку.",
  };
}

export function BoardPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [filters, setFilters] = useState<BoardFilters>(EMPTY_BOARD_FILTERS);
  const [actionError, setActionError] = useState<string | null>(null);
  const [modalState, setModalState] = useState<ModalState>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const dragSnapshotRef = useRef<Task[] | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    let cancelled = false;
    if (!projectId) {
      setLoading(false);
      setLoadError({
        status: 404,
        title: "Проект не найден",
        description: "Идентификатор проекта не указан.",
      });
      return;
    }

    const load = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const [loadedProject, loadedTasks] = await Promise.all([
          get<ProjectDetail>(`/projects/${projectId}`),
          get<Task[]>(`/projects/${projectId}/tasks`),
        ]);
        if (cancelled) return;
        setProject(loadedProject);
        setTasks(sortTasks(loadedTasks));
      } catch (error) {
        if (cancelled) return;
        setProject(null);
        setTasks([]);
        setLoadError(buildLoadError(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [projectId, reloadToken]);

  const filteredTasks = useMemo(() => {
    const now = new Date();
    const query = filters.search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (query) {
        const haystack = `${task.title} ${task.description ?? ""}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      if (filters.status && task.status !== filters.status) return false;
      if (filters.priority && task.priority !== filters.priority) return false;
      if (filters.assignee_id === UNASSIGNED_FILTER) {
        if (task.assignee_id) return false;
      } else if (filters.assignee_id && task.assignee_id !== filters.assignee_id) {
        return false;
      }
      if (filters.overdue && !isTaskOverdue(task, now)) return false;
      return true;
    });
  }, [tasks, filters]);

  const tasksByStatus = useMemo(() => {
    const grouped: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], done: [] };
    for (const status of STATUSES) {
      grouped[status] = sortTasks(filteredTasks.filter((task) => task.status === status));
    }
    return grouped;
  }, [filteredTasks]);

  const activeTask = activeTaskId
    ? tasks.find((task) => task.id === activeTaskId) ?? null
    : null;

  const activeFilters = hasActiveBoardFilters(filters);

  const openCreateModal = useCallback(() => {
    setActionError(null);
    setModalState({ mode: "create" });
  }, []);

  const openEditModal = useCallback((task: Task) => {
    setActionError(null);
    setModalState({ mode: "edit", taskId: task.id });
  }, []);

  const closeModal = useCallback(() => {
    setModalState(null);
  }, []);

  const handleTaskSaved = useCallback((saved: Task, mode: "create" | "edit") => {
    setTasks((prev) => {
      const next =
        mode === "create"
          ? [...prev, saved]
          : prev.map((task) => (task.id === saved.id ? saved : task));
      return normalizePositions(next);
    });
  }, []);

  const handleTaskDeleted = useCallback((taskId: string) => {
    setTasks((prev) => normalizePositions(prev.filter((task) => task.id !== taskId)));
  }, []);

  const handleCommentsCountChange = useCallback((taskId: string, count: number) => {
    setTasks((prev) =>
      prev.map((task) => (task.id === taskId ? { ...task, comments_count: count } : task)),
    );
  }, []);

  const moveTask = useCallback(
    async (
      task: Task,
      targetStatus: TaskStatus,
      targetIndex: number,
      options?: { rollback?: Task[]; originalTask?: Task },
    ) => {
      const rollbackTasks = options?.rollback ?? tasks;
      const originalTask = options?.originalTask ?? task;
      const nextTasks = moveTaskOptimistically(tasks, task.id, targetStatus, targetIndex);
      const moved = nextTasks.find((item) => item.id === task.id);
      if (!moved) return;
      if (originalTask.status === moved.status && originalTask.position === moved.position) {
        setTasks(sortTasks(nextTasks));
        return;
      }

      setActionError(null);
      setTasks(nextTasks);
      try {
        const updated = await post<Task>(`/tasks/${task.id}/move`, {
          status: moved.status,
          position: moved.position,
        });
        setTasks((prev) => sortTasks(prev.map((item) => (item.id === updated.id ? updated : item))));
      } catch (error) {
        setTasks(sortTasks(rollbackTasks));
        setActionError(`Не удалось переместить задачу: ${errorMessage(error)}`);
      }
    },
    [tasks],
  );

  const handleStatusChange = useCallback(
    (task: Task, nextStatus: TaskStatus) => {
      const targetColumn = sortTasks(tasks.filter((item) => item.status === nextStatus));
      void moveTask(task, nextStatus, targetColumn.length);
    },
    [moveTask, tasks],
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActionError(null);
    dragSnapshotRef.current = tasks;
    setActiveTaskId(String(event.active.id));
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;
    const activeId = String(active.id);
    if (activeId === String(over.id)) return;
    setTasks((prev) => {
      const currentTask = prev.find((task) => task.id === activeId);
      if (!currentTask) return prev;
      const target = resolveDropTarget(over, prev, activeId);
      if (!target || target.status === currentTask.status) return prev;
      return moveTaskOptimistically(prev, activeId, target.status, target.index);
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    const activeId = String(active.id);
    const snapshot = dragSnapshotRef.current ?? tasks;
    dragSnapshotRef.current = null;
    setActiveTaskId(null);
    if (!over || activeId === String(over.id)) {
      setTasks(sortTasks(snapshot));
      return;
    }
    const currentTask = tasks.find((task) => task.id === activeId);
    if (!currentTask) return;
    const target = resolveDropTarget(over, tasks, activeId);
    if (!target) {
      setTasks(sortTasks(snapshot));
      return;
    }
    const originalTask = snapshot.find((task) => task.id === activeId);
    void moveTask(currentTask, target.status, target.index, {
      rollback: snapshot,
      originalTask,
    });
  };

  const handleDragCancel = (_event: DragCancelEvent) => {
    if (dragSnapshotRef.current) {
      setTasks(sortTasks(dragSnapshotRef.current));
      dragSnapshotRef.current = null;
    }
    setActiveTaskId(null);
  };

  const goBack = () => navigate("/");

  if (loading) {
    return (
      <section className="page board-page">
        <div className="board-loader">
          <Spinner size={32} label="Загрузка доски проекта…" />
        </div>
      </section>
    );
  }

  if (loadError || !project) {
    const error = loadError ?? {
      title: "Проект недоступен",
      description: "Не удалось получить данные проекта.",
    };
    return (
      <section className="page board-page">
        <div className="board-error card" role="alert">
          <div className="board-error-icon" aria-hidden="true">
            {error.status === 403 ? <Lock size={26} /> : <AlertTriangle size={26} />}
          </div>
          <h1 className="page-title">{error.title}</h1>
          <p className="page-subtitle">{error.description}</p>
          <div className="row wrap">
            <Button variant="secondary" icon={<ArrowLeft size={16} />} onClick={goBack}>
              Назад к проектам
            </Button>
            <Button
              variant="ghost"
              icon={<RotateCcw size={16} />}
              onClick={() => setReloadToken((token) => token + 1)}
            >
              Повторить
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const modalTask =
    modalState?.mode === "edit"
      ? tasks.find((task) => task.id === modalState.taskId) ?? null
      : null;
  const projectRoleLabel = project.role === "owner" ? "Владелец" : "Участник";

  return (
    <section className="page board-page">
      <header className="board-header">
        <div className="board-header-left">
          <button
            type="button"
            className="btn btn-ghost btn-sm board-back-btn"
            onClick={goBack}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Назад к проектам
          </button>
          <div className="board-title-block">
            <div className="board-title-row">
              <span
                className="board-color-dot"
                style={{ backgroundColor: project.color || "#6366f1" }}
                aria-hidden="true"
              />
              <h1 className="page-title board-title">{project.name}</h1>
              <span className="badge board-role-badge">{projectRoleLabel}</span>
            </div>
            {project.description ? (
              <p className="page-subtitle board-description">{project.description}</p>
            ) : null}
          </div>
        </div>

        <div className="board-actions">
          <Button
            variant="secondary"
            icon={<BarChart3 size={16} />}
            onClick={() => navigate(`/projects/${project.id}/stats`)}
          >
            Статистика
          </Button>
          <Button variant="primary" icon={<Plus size={16} />} onClick={openCreateModal}>
            Новая задача
          </Button>
        </div>
      </header>

      <FilterBar
        filters={filters}
        members={project.members ?? []}
        onChange={setFilters}
        onReset={() => setFilters(EMPTY_BOARD_FILTERS)}
      />

      {actionError ? (
        <div className="board-alert" role="alert">
          <span>{actionError}</span>
          <button
            type="button"
            className="board-alert-close"
            aria-label="Закрыть сообщение об ошибке"
            onClick={() => setActionError(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      {activeFilters && filteredTasks.length === 0 ? (
        <EmptyState
          title="Задачи не найдены"
          description="Попробуйте изменить условия поиска или сбросить фильтры."
          action={
            <Button variant="secondary" onClick={() => setFilters(EMPTY_BOARD_FILTERS)}>
              Сбросить фильтры
            </Button>
          }
        />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="kanban-board">
            {STATUSES.map((status) => (
              <KanbanColumn
                key={status}
                status={status}
                tasks={tasksByStatus[status]}
                onOpenTask={openEditModal}
                onStatusChange={handleStatusChange}
              />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {activeTask ? <TaskCardOverlay task={activeTask} /> : null}
          </DragOverlay>
        </DndContext>
      )}

      <TaskModal
        open={modalState !== null}
        onClose={closeModal}
        project={project}
        task={modalTask}
        onSaved={handleTaskSaved}
        onDeleted={handleTaskDeleted}
        onCommentsCountChange={handleCommentsCountChange}
      />
    </section>
  );
}
