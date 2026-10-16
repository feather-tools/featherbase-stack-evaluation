import { db, id, tx } from './client';

// Projects

export async function createProject(name: string, description: string | null, ownerId: string) {
	const projectId = id();
	const now = new Date().toISOString();

	await db.transact([
		tx.projects[projectId].update({
			name,
			description: description ?? undefined,
			archived: false,
			createdAt: now,
			updatedAt: now
		}),
		tx.projects[projectId].link({ owner: ownerId })
	]);

	return projectId;
}

export async function updateProject(
	projectId: string,
	updates: Partial<{ name: string; description: string | null; archived: boolean }>
) {
	const updateData: Record<string, unknown> = {
		updatedAt: new Date().toISOString()
	};

	if (updates.name !== undefined) updateData.name = updates.name;
	if (updates.description !== undefined) updateData.description = updates.description ?? undefined;
	if (updates.archived !== undefined) updateData.archived = updates.archived;

	await db.transact(tx.projects[projectId].update(updateData));
}

export async function deleteProject(projectId: string) {
	// Cascade delete is handled by schema links
	await db.transact(tx.projects[projectId].delete());
}

// Tasks

export async function createTask(
	projectId: string,
	title: string,
	description: string | null,
	status: string = 'todo',
	dueDate: string | null = null
) {
	const taskId = id();
	const now = new Date().toISOString();

	await db.transact([
		tx.tasks[taskId].update({
			title,
			description: description ?? undefined,
			status,
			priority: 0,
			dueDate: dueDate ?? undefined,
			createdAt: now,
			updatedAt: now
		}),
		tx.tasks[taskId].link({ project: projectId })
	]);

	return taskId;
}

export async function updateTask(
	taskId: string,
	updates: Partial<{
		title: string;
		description: string | null;
		status: string;
		priority: number;
		dueDate: string | null;
	}>
) {
	const updateData: Record<string, unknown> = {
		updatedAt: new Date().toISOString()
	};

	if (updates.title !== undefined) updateData.title = updates.title;
	if (updates.description !== undefined) updateData.description = updates.description ?? undefined;
	if (updates.status !== undefined) updateData.status = updates.status;
	if (updates.priority !== undefined) updateData.priority = updates.priority;
	if (updates.dueDate !== undefined) updateData.dueDate = updates.dueDate ?? undefined;

	await db.transact(tx.tasks[taskId].update(updateData));
}

export async function deleteTask(taskId: string) {
	// Cascade delete is handled by schema links
	await db.transact(tx.tasks[taskId].delete());
}

// Time Logs

export async function createTimeLog(taskId: string, minutes: number, note: string | null) {
	const timelogId = id();
	const now = new Date().toISOString();

	await db.transact([
		tx.timelogs[timelogId].update({
			minutes,
			note: note ?? undefined,
			date: now,
			createdAt: now,
			updatedAt: now
		}),
		tx.timelogs[timelogId].link({ task: taskId })
	]);

	return timelogId;
}

export async function updateTimeLog(
	timelogId: string,
	updates: Partial<{ minutes: number; note: string | null; date: string }>
) {
	const updateData: Record<string, unknown> = {
		updatedAt: new Date().toISOString()
	};

	if (updates.minutes !== undefined) updateData.minutes = updates.minutes;
	if (updates.note !== undefined) updateData.note = updates.note ?? undefined;
	if (updates.date !== undefined) updateData.date = updates.date;

	await db.transact(tx.timelogs[timelogId].update(updateData));
}

export async function deleteTimeLog(timelogId: string) {
	await db.transact(tx.timelogs[timelogId].delete());
}
