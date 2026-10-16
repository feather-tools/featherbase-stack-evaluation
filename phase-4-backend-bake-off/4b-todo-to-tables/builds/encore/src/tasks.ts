import type { todo } from "./lib/client.ts";

export type Priority = todo.Priority;

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
];
export const LABEL: Record<Priority, string> = { low: "Low", normal: "Normal", high: "High" };
// Choosing the badge cycles Low → Normal → High → Low.
export const NEXT_PRIORITY: Record<Priority, Priority> = { low: "normal", normal: "high", high: "low" };

// What a dragged task carries, for the sidebar's drop targets.
export const DRAG_TYPE = "application/x-todo-id";
