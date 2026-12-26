import type { TaskPriority } from "../types";

export interface PriorityBadgeProps {
  priority: TaskPriority;
  className?: string;
}

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
  urgent: "Срочный",
};

export function PriorityBadge({ priority, className = "" }: PriorityBadgeProps) {
  return (
    <span className={`badge priority-badge priority-${priority} ${className}`.trim()}>
      <span className="badge-dot" aria-hidden="true" />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}
