import { useEffect, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";

import { ApiError, del, patch, post } from "../api/client";
import { Button } from "./Button";
import { CommentsSection } from "./CommentsSection";
import { Modal } from "./Modal";
import { PRIORITY_LABELS } from "./PriorityBadge";
import { STATUS_LABELS } from "./StatusBadge";
import type {
  ProjectDetail,
  Task,
  TaskPriority,
  TaskStatus,
} from "../types";

const STATUS_OPTIONS: TaskStatus[] = ["todo", "in_progress", "done"];
const PRIORITY_OPTIONS: TaskPriority[] = ["low", "medium", "high", "urgent"];

/** Convert an ISO timestamp to the local value expected by <input type="datetime-local">. */
export function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** Convert a local datetime-local value to an ISO string ready for the API. */
export function fromDateTimeLocalValue(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Неизвестная ошибка";
}

export interface TaskModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectDetail;
  task: Task | null;
  onSaved: (task: Task, mode: "create" | "edit") => void;
  onDeleted: (taskId: string) => void;
  onCommentsCountChange?: (taskId: string, count: number) => void;
}

export function TaskModal({
  open,
  onClose,
  project,
  task,
  onSaved,
  onDeleted,
  onCommentsCountChange,
}: TaskModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isEdit = Boolean(task);

  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? "");
    setDescription(task?.description ?? "");
    setStatus(task?.status ?? "todo");
    setPriority(task?.priority ?? "medium");
    setAssigneeId(task?.assignee_id ?? "");
    setDueDate(toDateTimeLocalValue(task?.due_date ?? null));
    setFieldError(null);
    setSubmitError(null);
    setConfirmDelete(false);
    setDeleteError(null);
    setSaving(false);
    setDeleting(false);
  }, [open, task?.id]);

  const saveTask = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFieldError("Введите название задачи");
      return;
    }
    if (trimmedTitle.length > 200) {
      setFieldError("Название задачи не должно превышать 200 символов");
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    setSaving(true);
    const payload = {
      title: trimmedTitle,
      description: description.trim() ? description.trim() : null,
      status,
      priority,
      assignee_id: assigneeId || null,
      due_date: fromDateTimeLocalValue(dueDate),
    };
    try {
      if (task) {
        const updated = await patch<Task>(`/tasks/${task.id}`, payload);
        onSaved(updated, "edit");
      } else {
        const created = await post<Task>(`/projects/${project.id}/tasks`, payload);
        onSaved(created, "create");
      }
      onClose();
    } catch (error) {
      setSubmitError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void saveTask();
  };

  const handleDelete = async () => {
    if (!task) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await del(`/tasks/${task.id}`);
      onDeleted(task.id);
      onClose();
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  const members = project.members ?? [];

  const footer = (
    <div className="task-modal-footer">
      <div className="task-modal-footer-left">
        {task ? (
          confirmDelete ? (
            <div className="task-delete-confirm" role="group" aria-label="Подтверждение удаления">
              <span>Удалить задачу?</span>
              <Button
                variant="danger"
                size="sm"
                loading={deleting}
                onClick={() => void handleDelete()}
              >
                Да, удалить
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
              >
                Не удалять
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              className="task-delete-btn"
              icon={<Trash2 size={16} />}
              onClick={() => setConfirmDelete(true)}
            >
              Удалить
            </Button>
          )
        ) : null}
      </div>
      <div className="task-modal-footer-actions">
        <Button variant="secondary" onClick={onClose} disabled={saving || deleting}>
          Отмена
        </Button>
        <Button
          variant="primary"
          loading={saving}
          disabled={deleting}
          onClick={() => void saveTask()}
        >
          Сохранить
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Редактирование задачи" : "Новая задача"}
      size="lg"
      className="task-modal"
      footer={footer}
    >
      <div className="task-modal-content">
        <form className="form task-form" onSubmit={handleSubmit} noValidate>
          {submitError ? (
            <div className="board-alert" role="alert">
              {submitError}
            </div>
          ) : null}

          <div className="field">
            <label className="label" htmlFor="task-title">
              Название <span className="text-danger">*</span>
            </label>
            <input
              id="task-title"
              className="input"
              type="text"
              value={title}
              maxLength={200}
              placeholder="Например, сверстать главную страницу"
              aria-invalid={Boolean(fieldError)}
              onChange={(event) => {
                setTitle(event.target.value);
                if (fieldError) setFieldError(null);
              }}
              autoFocus
            />
            {fieldError ? (
              <span className="field-error" role="alert">
                {fieldError}
              </span>
            ) : null}
          </div>

          <div className="field">
            <label className="label" htmlFor="task-description">
              Описание
            </label>
            <textarea
              id="task-description"
              className="textarea"
              value={description}
              placeholder="Детали задачи…"
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>

          <div className="task-form-grid">
            <div className="field">
              <label className="label" htmlFor="task-status">
                Статус
              </label>
              <select
                id="task-status"
                className="select"
                value={status}
                onChange={(event) => setStatus(event.target.value as TaskStatus)}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {STATUS_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="label" htmlFor="task-priority">
                Приоритет
              </label>
              <select
                id="task-priority"
                className="select"
                value={priority}
                onChange={(event) => setPriority(event.target.value as TaskPriority)}
              >
                {PRIORITY_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {PRIORITY_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="label" htmlFor="task-assignee">
                Исполнитель
              </label>
              <select
                id="task-assignee"
                className="select"
                value={assigneeId}
                onChange={(event) => setAssigneeId(event.target.value)}
              >
                <option value="">Без исполнителя</option>
                {members.map((member) => (
                  <option key={member.user.id} value={member.user.id}>
                    {member.user.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="label" htmlFor="task-due-date">
                Срок выполнения
              </label>
              <input
                id="task-due-date"
                className="input"
                type="datetime-local"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
          </div>
        </form>

        {deleteError ? (
          <p className="field-error" role="alert">
            {deleteError}
          </p>
        ) : null}

        {task ? (
          <CommentsSection
            taskId={task.id}
            project={project}
            onCountChange={(count) => onCommentsCountChange?.(task.id, count)}
          />
        ) : null}
      </div>
    </Modal>
  );
}
