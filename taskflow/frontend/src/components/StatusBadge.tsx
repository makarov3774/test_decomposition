import type { TaskStatus } from "../types";

export interface StatusBadgeProps {
  status: TaskStatus;
  className?: string;
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "К выполнению",
  in_progress: "В работе",
  done: "Готово",
};

export function StatusBadge({ status, className = "" }: StatusBadgeProps) {
  return (
    <span className={`badge status-badge status-${status} ${className}`.trim()}>
      <span className="badge-dot" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}
