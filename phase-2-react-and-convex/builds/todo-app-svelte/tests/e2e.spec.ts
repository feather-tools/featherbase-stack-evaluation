import { test, expect } from '@playwright/test';

test.describe('Todo App E2E Tests', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto('/');
	});

	test.describe('Happy Path: Create project → create task → complete task', () => {
		test('should complete the full workflow', async ({ page }) => {
			// Create a new project
			await page.click('button:has-text("+ New")');
			await expect(page.locator('.modal')).toBeVisible();

			await page.fill('#project-name', 'Test Project');
			await page.fill('#project-description', 'A test project description');
			await page.click('button:has-text("Save")');

			// Wait for modal to close and project to appear
			await expect(page.locator('.modal')).not.toBeVisible();
			await expect(page.locator('.project-item:has-text("Test Project")')).toBeVisible();

			// Select the project
			await page.click('.project-item:has-text("Test Project")');
			await expect(page.locator('h2:has-text("Test Project")')).toBeVisible();

			// Create a task
			await page.click('button:has-text("+ Add Task")');
			await expect(page.locator('.modal')).toBeVisible();

			await page.fill('#task-title', 'Test Task');
			await page.fill('#task-description', 'A test task description');
			await page.click('button:has-text("Save")');

			// Wait for modal to close and task to appear
			await expect(page.locator('.modal')).not.toBeVisible();
			await expect(page.locator('.task-item:has-text("Test Task")')).toBeVisible();
			await expect(page.locator('.status-badge:has-text("todo")')).toBeVisible();

			// Complete the task
			await page.click('.task-item:has-text("Test Task") .task-checkbox');
			await expect(page.locator('.status-badge:has-text("done")')).toBeVisible();

			// Verify task can be reopened
			await page.click('.task-item:has-text("Test Task") .task-checkbox');
			await expect(page.locator('.status-badge:has-text("todo")')).toBeVisible();
		});
	});

	test.describe('Happy Path: Log time → verify reports update', () => {
		test('should log time and update reports', async ({ page }) => {
			// Create project and task first
			await page.click('button:has-text("+ New")');
			await page.fill('#project-name', 'Time Tracking Project');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			await page.click('.project-item:has-text("Time Tracking Project")');
			await page.click('button:has-text("+ Add Task")');
			await page.fill('#task-title', 'Tracked Task');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			// Select the task
			await page.click('.task-item:has-text("Tracked Task")');
			await expect(page.locator('.detail-panel')).toBeVisible();

			// Log time
			await page.click('button:has-text("+ Log Time")');
			await expect(page.locator('.modal')).toBeVisible();

			await page.fill('#time-log-minutes', '60');
			await page.fill('#time-log-note', 'Initial work');
			await page.click('button:has-text("Save")');

			// Verify time log appears
			await expect(page.locator('.modal')).not.toBeVisible();
			await expect(page.locator('text=1h')).toBeVisible();
			await expect(page.locator('text=Initial work')).toBeVisible();
			await expect(page.locator('text=Total: 1h')).toBeVisible();

			// Log more time
			await page.click('button:has-text("+ Log Time")');
			await page.fill('#time-log-minutes', '30');
			await page.fill('#time-log-note', 'More work');
			await page.click('button:has-text("Save")');

			await expect(page.locator('.modal')).not.toBeVisible();
			await expect(page.locator('text=Total: 1h 30m')).toBeVisible();

			// Navigate to reports
			await page.click('a:has-text("Reports")');
			await expect(page.locator('h2:has-text("Time Tracking Project - Reports")')).toBeVisible();
			await expect(page.locator('text=1h 30m')).toBeVisible();
		});
	});

	test.describe('Happy Path: Delete project → verify cascading deletes', () => {
		test('should cascade delete tasks and time logs', async ({ page }) => {
			// Create project with task and time log
			await page.click('button:has-text("+ New")');
			await page.fill('#project-name', 'Delete Test Project');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			await page.click('.project-item:has-text("Delete Test Project")');
			await page.click('button:has-text("+ Add Task")');
			await page.fill('#task-title', 'Task to Delete');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			await page.click('.task-item:has-text("Task to Delete")');
			await page.click('button:has-text("+ Log Time")');
			await page.fill('#time-log-minutes', '15');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			// Delete the project
			page.on('dialog', (dialog) => dialog.accept());
			await page.click('button:has-text("Delete")');

			// Verify project is gone
			await expect(page.locator('.project-item:has-text("Delete Test Project")')).not.toBeVisible();
			await expect(page.locator('text=Welcome to Todo App')).toBeVisible();
		});
	});

	test.describe('Validation Tests', () => {
		test('project name is required', async ({ page }) => {
			await page.click('button:has-text("+ New")');
			await expect(page.locator('.modal')).toBeVisible();

			// Try to submit without name
			await page.click('button:has-text("Save")');

			// Form should still be visible (HTML5 validation)
			await expect(page.locator('.modal')).toBeVisible();
		});

		test('task title is required', async ({ page }) => {
			// Create a project first
			await page.click('button:has-text("+ New")');
			await page.fill('#project-name', 'Validation Test Project');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			await page.click('.project-item:has-text("Validation Test Project")');
			await page.click('button:has-text("+ Add Task")');

			// Try to submit without title
			await page.click('button:has-text("Save")');

			// Form should still be visible
			await expect(page.locator('.modal')).toBeVisible();
		});
	});

	test.describe('Task Status Transitions', () => {
		test('task can transition through all statuses', async ({ page }) => {
			// Create project and task
			await page.click('button:has-text("+ New")');
			await page.fill('#project-name', 'Status Test Project');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			await page.click('.project-item:has-text("Status Test Project")');
			await page.click('button:has-text("+ Add Task")');
			await page.fill('#task-title', 'Status Test Task');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			// Verify initial status is todo
			await expect(page.locator('.status-badge:has-text("todo")')).toBeVisible();

			// Select task and edit to in_progress
			await page.click('.task-item:has-text("Status Test Task")');
			await page.click('.detail-panel button:has-text("Edit")');
			await page.selectOption('#task-status', 'in_progress');
			await page.click('button:has-text("Save")');

			await expect(page.locator('.modal')).not.toBeVisible();
			await expect(page.locator('.status-badge:has-text("in progress")')).toBeVisible();

			// Edit to done
			await page.click('.detail-panel button:has-text("Edit")');
			await page.selectOption('#task-status', 'done');
			await page.click('button:has-text("Save")');

			await expect(page.locator('.modal')).not.toBeVisible();
			await expect(page.locator('.task-list .status-badge:has-text("done")')).toBeVisible();
		});
	});

	test.describe('Project Archive', () => {
		test('project can be archived and unarchived', async ({ page }) => {
			// Create project
			await page.click('button:has-text("+ New")');
			await page.fill('#project-name', 'Archive Test Project');
			await page.click('button:has-text("Save")');
			await expect(page.locator('.modal')).not.toBeVisible();

			await page.click('.project-item:has-text("Archive Test Project")');

			// Archive the project
			await page.click('button:has-text("Archive")');
			await expect(page.locator('.project-item.archived:has-text("Archive Test Project")')).toBeVisible();
			await expect(page.locator('button:has-text("Unarchive")')).toBeVisible();

			// Unarchive the project
			await page.click('button:has-text("Unarchive")');
			await expect(page.locator('.project-item:not(.archived):has-text("Archive Test Project")')).toBeVisible();
			await expect(page.locator('button:has-text("Archive")')).toBeVisible();
		});
	});
});
