I want you to create a new project using SvelteKit
⸻

To-Do Application Specification

1. Domain Model

Project
	•	Fields
	•	id (uuid)
	•	name (string, required)
	•	description (string, optional)
	•	archived (boolean, default false)
	•	created_at, updated_at
	•	Rules
	•	Projects can be archived or deleted.
	•	Deleting a project deletes its tasks and time logs.

⸻

Task
	•	Fields
	•	id (uuid)
	•	project_id (fk)
	•	title (string, required)
	•	description (string, optional)
	•	status: todo | in_progress | done (default: todo)
	•	priority (integer, default 0)
	•	due_date (optional)
	•	created_at, updated_at
	•	Rules
	•	Tasks belong to exactly one project.
	•	Tasks can be reordered.
	•	Completed tasks can be reopened.

⸻

TimeLog
	•	Fields
	•	id (uuid)
	•	task_id (fk)
	•	minutes (integer > 0, required)
	•	note (string, optional)
	•	date (timestamp, default now)
	•	created_at, updated_at
	•	Rules
	•	Time logs can be created, edited, deleted.
	•	All time logs must belong to a task.

⸻

2. Core User Journeys (Happy Paths)
	1.	Create a project.
	2.	Create tasks inside a project.
	3.	Mark a task as complete.
	4.	Log time against a task.
	5.	View basic reports.

⸻

3. UI Defaults
	•	Sidebar list of projects.
	•	Main pane displays tasks for selected project.
	•	Task detail view includes status toggle, description, and time logs panel.

⸻

4. Validations
	•	Project name: required, max 200 chars.
	•	Task title: required, max 200 chars.
	•	TimeLog minutes: integer > 0.
	•	Deleting a project cascades to tasks + time logs.

⸻

5. Reporting

Project-level
	•	Total minutes across all tasks.
	•	Total minutes grouped by day or week.

Task-level
	•	Total minutes for the task.
	•	List of time logs (chronological).

⸻

6. Testing Requirements

End-to-End (Happy Paths)
	1.	Create project → create task → complete task.
	2.	Log time → verify reports update.
	3.	Delete project → verify cascading deletes.

Integration/Unit
	•	Validation logic.
	•	Task status transitions.
	•	Reporting queries.
	•	Cascading deletes.
	•	API/server input checks.

⸻

7. Non-Functional Defaults
	•	Single-user application.
	•	No advanced permissions.
	•	No offline mode.
	•	Real-time optional.
	•	All timestamps in UTC.

⸻

go ahead and complete everything - no need to ask for approval for this project as mentioned before in CLAUDE.md