export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type ProjectRole = "owner" | "member";

export interface User {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  bio?: string | null;
  created_at?: string;
}

export interface UserUpdate {
  name?: string;
  email?: string;
  bio?: string | null;
  avatar_url?: string | null;
}

export interface PasswordChange {
  current_password: string;
  new_password: string;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  color: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
  role: ProjectRole | string;
  members_count: number;
  tasks_count: number;
}

export interface ProjectMember {
  user: User;
  role: ProjectRole;
  joined_at: string;
}

export interface ProjectDetail extends Project {
  members: ProjectMember[];
}

export interface ProjectCreate {
  name: string;
  description?: string | null;
  color?: string;
}

export interface ProjectUpdate {
  name?: string;
  description?: string | null;
  color?: string;
}

export interface MemberInvite {
  email: string;
  role?: "member";
}

export interface Task {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id: string | null;
  assignee: User | null;
  due_date: string | null;
  position: number;
  created_by_id: string | null;
  created_at: string;
  updated_at: string;
  comments_count: number;
}

export interface TaskCreate {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string | null;
  due_date?: string | null;
}

export interface TaskUpdate {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string | null;
  due_date?: string | null;
  position?: number;
}

export interface TaskMove {
  status: TaskStatus;
  position: number;
}

export interface TaskFilters {
  search?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string;
  overdue?: boolean;
}

export interface Comment {
  id: string;
  task_id: string;
  author_id: string;
  author: User;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface AssigneeStats {
  user: User;
  total: number;
  todo: number;
  in_progress: number;
  done: number;
  overdue: number;
}

export interface Stats {
  total_tasks: number;
  by_status: Record<string, number>;
  by_priority: Record<string, number>;
  overdue_count: number;
  completion_rate: number;
  unassigned_count: number;
  by_assignee: AssigneeStats[];
  due_soon_count: number;
}
