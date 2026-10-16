import { id } from "@instantdb/react-native";
import { db, now, TaskStatus } from "../db/instant";
import { validateTaskTitle } from "../utils/validation";
import { notifyTaskStatusChange } from "../utils/notifications";

// Hook for querying tasks by project
export function useTasks(projectId: string | null) {
  const query = db.useQuery(
    projectId
      ? {
          tasks: {
            $: { where: { "project.id": projectId } },
            timeLogs: {},
            project: {},
          },
        }
      : null
  );

  const tasks = query.data?.tasks ?? [];

  // Sort by priority (descending) then by creation date
  const sortedTasks = [...tasks].sort((a, b) => {
    const aPriority = Number(a.priority) || 0;
    const bPriority = Number(b.priority) || 0;
    if (aPriority !== bPriority) {
      return bPriority - aPriority;
    }
    return Number(a.createdAt) - Number(b.createdAt);
  });

  return {
    ...query,
    tasks: sortedTasks,
  };
}

// Hook for single task with time logs
export function useTask(taskId: string | null) {
  const query = db.useQuery(
    taskId
      ? {
          tasks: {
            $: { where: { id: taskId } },
            timeLogs: {},
            project: {},
          },
        }
      : null
  );

  return {
    ...query,
    task: query.data?.tasks?.[0] ?? null,
  };
}

// Create a new task
export async function createTask(
  projectId: string,
  title: string,
  options?: {
    description?: string;
    priority?: number;
    dueDate?: number;
  }
) {
  const validation = validateTaskTitle(title);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const timestamp = now();
  const taskId = id();

  await db.transact(
    db.tx.tasks[taskId]
      .update({
        title: title.trim(),
        description: options?.description?.trim() || null,
        status: "todo" as TaskStatus,
        priority: options?.priority ?? 0,
        dueDate: options?.dueDate ?? null,
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .link({ project: projectId })
  );

  return taskId;
}

// Update a task
export async function updateTask(
  taskId: string,
  updates: {
    title?: string;
    description?: string;
    status?: TaskStatus;
    priority?: number;
    dueDate?: number | null;
  }
) {
  if (updates.title !== undefined) {
    const validation = validateTaskTitle(updates.title);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    updates.title = updates.title.trim();
  }

  if (updates.description !== undefined) {
    updates.description = updates.description.trim() || undefined;
  }

  await db.transact(
    db.tx.tasks[taskId].update({
      ...updates,
      updatedAt: now(),
    })
  );
}

// Update task status with notification
export async function updateTaskStatus(taskId: string, status: TaskStatus) {
  // Get task title for notification
  const result = await db.queryOnce({
    tasks: { $: { where: { id: taskId } } },
  });
  const taskTitle = result.data?.tasks?.[0]?.title || "Task";

  await updateTask(taskId, { status });

  // Send notification
  notifyTaskStatusChange(taskTitle, status);
}

// Delete a task and its time logs
export async function deleteTask(taskId: string) {
  // First get all time logs for this task
  const result = await db.queryOnce({
    tasks: {
      $: { where: { id: taskId } },
      timeLogs: {},
    },
  });

  const task = result.data?.tasks?.[0];
  if (!task) return;

  // Build transaction to delete time logs and task
  const txs: any[] = [];

  for (const timeLog of task.timeLogs || []) {
    txs.push(db.tx.timeLogs[timeLog.id].delete());
  }

  txs.push(db.tx.tasks[taskId].delete());

  await db.transact(txs);
}
