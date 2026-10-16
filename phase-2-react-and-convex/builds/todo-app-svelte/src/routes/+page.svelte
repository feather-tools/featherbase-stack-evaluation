<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { useQuery, type Project, type Task, type TimeLog } from '$lib/instantdb/queries.svelte';
	import { createAuthState } from '$lib/instantdb/auth.svelte';
	import {
		createProject,
		updateProject,
		deleteProject as deleteProjectMutation,
		createTask,
		updateTask,
		deleteTask as deleteTaskMutation,
		createTimeLog,
		updateTimeLog,
		deleteTimeLog as deleteTimeLogMutation
	} from '$lib/instantdb/mutations';

	const auth = createAuthState();

	// Query all projects with tasks and timelogs for the current user
	const projectsQuery = useQuery<{ projects: Project[] }>({
		projects: {
			$: { where: { 'owner.id': auth.user?.id ?? '' } },
			tasks: {
				timelogs: {}
			}
		}
	});

	// Derive data from query
	const projects = $derived(projectsQuery.data?.projects ?? []);

	// Get selected project from URL
	const selectedProjectId = $derived($page.url.searchParams.get('project'));
	const selectedProject = $derived(projects.find((p) => p.id === selectedProjectId) ?? null);
	const tasks = $derived(selectedProject?.tasks ?? []);

	// UI state
	let showProjectModal = $state(false);
	let showTaskModal = $state(false);
	let showTimeLogModal = $state(false);
	let editingProject = $state<Project | null>(null);
	let editingTask = $state<Task | null>(null);
	let editingTimeLog = $state<TimeLog | null>(null);
	let selectedTask = $state<Task | null>(null);

	// Keep selectedTask in sync when tasks update
	$effect(() => {
		if (selectedTask) {
			const updated = tasks.find((t) => t.id === selectedTask!.id);
			if (updated) {
				selectedTask = updated;
			} else {
				selectedTask = null;
			}
		}
	});

	// Derive timelogs from selected task
	const taskTimeLogs = $derived(selectedTask?.timelogs ?? []);

	// Form state
	let projectName = $state('');
	let projectDescription = $state('');
	let taskTitle = $state('');
	let taskDescription = $state('');
	let taskStatus = $state<'todo' | 'in_progress' | 'done'>('todo');
	let taskDueDate = $state('');
	let timeLogMinutes = $state(30);
	let timeLogNote = $state('');

	async function selectProject(projectId: string) {
		await goto(`?project=${projectId}`);
		selectedTask = null;
	}

	async function openProjectModal(project?: Project) {
		if (project) {
			editingProject = project;
			projectName = project.name;
			projectDescription = project.description || '';
		} else {
			editingProject = null;
			projectName = '';
			projectDescription = '';
		}
		showProjectModal = true;
	}

	async function saveProject() {
		if (!auth.user) return;

		if (editingProject) {
			await updateProject(editingProject.id, {
				name: projectName,
				description: projectDescription || null
			});
		} else {
			const newProjectId = await createProject(
				projectName,
				projectDescription || null,
				auth.user.id
			);
			await goto(`?project=${newProjectId}`);
		}

		showProjectModal = false;
	}

	async function deleteProject(projectId: string) {
		if (!confirm('Delete this project and all its tasks?')) return;

		await deleteProjectMutation(projectId);
		await goto('/');
	}

	async function archiveProject(projectId: string, archived: boolean) {
		await updateProject(projectId, { archived });
	}

	async function openTaskModal(task?: Task) {
		if (task) {
			editingTask = task;
			taskTitle = task.title;
			taskDescription = task.description || '';
			taskStatus = task.status as 'todo' | 'in_progress' | 'done';
			taskDueDate = task.dueDate || '';
		} else {
			editingTask = null;
			taskTitle = '';
			taskDescription = '';
			taskStatus = 'todo';
			taskDueDate = '';
		}
		showTaskModal = true;
	}

	async function saveTask() {
		if (!selectedProject) return;

		if (editingTask) {
			await updateTask(editingTask.id, {
				title: taskTitle,
				description: taskDescription || null,
				status: taskStatus,
				dueDate: taskDueDate || null
			});
		} else {
			await createTask(
				selectedProject.id,
				taskTitle,
				taskDescription || null,
				taskStatus,
				taskDueDate || null
			);
		}

		showTaskModal = false;
	}

	async function toggleTaskStatus(task: Task) {
		// Cycle through: todo -> in_progress -> done -> todo
		const statusOrder = ['todo', 'in_progress', 'done'] as const;
		const currentIndex = statusOrder.indexOf(task.status as (typeof statusOrder)[number]);
		const nextIndex = (currentIndex + 1) % statusOrder.length;
		const newStatus = statusOrder[nextIndex];
		await updateTask(task.id, { status: newStatus });
	}

	function getTaskTotalMinutes(task: Task): number {
		return task.timelogs?.reduce((sum, log) => sum + log.minutes, 0) ?? 0;
	}

	async function deleteTask(taskId: string) {
		if (!confirm('Delete this task and all its time logs?')) return;

		await deleteTaskMutation(taskId);
		selectedTask = null;
	}

	function selectTask(task: Task) {
		selectedTask = task;
	}

	async function openTimeLogModal(log?: TimeLog) {
		if (log) {
			editingTimeLog = log;
			timeLogMinutes = log.minutes;
			timeLogNote = log.note || '';
		} else {
			editingTimeLog = null;
			timeLogMinutes = 30;
			timeLogNote = '';
		}
		showTimeLogModal = true;
	}

	async function saveTimeLog() {
		if (editingTimeLog) {
			await updateTimeLog(editingTimeLog.id, {
				minutes: timeLogMinutes,
				note: timeLogNote || null
			});
		} else {
			if (!selectedTask) return;
			await createTimeLog(selectedTask.id, timeLogMinutes, timeLogNote || null);
		}
		showTimeLogModal = false;
	}

	async function deleteTimeLog(timeLogId: string) {
		if (!confirm('Delete this time log?')) return;
		await deleteTimeLogMutation(timeLogId);
	}

	function formatMinutes(minutes: number): string {
		const hours = Math.floor(minutes / 60);
		const mins = minutes % 60;
		if (hours === 0) return `${mins}m`;
		if (mins === 0) return `${hours}h`;
		return `${hours}h ${mins}m`;
	}

	function formatDate(dateStr: string): string {
		return new Date(dateStr).toLocaleDateString();
	}
