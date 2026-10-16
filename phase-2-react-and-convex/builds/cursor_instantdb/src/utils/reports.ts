import { TimeLog, Task } from '../types';

export const getTotalMinutesForProject = (tasks: Task[], timeLogs: TimeLog[]): number => {
  const taskIds = new Set(tasks.map((t) => t.id));
  return timeLogs
    .filter((log) => taskIds.has(log.task_id))
    .reduce((sum, log) => sum + (log.minutes || 0), 0);
};

export const getTotalMinutesForTask = (taskId: string, timeLogs: TimeLog[]): number => {
  return timeLogs
    .filter((log) => log.task_id === taskId)
    .reduce((sum, log) => sum + (log.minutes || 0), 0);
};

export const getTimeLogsByTask = (taskId: string, timeLogs: TimeLog[]): TimeLog[] => {
  return timeLogs
    .filter((log) => log.task_id === taskId)
    .sort((a, b) => {
      const dateA = typeof a.date === 'number' ? a.date : a.date ? new Date(a.date).getTime() : 0;
      const dateB = typeof b.date === 'number' ? b.date : b.date ? new Date(b.date).getTime() : 0;
      return dateB - dateA;
    });
};

export const groupTimeLogsByDay = (timeLogs: TimeLog[]): Map<string, number> => {
  const grouped = new Map<string, number>();
  
  timeLogs.forEach((log) => {
    if (!log.date) return;
    const timestamp = typeof log.date === 'number' ? log.date : new Date(log.date).getTime();
    const date = new Date(timestamp);
    const dayKey = date.toISOString().split('T')[0];
    const current = grouped.get(dayKey) || 0;
    grouped.set(dayKey, current + (log.minutes || 0));
  });

  return grouped;
};

export const groupTimeLogsByWeek = (timeLogs: TimeLog[]): Map<string, number> => {
  const grouped = new Map<string, number>();
  
  timeLogs.forEach((log) => {
    if (!log.date) return;
    const timestamp = typeof log.date === 'number' ? log.date : new Date(log.date).getTime();
    const date = new Date(timestamp);
    const year = date.getFullYear();
    const week = getWeekNumber(date);
    const weekKey = `${year}-W${week}`;
    const current = grouped.get(weekKey) || 0;
    grouped.set(weekKey, current + (log.minutes || 0));
  });

  return grouped;
};

const getWeekNumber = (date: Date): number => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
};

