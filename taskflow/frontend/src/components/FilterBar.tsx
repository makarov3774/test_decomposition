import { useEffect, useRef, useState } from "react";
import { FilterX, Search } from "lucide-react";

import { Button } from "./Button";
import { PRIORITY_LABELS } from "./PriorityBadge";
import { STATUS_LABELS } from "./StatusBadge";
import type { ProjectMember, TaskPriority, TaskStatus } from "../types";

export const UNASSIGNED_FILTER = "__unassigned__";

export interface BoardFilters {
  search: string;
  status: "" | TaskStatus;
  priority: "" | TaskPriority;
  assignee_id: string;
  overdue: boolean;
}

export const EMPTY_BOARD_FILTERS: BoardFilters = {
  search: "",
  status: "",
  priority: "",
  assignee_id: "",
  overdue: false,
};

export function hasActiveBoardFilters(filters: BoardFilters): boolean {
  return Boolean(
    filters.search.trim() ||
      filters.status ||
      filters.priority ||
      filters.assignee_id ||
      filters.overdue,
  );
}

export interface FilterBarProps {
  filters: BoardFilters;
  members: ProjectMember[];
  onChange: (filters: BoardFilters) => void;
  onReset: () => void;
  debounceMs?: number;
}

const STATUS_OPTIONS: TaskStatus[] = ["todo", "in_progress", "done"];
const PRIORITY_OPTIONS: TaskPriority[] = ["low", "medium", "high", "urgent"];

export function FilterBar({
  filters,
  members,
  onChange,
  onReset,
  debounceMs = 300,
}: FilterBarProps) {
  const [searchText, setSearchText] = useState(filters.search);
  const filtersRef = useRef(filters);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Sync external resets (e.g. "Сбросить фильтры") with the local input.
  useEffect(() => {
    setSearchText(filters.search);
  }, [filters.search]);

  // Debounce search updates so the board does not filter on every keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchText !== filtersRef.current.search) {
        onChangeRef.current({ ...filtersRef.current, search: searchText });
      }
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [searchText, debounceMs]);

  const updateFilters = (patch: Partial<BoardFilters>) => {
    onChange({ ...filters, search: searchText, ...patch });
  };

  const handleReset = () => {
    setSearchText("");
    onReset();
  };

  return (
    <div className="filter-bar" role="search" aria-label="Поиск и фильтры задач">
      <label className="filter-field filter-search">
        <span className="filter-label">Поиск</span>
        <span className="search-input-wrap">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            className="input"
            placeholder="Поиск по названию или описанию"
            aria-label="Поиск задач"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </span>
      </label>

      <label className="filter-field">
        <span className="filter-label">Статус</span>
        <select
          className="select"
          aria-label="Фильтр по статусу"
          value={filters.status}
          onChange={(event) =>
            updateFilters({ status: event.target.value as BoardFilters["status"] })
          }
        >
          <option value="">Все статусы</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>

      <label className="filter-field">
        <span className="filter-label">Приоритет</span>
        <select
          className="select"
          aria-label="Фильтр по приоритету"
          value={filters.priority}
          onChange={(event) =>
            updateFilters({ priority: event.target.value as BoardFilters["priority"] })
          }
        >
          <option value="">Все приоритеты</option>
          {PRIORITY_OPTIONS.map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
        </select>
      </label>

      <label className="filter-field">
        <span className="filter-label">Исполнитель</span>
        <select
          className="select"
          aria-label="Фильтр по исполнителю"
          value={filters.assignee_id}
          onChange={(event) => updateFilters({ assignee_id: event.target.value })}
        >
          <option value="">Все исполнители</option>
          <option value={UNASSIGNED_FILTER}>Без исполнителя</option>
          {members.map((member) => (
            <option key={member.user.id} value={member.user.id}>
              {member.user.name}
            </option>
          ))}
        </select>
      </label>

      <label className="filter-checkbox">
        <input
          type="checkbox"
          checked={filters.overdue}
          onChange={(event) => updateFilters({ overdue: event.target.checked })}
        />
        <span>Просроченные</span>
      </label>

      <Button
        variant="ghost"
        size="sm"
        className="filter-reset"
        icon={<FilterX size={15} />}
        onClick={handleReset}
        disabled={!hasActiveBoardFilters({ ...filters, search: searchText })}
      >
        Сбросить
      </Button>
    </div>
  );
}
