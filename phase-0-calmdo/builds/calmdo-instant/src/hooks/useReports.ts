import { useMemo } from "react";
import { db } from "../db/instant";
import { format, startOfDay, startOfWeek, addDays } from "date-fns";

interface DailyTotal {
  date: string;
  minutes: number;
}

interface TaskTotal {
  taskId: string;
  taskTitle: string;
  minutes: number;
}

// Hook for project-level report
export function useProjectReport(projectId: string | null) {
  const query = db.useQuery(
    projectId
      ? {
          projects: {
            $: { where: { id: projectId } },
            tasks: {
              timeLogs: {},
            },
          },
        }
      : null
  );

  const report = useMemo(() => {
    const project = query.data?.projects?.[0];
    if (!project) {
      return {
        totalMinutes: 0,
        taskCount: 0,
        completedTaskCount: 0,
        dailyTotals: [] as DailyTotal[],
        weeklyTotals: [] as DailyTotal[],
        taskTotals: [] as TaskTotal[],
      };
    }

    const tasks = project.tasks || [];
    let totalMinutes = 0;
    const taskTotals: TaskTotal[] = [];
    const dailyMap = new Map<string, number>();
    const weeklyMap = new Map<string, number>();

    for (const task of tasks) {
      let taskMinutes = 0;

      for (const timeLog of task.timeLogs || []) {
        const minutes = timeLog.minutes;
        totalMinutes += minutes;
        taskMinutes += minutes;

        const date = new Date(timeLog.date);
        const dayKey = format(startOfDay(date), "yyyy-MM-dd");
        const weekKey = format(startOfWeek(date, { weekStartsOn: 1 }), "yyyy-MM-dd");

        dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + minutes);
        weeklyMap.set(weekKey, (weeklyMap.get(weekKey) || 0) + minutes);
      }

      taskTotals.push({
        taskId: task.id,
        taskTitle: task.title,
        minutes: taskMinutes,
      });
    }

    // Convert maps to sorted arrays
    const dailyTotals = Array.from(dailyMap.entries())
      .map(([date, minutes]) => ({ date, minutes }))
      .sort((a, b) => b.date.localeCompare(a.date));

    const weeklyTotals = Array.from(weeklyMap.entries())
      .map(([date, minutes]) => ({ date, minutes }))
      .sort((a, b) => b.date.localeCompare(a.date));

    // Sort task totals by minutes (descending)
    taskTotals.sort((a, b) => b.minutes - a.minutes);

    return {
      totalMinutes,
      taskCount: tasks.length,
      completedTaskCount: tasks.filter((t) => t.status === "done").length,
      dailyTotals,
      weeklyTotals,
      taskTotals,
    };
  }, [query.data]);

  return {
    ...query,
    report,
  };
}

// Hook for task-level report
export function useTaskReport(taskId: string | null) {
  const query = db.useQuery(
    taskId
      ? {
          tasks: {
            $: { where: { id: taskId } },
            timeLogs: {},
          },
        }
      : null
  );

  const report = useMemo(() => {
    const task = query.data?.tasks?.[0];
    if (!task) {
      return {
        totalMinutes: 0,
        logCount: 0,
        timeLogs: [],
      };
    }

    const timeLogs = task.timeLogs || [];
    const totalMinutes = timeLogs.reduce((sum, log) => sum + log.minutes, 0);

    // Sort time logs chronologically (most recent first)
    const sortedLogs = [...timeLogs].sort((a, b) => Number(b.date) - Number(a.date));

    return {
      totalMinutes,
      logCount: timeLogs.length,
      timeLogs: sortedLogs,
    };
  }, [query.data]);

  return {
    ...query,
    report,
  };
}

// Hook for overall summary (all projects)
export function useOverallReport() {
  const query = db.useQuery({
    projects: {
      tasks: {
        timeLogs: {},
      },
    },
  });

  const report = useMemo(() => {
    const projects = query.data?.projects || [];
    let totalMinutes = 0;
    let totalTasks = 0;
    let completedTasks = 0;

    for (const project of projects) {
      if (project.archived) continue;

      for (const task of project.tasks || []) {
        totalTasks++;
        if (task.status === "done") completedTasks++;

        for (const timeLog of task.timeLogs || []) {
          totalMinutes += timeLog.minutes;
        }
      }
    }

    return {
      projectCount: projects.filter((p) => !p.archived).length,
      totalTasks,
      completedTasks,
      totalMinutes,
    };
  }, [query.data]);

  return {
    ...query,
    report,
  };
}
