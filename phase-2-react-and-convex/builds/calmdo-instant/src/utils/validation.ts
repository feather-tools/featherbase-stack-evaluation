import { VALIDATION } from "../types";

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateProjectName(name: string): ValidationResult {
  const trimmed = name.trim();

  if (!trimmed) {
    return { valid: false, error: "Project name is required" };
  }

  if (trimmed.length > VALIDATION.PROJECT_NAME_MAX) {
    return { valid: false, error: `Project name must be ${VALIDATION.PROJECT_NAME_MAX} characters or less` };
  }

  return { valid: true };
}

export function validateTaskTitle(title: string): ValidationResult {
  const trimmed = title.trim();

  if (!trimmed) {
    return { valid: false, error: "Task title is required" };
  }

  if (trimmed.length > VALIDATION.TASK_TITLE_MAX) {
    return { valid: false, error: `Task title must be ${VALIDATION.TASK_TITLE_MAX} characters or less` };
  }

  return { valid: true };
}

export function validateTimeLogMinutes(minutes: number): ValidationResult {
  if (!Number.isInteger(minutes)) {
    return { valid: false, error: "Minutes must be a whole number" };
  }

  if (minutes < VALIDATION.MIN_MINUTES) {
    return { valid: false, error: "Minutes must be greater than 0" };
  }

  return { valid: true };
}
