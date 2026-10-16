import { id } from "@instantdb/react-native";
import { db, now } from "../db/instant";
import { validateProjectName } from "../utils/validation";

// Hook for querying projects
export function useProjects(includeArchived = false) {
  const query = db.useQuery({
    projects: {
      tasks: {},
    },
  });

  const projects = query.data?.projects ?? [];

  // Filter archived unless requested
  const filteredProjects = includeArchived
    ? projects
    : projects.filter((p) => !p.archived);

  return {
    ...query,
    projects: filteredProjects,
  };
}

// Hook for single project with tasks
export function useProject(projectId: string | null) {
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

  return {
    ...query,
    project: query.data?.projects?.[0] ?? null,
  };
}

// Create a new project
export async function createProject(name: string, description?: string) {
  const validation = validateProjectName(name);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const timestamp = now();
  const projectId = id();

  await db.transact(
    db.tx.projects[projectId].update({
      name: name.trim(),
      description: description?.trim() || null,
      archived: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  );

  return projectId;
}

// Update a project
export async function updateProject(
  projectId: string,
  updates: { name?: string; description?: string; archived?: boolean }
) {
  if (updates.name !== undefined) {
    const validation = validateProjectName(updates.name);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    updates.name = updates.name.trim();
  }

  if (updates.description !== undefined) {
    updates.description = updates.description.trim() || undefined;
  }

  await db.transact(
    db.tx.projects[projectId].update({
      ...updates,
      updatedAt: now(),
    })
  );
}

// Archive a project
export async function archiveProject(projectId: string) {
  await updateProject(projectId, { archived: true });
}

// Unarchive a project
export async function unarchiveProject(projectId: string) {
  await updateProject(projectId, { archived: false });
}

// Delete a project and cascade delete its tasks and time logs
export async function deleteProject(projectId: string) {
  // First get all tasks for this project
  const result = await db.queryOnce({
    projects: {
      $: { where: { id: projectId } },
      tasks: {
        timeLogs: {},
      },
    },
  });

  const project = result.data?.projects?.[0];
  if (!project) return;

  // Build transaction to delete all related entities
  const txs: any[] = [];

  // Delete all time logs for each task
  for (const task of project.tasks || []) {
    for (const timeLog of task.timeLogs || []) {
      txs.push(db.tx.timeLogs[timeLog.id].delete());
    }
    // Delete the task
    txs.push(db.tx.tasks[task.id].delete());
  }

  // Delete the project
  txs.push(db.tx.projects[projectId].delete());

  await db.transact(txs);
}
