import { id } from "@instantdb/react-native";
import { db, now } from "../db/instant";
import { validateTimeLogMinutes } from "../utils/validation";

// Hook for querying time logs by task
export function useTimeLogs(taskId: string | null) {
  const query = db.useQuery(
    taskId
      ? {
          timeLogs: {
            $: { where: { "task.id": taskId } },
            task: {},
          },
        }
      : null
  );

  const timeLogs = query.data?.timeLogs ?? [];

  // Sort by date (most recent first)
  const sortedTimeLogs = [...timeLogs].sort((a, b) => Number(b.date) - Number(a.date));

  return {
    ...query,
    timeLogs: sortedTimeLogs,
  };
}

// Create a new time log
export async function createTimeLog(
  taskId: string,
  minutes: number,
  options?: {
    note?: string;
    date?: number;
  }
) {
  const validation = validateTimeLogMinutes(minutes);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const timestamp = now();
  const timeLogId = id();

  await db.transact(
    db.tx.timeLogs[timeLogId]
      .update({
        minutes,
        note: options?.note?.trim() || null,
        date: options?.date ?? timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .link({ task: taskId })
  );

  return timeLogId;
}

// Update a time log
export async function updateTimeLog(
  timeLogId: string,
  updates: {
    minutes?: number;
    note?: string;
    date?: number;
  }
) {
  if (updates.minutes !== undefined) {
    const validation = validateTimeLogMinutes(updates.minutes);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
  }

  if (updates.note !== undefined) {
    updates.note = updates.note.trim() || undefined;
  }

  await db.transact(
    db.tx.timeLogs[timeLogId].update({
      ...updates,
      updatedAt: now(),
    })
  );
}

// Delete a time log
export async function deleteTimeLog(timeLogId: string) {
  await db.transact(db.tx.timeLogs[timeLogId].delete());
}
