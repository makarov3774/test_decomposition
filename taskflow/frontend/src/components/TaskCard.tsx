import type { CSSProperties, MouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, GripVertical, MessageSquare } from "lucide-react";

import { STATUS_LABELS } from "./StatusBadge";
import { Avatar } from "./Avatar";
import { PriorityBadge } from "./PriorityBadge";
import type { Task, TaskStatus } from "../types";

export function isTaskOverdue(task: Task, now: Date = new Date()): boolean {
  if (!task.due_date || task.status === "done") return false;
  const due = new Date(task.due_date);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < now.getTime();
}

export function formatTaskDueDate(dueDate: string): string {
  const date = new Date(dueDate);
  if (Number.isNaN(date.getTime())) return dueDate;
  const hasTime = date.getHours() !== 0 || date.getMinutes() !== 0;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    ...(hasTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}

const STATUS_OPTIONS: TaskStatus[] = ["todo", "in_progress", "done"];

export interface TaskCardProps {
  task: Task;
  onOpen: (task: Task) => void;
  onStatusChange?: (task: Task, status: TaskStatus) => void;
  dragDisabled?: boolean;
}

export function TaskCard({ task, onOpen, onStatusChange, dragDisabled = false }: TaskCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: "task", status: task.status, task },
    disabled: dragDisabled,
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : undefined,
  };

  const overdue = isTaskOverdue(task);

  const stop = (event: MouseEvent | ReactPointerEvent) => {
    event.stopPropagation();
  };

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={`task-card${isDragging ? " is-dragging" : ""}`}
      data-task-id={task.id}
      onClick={() => onOpen(task)}
    >
      <div className="task-card-top">
        <button
          type="button"
          className="task-card-title-btn"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(task);
          }}
        >
          {task.title}
        </button>
        <button
          type="button"
          className="task-card-drag-handle"
          aria-label={`Переместить задачу «${task.title}»`}
          disabled={dragDisabled}
          onClick={stop}
          onPointerDown={stop}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="task-card-meta">
        <PriorityBadge priority={task.priority} />
        {task.due_date ? (
          <span
            className={`task-due${overdue ? " overdue" : ""}`}
            title={overdue ? "Срок задачи просрочен" : "Срок выполнения"}
          >
            <CalendarDays size={13} aria-hidden="true" />
            {formatTaskDueDate(task.due_date)}
          </span>
        ) : null}
      </div>

      <div className="task-card-footer">
        <div className="task-assignee">
          {task.assignee ? (
            <>
              <Avatar
                name={task.assignee.name}
                src={task.assignee.avatar_url}
                size={22}
              />
              <span className="task-assignee-name">{task.assignee.name}</span>
            </>
          ) : (
            <span className="task-assignee-name muted">Без исполнителя</span>
          )}
        </div>
        <span
          className="task-comments"
          title={`Комментариев: ${task.comments_count}`}
          aria-label={`Комментариев: ${task.comments_count}`}
        >
          <MessageSquare size={14} aria-hidden="true" />
          {task.comments_count}
        </span>
      </div>

      {onStatusChange ? (
        <div className="task-card-status-row" onClick={stop}>
          <label className="sr-only" htmlFor={`task-status-${task.id}`}>
            Статус задачи {task.title}
          </label>
          <select
            id={`task-status-${task.id}`}
            className="select task-card-status"
            aria-label={`Статус задачи ${task.title}`}
            value={task.status}
            onChange={(event) => {
              const nextStatus = event.target.value as TaskStatus;
              if (nextStatus !== task.status) onStatusChange(task, nextStatus);
            }}
            onPointerDown={stop}
          >
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </article>
  );
}

export interface TaskCardOverlayProps {
  task: Task;
}

/** Static card preview rendered inside dnd-kit's DragOverlay. */
export function TaskCardOverlay({ task }: TaskCardOverlayProps) {
  const overdue = isTaskOverdue(task);
  return (
    <div className="task-card task-card-overlay">
      <div className="task-card-top">
        <span className="task-card-title-btn">{task.title}</span>
        <GripVertical size={16} aria-hidden="true" className="muted" />
      </div>
      <div className="task-card-meta">
        <PriorityBadge priority={task.priority} />
        {task.due_date ? (
          <span className={`task-due${overdue ? " overdue" : ""}`}>
            <CalendarDays size={13} aria-hidden="true" />
            {formatTaskDueDate(task.due_date)}
          </span>
        ) : null}
      </div>
      <div className="task-card-footer">
        <div className="task-assignee">
          {task.assignee ? (
            <>
              <Avatar name={task.assignee.name} src={task.assignee.avatar_url} size={22} />
              <span className="task-assignee-name">{task.assignee.name}</span>
            </>
          ) : (
            <span className="task-assignee-name muted">Без исполнителя</span>
          )}
        </div>
        <span className="task-comments">
          <MessageSquare size={14} aria-hidden="true" />
          {task.comments_count}
        </span>
      </div>
    </div>
  );
}
