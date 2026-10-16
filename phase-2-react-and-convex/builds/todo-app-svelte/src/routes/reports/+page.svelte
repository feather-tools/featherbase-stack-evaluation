<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { useQuery, type Project, type Task, type TimeLog } from '$lib/instantdb/queries.svelte';
	import { createAuthState } from '$lib/instantdb/auth.svelte';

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

	// URL params
	const selectedProjectId = $derived($page.url.searchParams.get('project'));
	const groupBy = $derived($page.url.searchParams.get('groupBy') || 'day');

	// Derive data
	const projects = $derived(projectsQuery.data?.projects ?? []);
	const selectedProject = $derived(projects.find((p) => p.id === selectedProjectId) ?? null);

	// Compute aggregations client-side
	const allTimelogs = $derived(
		projects.flatMap((p) => p.tasks?.flatMap((t) => t.timelogs?.map((tl) => ({ ...tl, task: t, project: p })) ?? []) ?? [])
	);

	const selectedTimelogs = $derived(
		selectedProject
			? selectedProject.tasks?.flatMap((t) => t.timelogs?.map((tl) => ({ ...tl, task: t })) ?? []) ?? []
			: allTimelogs
	);

	const totalMinutes = $derived(selectedTimelogs.reduce((sum, log) => sum + log.minutes, 0));

	const projectCount = $derived(projects.length);

	const taskCount = $derived(
		selectedProject
			? selectedProject.tasks?.length ?? 0
			: projects.reduce((sum, p) => sum + (p.tasks?.length ?? 0), 0)
	);

	const completedTasks = $derived(
		selectedProject
			? selectedProject.tasks?.filter((t) => t.status === 'done').length ?? 0
			: undefined
	);

	// Group timelogs by period
	const byPeriod = $derived(() => {
		if (!selectedProject) return [];

		const logs = selectedTimelogs;
		const grouped = new Map<string, number>();

		for (const log of logs) {
			const date = new Date(log.date);
			let periodKey: string;

			if (groupBy === 'week') {
				// Get start of week (Monday)
				const day = date.getDay();
				const diff = date.getDate() - day + (day === 0 ? -6 : 1);
				const weekStart = new Date(date.setDate(diff));
				periodKey = weekStart.toISOString().split('T')[0];
			} else {
				periodKey = date.toISOString().split('T')[0];
			}

			grouped.set(periodKey, (grouped.get(periodKey) ?? 0) + log.minutes);
		}

		return Array.from(grouped.entries())
			.map(([period, minutes]) => ({ period, minutes }))
			.sort((a, b) => b.period.localeCompare(a.period));
	});

	// Task summaries for project view
	const taskSummaries = $derived(() => {
		if (!selectedProject) return [];

		return (selectedProject.tasks ?? []).map((task) => ({
			task,
			totalMinutes: task.timelogs?.reduce((sum, log) => sum + log.minutes, 0) ?? 0,
			logCount: task.timelogs?.length ?? 0
		})).sort((a, b) => b.totalMinutes - a.totalMinutes);
	});

	// Project summaries for all-projects view
	const projectSummaries = $derived(() => {
		if (selectedProject) return [];

		return projects.map((project) => {
			const tasks = project.tasks ?? [];
			const timelogs = tasks.flatMap((t) => t.timelogs ?? []);
			return {
				project,
				taskCount: tasks.length,
				completedTasks: tasks.filter((t) => t.status === 'done').length,
				totalMinutes: timelogs.reduce((sum, log) => sum + log.minutes, 0)
			};
		}).sort((a, b) => b.totalMinutes - a.totalMinutes);
	});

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

	async function selectProject(projectId: string | null) {
		if (projectId) {
			await goto(`/reports?project=${projectId}&groupBy=${groupBy}`);
		} else {
			await goto(`/reports?groupBy=${groupBy}`);
		}
	}

	async function changeGroupBy(value: string) {
		if (selectedProject) {
			await goto(`/reports?project=${selectedProject.id}&groupBy=${value}`);
		} else {
			await goto(`/reports?groupBy=${value}`);
		}
	}
</script>

