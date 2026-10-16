import { db } from '../db';
import { id } from '@instantdb/react-native';
import { validateTaskTitle } from './validations';
import { TaskStatus } from '../types';

export const createTask = async (
  projectId: string,
  title: string,
  description?: string,
  priority: number = 0,
  dueDate?: Date
) => {
  const error = validateTaskTitle(title);
  if (error) {
    throw new Error(error);
  }

  const now = Date.now();
  const taskId = id();

  await db.transact(
    db.tx.tasks[taskId].create({
      project_id: projectId,
      title: title.trim(),
      description: description?.trim() || '',
      status: 'todo',
      priority,
      due_date: dueDate ? dueDate.getTime() : undefined,
      created_at: now,
      updated_at: now,
    })
  );

  return taskId;
};

export const updateTask = async (
  taskId: string,
  updates: {
    title?: string;
    description?: string;
    status?: TaskStatus;
    priority?: number;
    due_date?: Date | null;
  }
) => {
  if (updates.title) {
    const error = validateTaskTitle(updates.title);
    if (error) {
      throw new Error(error);
    }
  }

  const updateData: any = { ...updates };
  if (updateData.due_date instanceof Date) {
    updateData.due_date = updateData.due_date.getTime();
  } else if (updateData.due_date === null) {
    updateData.due_date = undefined;
  }
  
  await db.transact(
    db.tx.tasks[taskId].update({
      ...updateData,
      updated_at: Date.now(),
    })
  );
};

export const deleteTask = async (taskId: string) => {
  const { data } = await db.query({
    time_logs: {
      $: { where: { task_id: taskId } },
    },
  });

  const timeLogs = data.time_logs || [];

  const tx = db.tx;
  const deleteOps: any[] = [tx.tasks[taskId].delete()];

  timeLogs.forEach((timeLog: any) => {
    deleteOps.push(tx.time_logs[timeLog.id].delete());
  });

  await db.transact(...deleteOps);
};

export const updateTaskStatus = async (taskId: string, status: TaskStatus) => {
  await db.transact(
    db.tx.tasks[taskId].update({
      status,
      updated_at: Date.now(),
    })
  );
};

