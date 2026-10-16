import {
  getTotalMinutesForProject,
  getTotalMinutesForTask,
  getTimeLogsByTask,
  groupTimeLogsByDay,
  groupTimeLogsByWeek,
} from '../reports';
import { Task, TimeLog } from '../../types';

describe('Reports', () => {
  const mockTasks: Task[] = [
    { id: 'task1', project_id: 'project1' } as Task,
    { id: 'task2', project_id: 'project1' } as Task,
  ];

  const mockTimeLogs: TimeLog[] = [
    { id: 'log1', task_id: 'task1', minutes: 30 } as TimeLog,
    { id: 'log2', task_id: 'task1', minutes: 45 } as TimeLog,
    { id: 'log3', task_id: 'task2', minutes: 60 } as TimeLog,
  ];

  describe('getTotalMinutesForProject', () => {
    it('should calculate total minutes for all tasks in a project', () => {
      const total = getTotalMinutesForProject(mockTasks, mockTimeLogs);
      expect(total).toBe(135);
    });

    it('should return 0 when no time logs exist', () => {
      const total = getTotalMinutesForProject(mockTasks, []);
      expect(total).toBe(0);
    });

    it('should only count time logs for tasks in the project', () => {
      const extraLogs: TimeLog[] = [
        ...mockTimeLogs,
        { id: 'log4', task_id: 'other-task', minutes: 100 } as TimeLog,
      ];
      const total = getTotalMinutesForProject(mockTasks, extraLogs);
      expect(total).toBe(135);
    });
  });

  describe('getTotalMinutesForTask', () => {
    it('should calculate total minutes for a specific task', () => {
      const total = getTotalMinutesForTask('task1', mockTimeLogs);
      expect(total).toBe(75);
    });

    it('should return 0 when no time logs exist for the task', () => {
      const total = getTotalMinutesForTask('task3', mockTimeLogs);
      expect(total).toBe(0);
    });
  });

  describe('getTimeLogsByTask', () => {
    it('should return time logs for a specific task', () => {
      const logs = getTimeLogsByTask('task1', mockTimeLogs);
      expect(logs).toHaveLength(2);
      expect(logs[0].id).toBe('log2');
      expect(logs[1].id).toBe('log1');
    });

    it('should return empty array when no time logs exist', () => {
      const logs = getTimeLogsByTask('task3', mockTimeLogs);
      expect(logs).toHaveLength(0);
    });

    it('should sort logs chronologically (newest first)', () => {
      const logsWithDates: TimeLog[] = [
        {
          id: 'log1',
          task_id: 'task1',
          minutes: 30,
          date: new Date('2024-01-01'),
        } as TimeLog,
        {
          id: 'log2',
          task_id: 'task1',
          minutes: 45,
          date: new Date('2024-01-02'),
        } as TimeLog,
      ];
      const logs = getTimeLogsByTask('task1', logsWithDates);
      expect(logs[0].id).toBe('log2');
      expect(logs[1].id).toBe('log1');
    });
  });

  describe('groupTimeLogsByDay', () => {
    it('should group time logs by day', () => {
      const logs: TimeLog[] = [
        {
          id: 'log1',
          task_id: 'task1',
          minutes: 30,
          date: new Date('2024-01-01T10:00:00Z'),
        } as TimeLog,
        {
          id: 'log2',
          task_id: 'task1',
          minutes: 45,
          date: new Date('2024-01-01T15:00:00Z'),
        } as TimeLog,
        {
          id: 'log3',
          task_id: 'task2',
          minutes: 60,
          date: new Date('2024-01-02T10:00:00Z'),
        } as TimeLog,
      ];

      const grouped = groupTimeLogsByDay(logs);
      expect(grouped.get('2024-01-01')).toBe(75);
      expect(grouped.get('2024-01-02')).toBe(60);
    });
  });

  describe('groupTimeLogsByWeek', () => {
    it('should group time logs by week', () => {
      const logs: TimeLog[] = [
        {
          id: 'log1',
          task_id: 'task1',
          minutes: 30,
          date: new Date('2024-01-01'),
        } as TimeLog,
        {
          id: 'log2',
          task_id: 'task1',
          minutes: 45,
          date: new Date('2024-01-05'),
        } as TimeLog,
      ];

      const grouped = groupTimeLogsByWeek(logs);
      expect(grouped.size).toBeGreaterThan(0);
    });
  });
});