</script>

{#if projectsQuery.isLoading}
	<div class="loading-state">
		<p>Loading projects...</p>
	</div>
{:else if projectsQuery.error}
	<div class="error-state">
		<p>Error loading projects: {projectsQuery.error}</p>
	</div>
{:else}
	<div class="app-layout">
		<!-- Sidebar -->
		<aside class="sidebar">
			<div class="sidebar-header">
				<h1>Projects</h1>
				<button class="btn btn-primary btn-sm" onclick={() => openProjectModal()}>+ New</button>
			</div>
			<nav class="sidebar-content">
				{#each projects as project}
					<div
						class="project-item"
						class:active={selectedProject?.id === project.id}
						class:archived={project.archived}
						onclick={() => selectProject(project.id)}
						onkeydown={(e) => e.key === 'Enter' && selectProject(project.id)}
						role="button"
						tabindex="0"
					>
						<span style="flex: 1">{project.name}</span>
						{#if project.archived}
							<span style="font-size: 0.75rem; opacity: 0.7">(archived)</span>
						{/if}
					</div>
				{/each}
				{#if projects.length === 0}
					<div class="empty-state">
						<p>No projects yet</p>
					</div>
				{/if}
			</nav>
		</aside>

		<!-- Main Content -->
		<main class="main-content">
			{#if selectedProject}
				<div
					style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem;"
				>
					<div>
						<h2 style="font-size: 1.5rem; font-weight: 600;">{selectedProject.name}</h2>
						{#if selectedProject.description}
							<p style="color: var(--color-text-secondary); margin-top: 0.25rem;">
								{selectedProject.description}
							</p>
						{/if}
					</div>
					<div style="display: flex; gap: 0.5rem;">
						<button
							class="btn btn-secondary btn-sm"
							onclick={() => openProjectModal(selectedProject!)}
						>
							Edit
						</button>
						<button
							class="btn btn-secondary btn-sm"
							onclick={() => archiveProject(selectedProject!.id, !selectedProject!.archived)}
						>
							{selectedProject.archived ? 'Unarchive' : 'Archive'}
						</button>
						<button
							class="btn btn-danger btn-sm"
							onclick={() => deleteProject(selectedProject!.id)}
						>
							Delete
						</button>
						<a href="/reports?project={selectedProject.id}" class="btn btn-secondary btn-sm">
							Reports
						</a>
					</div>
				</div>

				<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem;">
					<!-- Task List -->
					<div>
						<div
							style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;"
						>
							<h3>Tasks</h3>
							<button class="btn btn-primary btn-sm" onclick={() => openTaskModal()}>+ Add Task</button
							>
						</div>

						<div class="task-list">
							{#each tasks as task}
								{@const totalTime = getTaskTotalMinutes(task)}
								<div
									class="task-item"
									class:done={task.status === 'done'}
									class:selected={selectedTask?.id === task.id}
									onclick={() => selectTask(task)}
									onkeydown={(e) => e.key === 'Enter' && selectTask(task)}
									role="button"
									tabindex="0"
								>
									<button
										class="status-toggle status-{task.status}"
										onclick={(e) => {
											e.stopPropagation();
											toggleTaskStatus(task);
										}}
										title="Click to change status"
									>
										{#if task.status === 'todo'}○{:else if task.status === 'in_progress'}◐{:else}●{/if}
									</button>
									<div class="task-content">
										<div class="task-title">{task.title}</div>
										<div class="task-meta">
											<span class="status-badge status-{task.status}">
												{task.status.replace('_', ' ')}
											</span>
											{#if totalTime > 0}
												<span class="time-badge">{formatMinutes(totalTime)}</span>
											{/if}
											{#if task.dueDate}
												<span>Due: {formatDate(task.dueDate)}</span>
											{/if}
										</div>
									</div>
								</div>
							{/each}
							{#if tasks.length === 0}
								<div class="empty-state">
									<p>No tasks yet. Create one to get started!</p>
								</div>
							{/if}
						</div>
					</div>

					<!-- Task Detail -->
					<div>
						{#if selectedTask}
							<div class="detail-panel">
								<div class="detail-header">
									<h3>{selectedTask.title}</h3>
									<div style="display: flex; gap: 0.5rem;">
										<button
											class="btn btn-secondary btn-sm"
											onclick={() => openTaskModal(selectedTask!)}
										>
											Edit
										</button>
										<button
											class="btn btn-danger btn-sm"
											onclick={() => deleteTask(selectedTask!.id)}
										>
											Delete
										</button>
									</div>
								</div>

								{#if selectedTask.description}
									<p style="margin-bottom: 1rem; color: var(--color-text-secondary);">
										{selectedTask.description}
									</p>
								{/if}

								<div style="display: flex; gap: 1rem; margin-bottom: 1.5rem;">
									<div>
										<label class="form-group label">Status</label>
										<span class="status-badge status-{selectedTask.status}">
											{selectedTask.status.replace('_', ' ')}
										</span>
									</div>
									{#if selectedTask.dueDate}
										<div>
											<label class="form-group label">Due Date</label>
											<span>{formatDate(selectedTask.dueDate)}</span>
										</div>
									{/if}
								</div>

								<!-- Time Logs Section -->
								<div>
									<div
										style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;"
									>
										<h4>Time Logs</h4>
										<button class="btn btn-primary btn-sm" onclick={() => openTimeLogModal()}
											>+ Log Time</button
										>
									</div>

									{#if taskTimeLogs.length > 0}
										<div class="card" style="padding: 0;">
											{#each taskTimeLogs as log}
												<div class="time-log-item">
													<div
														style="flex: 1; cursor: pointer;"
														onclick={() => openTimeLogModal(log)}
														title="Click to edit"
													>
														<strong>{formatMinutes(log.minutes)}</strong>
														{#if log.note}
															<span style="color: var(--color-text-secondary); margin-left: 0.5rem;">
																- {log.note}
															</span>
														{/if}
														<div style="font-size: 0.75rem; color: var(--color-text-secondary);">
															{formatDate(log.date)}
														</div>
													</div>
													<div style="display: flex; gap: 0.25rem;">
														<button class="btn-icon" onclick={() => openTimeLogModal(log)} title="Edit">
															&#x270E;
														</button>
														<button class="btn-icon" onclick={() => deleteTimeLog(log.id)} title="Delete">
															&#x2715;
														</button>
													</div>
												</div>
											{/each}
										</div>
										<div style="margin-top: 0.5rem; font-weight: 500;">
											Total: {formatMinutes(taskTimeLogs.reduce((sum, log) => sum + log.minutes, 0))}
										</div>
									{:else}
										<p style="color: var(--color-text-secondary);">No time logged yet.</p>
									{/if}
								</div>
							</div>
						{:else}
							<div class="empty-state">
								<p>Select a task to view details</p>
							</div>
						{/if}
					</div>
				</div>
			{:else}
				<div class="empty-state" style="padding-top: 5rem;">
					<h2 style="margin-bottom: 1rem;">Welcome to Todo App</h2>
					<p>Select a project from the sidebar or create a new one to get started.</p>
				</div>
			{/if}
		</main>
	</div>
{/if}

<!-- Project Modal -->
{#if showProjectModal}
	<div
		class="modal-overlay"
		onclick={() => (showProjectModal = false)}
		role="dialog"
		aria-modal="true"
	>
		<div class="modal" onclick={(e) => e.stopPropagation()}>
			<div class="modal-header">
				<h2>{editingProject ? 'Edit Project' : 'New Project'}</h2>
				<button class="btn-icon" onclick={() => (showProjectModal = false)}>&#x2715;</button>
			</div>
			<form
				onsubmit={(e) => {
					e.preventDefault();
					saveProject();
				}}
			>
				<div class="form-group">
					<label for="project-name">Name</label>
					<input
						id="project-name"
						type="text"
						class="input"
						bind:value={projectName}
						required
						maxlength="200"
					/>
				</div>
				<div class="form-group">
					<label for="project-description">Description</label>
					<textarea id="project-description" class="input" bind:value={projectDescription} rows="3"
					></textarea>
				</div>
				<div class="modal-actions">
					<button type="button" class="btn btn-secondary" onclick={() => (showProjectModal = false)}>
						Cancel
					</button>
					<button type="submit" class="btn btn-primary">Save</button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Task Modal -->
{#if showTaskModal}
	<div class="modal-overlay" onclick={() => (showTaskModal = false)} role="dialog" aria-modal="true">
		<div class="modal" onclick={(e) => e.stopPropagation()}>
			<div class="modal-header">
				<h2>{editingTask ? 'Edit Task' : 'New Task'}</h2>
				<button class="btn-icon" onclick={() => (showTaskModal = false)}>&#x2715;</button>
			</div>
			<form
				onsubmit={(e) => {
					e.preventDefault();
					saveTask();
				}}
			>
				<div class="form-group">
					<label for="task-title">Title</label>
					<input
						id="task-title"
						type="text"
						class="input"
						bind:value={taskTitle}
						required
						maxlength="200"
					/>
				</div>
				<div class="form-group">
					<label for="task-description">Description</label>
					<textarea id="task-description" class="input" bind:value={taskDescription} rows="3"
					></textarea>
				</div>
				<div class="form-group">
					<label for="task-status">Status</label>
					<select id="task-status" class="input" bind:value={taskStatus}>
						<option value="todo">Todo</option>
						<option value="in_progress">In Progress</option>
						<option value="done">Done</option>
					</select>
				</div>
				<div class="form-group">
					<label for="task-due-date">Due Date</label>
					<input id="task-due-date" type="date" class="input" bind:value={taskDueDate} />
				</div>
				<div class="modal-actions">
					<button type="button" class="btn btn-secondary" onclick={() => (showTaskModal = false)}>
						Cancel
					</button>
					<button type="submit" class="btn btn-primary">Save</button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Time Log Modal -->
{#if showTimeLogModal}
	<div
		class="modal-overlay"
		onclick={() => (showTimeLogModal = false)}
		role="dialog"
		aria-modal="true"
	>
		<div class="modal" onclick={(e) => e.stopPropagation()}>
			<div class="modal-header">
				<h2>{editingTimeLog ? 'Edit Time Log' : 'Log Time'}</h2>
				<button class="btn-icon" onclick={() => (showTimeLogModal = false)}>&#x2715;</button>
			</div>
			<form
				onsubmit={(e) => {
					e.preventDefault();
					saveTimeLog();
				}}
			>
				<div class="form-group">
					<label for="time-log-minutes">Minutes</label>
					<input
						id="time-log-minutes"
						type="number"
						class="input"
						bind:value={timeLogMinutes}
						min="1"
						required
					/>
				</div>
				<div class="form-group">
					<label for="time-log-note">Note (optional)</label>
					<textarea id="time-log-note" class="input" bind:value={timeLogNote} rows="2"></textarea>
				</div>
				<div class="modal-actions">
					<button
						type="button"
						class="btn btn-secondary"
						onclick={() => (showTimeLogModal = false)}
					>
						Cancel
					</button>
					<button type="submit" class="btn btn-primary">Save</button>
				</div>
			</form>
		</div>
	</div>
{/if}

<style>
	.loading-state,
	.error-state {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 50vh;
	}

	.error-state {
		color: var(--color-danger, #dc3545);
	}

	.status-toggle {
		width: 24px;
		height: 24px;
		border: none;
		background: none;
		font-size: 1.25rem;
		cursor: pointer;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		transition: transform 0.1s;
		flex-shrink: 0;
	}

	.status-toggle:hover {
		transform: scale(1.2);
	}

	.status-toggle.status-todo {
		color: var(--color-text-secondary, #666);
	}

	.status-toggle.status-in_progress {
		color: var(--color-warning, #f59e0b);
	}

	.status-toggle.status-done {
		color: var(--color-success, #10b981);
	}

	.time-badge {
		background: var(--color-bg-secondary, #f5f5f5);
		padding: 0.125rem 0.375rem;
		border-radius: 4px;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--color-text-secondary, #666);
	}
</style>
