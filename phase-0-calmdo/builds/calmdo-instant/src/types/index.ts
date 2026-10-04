// Domain types for the To-Do application

export type TaskStatus = "todo" | "in_progress" | "done";

export interface Project {
  id: string;
  name: string;
  description?: string;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: number;
  dueDate?: number;
  createdAt: number;
  updatedAt: number;
  // Linked project
  project?: Project;
}

export interface TimeLog {
  id: string;
  minutes: number;
  note?: string;
  date: number;
  createdAt: number;
  updatedAt: number;
  // Linked task
  task?: Task;
}

// Validation constants
export const VALIDATION = {
  PROJECT_NAME_MAX: 200,
  TASK_TITLE_MAX: 200,
  MIN_MINUTES: 1,
} as const;
