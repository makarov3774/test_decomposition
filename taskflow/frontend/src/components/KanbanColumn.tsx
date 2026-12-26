import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";

import { TaskCard } from "./TaskCard";
import { STATUS_LABELS } from "./StatusBadge";
import type { Task, TaskStatus } from "../types";

export interface KanbanColumnProps {
  status: TaskStatus;
  tasks: Task[];
  onOpenTask: (task: Task) => void;
  onStatusChange?: (task: Task, status: TaskStatus) => void;
}

export function KanbanColumn({
  status,
  tasks,
  onOpenTask,
  onStatusChange,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: status,
    data: { type: "column", status },
  });

  return (
    <section
      className={`kanban-column kanban-column-${status}${isOver ? " is-over" : ""}`}
      aria-label={STATUS_LABELS[status]}
      data-status={status}
    >
      <header className="kanban-column-header">
        <div className="kanban-column-title-wrap">
          <span className={`kanban-column-indicator indicator-${status}`} aria-hidden="true" />
          <h2 className="kanban-column-title">{STATUS_LABELS[status]}</h2>
        </div>
        <span
          className="kanban-column-count"
          data-testid={`column-count-${status}`}
          aria-label={`Задач: ${tasks.length}`}
        >
          {tasks.length}
        </span>
      </header>

      <div className="kanban-column-list" ref={setNodeRef}>
        <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onOpen={onOpenTask}
              onStatusChange={onStatusChange}
            />
          ))}
        </SortableContext>
        {tasks.length === 0 ? <p className="kanban-column-empty">Нет задач</p> : null}
      </div>
    </section>
  );
}
