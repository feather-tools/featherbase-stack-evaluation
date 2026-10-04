import { db } from '../db';
import { id } from '@instantdb/react-native';
import { validateProjectName } from './validations';

export const createProject = async (name: string, description?: string) => {
  const error = validateProjectName(name);
  if (error) {
    throw new Error(error);
  }

  const now = Date.now();
  const projectId = id();
  
  await db.transact(
    db.tx.projects[projectId].create({
      name: name.trim(),
      description: description?.trim() || '',
      archived: false,
      created_at: now,
      updated_at: now,
    })
  );

  return projectId;
};

export const updateProject = async (
  projectId: string,
  updates: { name?: string; description?: string; archived?: boolean }
) => {
  if (updates.name) {
    const error = validateProjectName(updates.name);
    if (error) {
      throw new Error(error);
    }
  }

  await db.transact(
    db.tx.projects[projectId].update({
      ...updates,
      updated_at: Date.now(),
    })
  );
};

export const deleteProject = async (projectId: string) => {
  const { data } = await db.query({
    tasks: {
      $: { where: { project_id: projectId } },
    },
  });

  const tasks = data.tasks || [];
  const taskIds = tasks.map((task: any) => task.id);

  let timeLogs: any[] = [];
  if (taskIds.length > 0) {
    const { data: timeLogData } = await db.query({
      time_logs: {
        $: { where: { task_id: { $in: taskIds } } },
      },
    });
    timeLogs = timeLogData.time_logs || [];
  }

  const tx = db.tx;
  const deleteOps: any[] = [tx.projects[projectId].delete()];

  taskIds.forEach((taskId: string) => {
    deleteOps.push(tx.tasks[taskId].delete());
  });

  timeLogs.forEach((timeLog: any) => {
    deleteOps.push(tx.time_logs[timeLog.id].delete());
  });

  await db.transact(...deleteOps);
};