{#if projectsQuery.isLoading}
	<div class="loading-state">
		<p>Loading reports...</p>
	</div>
{:else if projectsQuery.error}
	<div class="error-state">
		<p>Error loading reports: {projectsQuery.error}</p>
	</div>
{:else}
	<div class="app-layout">
		<!-- Sidebar -->
		<aside class="sidebar">
			<div class="sidebar-header">
				<h1>Reports</h1>
				<a href="/" class="btn btn-secondary btn-sm">Back</a>
			</div>
			<nav class="sidebar-content">
				<div
					class="project-item"
					class:active={!selectedProject}
					onclick={() => selectProject(null)}
					onkeydown={(e) => e.key === 'Enter' && selectProject(null)}
					role="button"
					tabindex="0"
				>
					All Projects
				</div>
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
					</div>
				{/each}
			</nav>
		</aside>

		<!-- Main Content -->
		<main class="main-content">
			<div style="margin-bottom: 1.5rem;">
				<h2 style="font-size: 1.5rem; font-weight: 600; margin-bottom: 0.5rem;">
					{selectedProject ? selectedProject.name : 'All Projects'} - Reports
				</h2>
			</div>

			<!-- Summary Stats -->
			<div
				style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 2rem;"
			>
				<div class="stat-card">
					<div class="stat-value">{formatMinutes(totalMinutes)}</div>
					<div class="stat-label">Total Time Logged</div>
				</div>
				{#if !selectedProject}
					<div class="stat-card">
						<div class="stat-value">{projectCount}</div>
						<div class="stat-label">Projects</div>
					</div>
				{/if}
				<div class="stat-card">
					<div class="stat-value">{taskCount}</div>
					<div class="stat-label">Tasks</div>
				</div>
				{#if selectedProject && completedTasks !== undefined}
					<div class="stat-card">
						<div class="stat-value">{completedTasks}</div>
						<div class="stat-label">Completed</div>
					</div>
				{/if}
			</div>

			{#if selectedProject}
				<!-- Project Report -->
				<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem;">
					<!-- Time by Period -->
					<div class="card">
						<div
							style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;"
						>
							<h3>Time by Period</h3>
							<select
								class="input"
								style="width: auto;"
								value={groupBy}
								onchange={(e) => changeGroupBy((e.target as HTMLSelectElement).value)}
							>
								<option value="day">By Day</option>
								<option value="week">By Week</option>
							</select>
						</div>

						{#if byPeriod().length > 0}
							<div style="max-height: 300px; overflow-y: auto;">
								{#each byPeriod() as period}
									<div
										style="display: flex; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid var(--color-border);"
									>
										<span>{formatDate(period.period)}</span>
										<strong>{formatMinutes(period.minutes)}</strong>
									</div>
								{/each}
							</div>
						{:else}
							<p style="color: var(--color-text-secondary);">No time logged yet.</p>
						{/if}
					</div>

					<!-- Time by Task -->
					<div class="card">
						<h3 style="margin-bottom: 1rem;">Time by Task</h3>

						{#if taskSummaries().length > 0}
							<div style="max-height: 300px; overflow-y: auto;">
								{#each taskSummaries() as taskSummary}
									<div
										style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0; border-bottom: 1px solid var(--color-border);"
									>
										<div>
											<div
												class:done={taskSummary.task.status === 'done'}
												style:text-decoration={taskSummary.task.status === 'done'
													? 'line-through'
													: 'none'}
											>
												{taskSummary.task.title}
											</div>
											<div style="font-size: 0.75rem; color: var(--color-text-secondary);">
												{taskSummary.logCount} log{taskSummary.logCount !== 1 ? 's' : ''}
											</div>
										</div>
										<strong>{formatMinutes(taskSummary.totalMinutes)}</strong>
									</div>
								{/each}
							</div>
						{:else}
							<p style="color: var(--color-text-secondary);">No tasks in this project.</p>
						{/if}
					</div>
				</div>
			{:else}
				<!-- All Projects Report -->
				<div class="card">
					<h3 style="margin-bottom: 1rem;">Projects Overview</h3>

					{#if projectSummaries().length > 0}
						<div style="overflow-x: auto;">
							<table style="width: 100%; border-collapse: collapse;">
								<thead>
									<tr style="text-align: left; border-bottom: 2px solid var(--color-border);">
										<th style="padding: 0.75rem 0;">Project</th>
										<th style="padding: 0.75rem 0;">Tasks</th>
										<th style="padding: 0.75rem 0;">Completed</th>
										<th style="padding: 0.75rem 0; text-align: right;">Time Logged</th>
									</tr>
								</thead>
								<tbody>
									{#each projectSummaries() as summary}
										<tr style="border-bottom: 1px solid var(--color-border);">
											<td style="padding: 0.75rem 0;">
												<a
													href="/reports?project={summary.project.id}"
													style="color: var(--color-primary); text-decoration: none;"
												>
													{summary.project.name}
												</a>
												{#if summary.project.archived}
													<span style="font-size: 0.75rem; opacity: 0.7;"> (archived)</span>
												{/if}
											</td>
											<td style="padding: 0.75rem 0;">{summary.taskCount}</td>
											<td style="padding: 0.75rem 0;">{summary.completedTasks}</td>
											<td style="padding: 0.75rem 0; text-align: right; font-weight: 500;">
												{formatMinutes(summary.totalMinutes)}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						<p style="color: var(--color-text-secondary);">No projects yet.</p>
					{/if}
				</div>
			{/if}
		</main>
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
</style>
