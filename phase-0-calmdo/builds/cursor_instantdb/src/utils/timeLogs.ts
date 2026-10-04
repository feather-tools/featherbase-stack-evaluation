import { db } from '../db';
import { id } from '@instantdb/react-native';
import { validateTimeLogMinutes } from './validations';

export const createTimeLog = async (
  taskId: string,
  minutes: number,
  note?: string,
  date?: Date
) => {
  const error = validateTimeLogMinutes(minutes);
  if (error) {
    throw new Error(error);
  }

  const now = Date.now();
  const timeLogId = id();

  await db.transact(
    db.tx.time_logs[timeLogId].create({
      task_id: taskId,
      minutes,
      note: note?.trim() || '',
      date: date ? date.getTime() : now,
      created_at: now,
      updated_at: now,
    })
  );

  return timeLogId;
};

export const updateTimeLog = async (
  timeLogId: string,
  updates: { minutes?: number; note?: string; date?: Date }
) => {
  if (updates.minutes !== undefined) {
    const error = validateTimeLogMinutes(updates.minutes);
    if (error) {
      throw new Error(error);
    }
  }

  const updateData: any = { ...updates };
  if (updateData.date instanceof Date) {
    updateData.date = updateData.date.getTime();
  }

  await db.transact(
    db.tx.time_logs[timeLogId].update({
      ...updateData,
      updated_at: Date.now(),
    })
  );
};

export const deleteTimeLog = async (timeLogId: string) => {
  await db.transact(db.tx.time_logs[timeLogId].delete());
};

