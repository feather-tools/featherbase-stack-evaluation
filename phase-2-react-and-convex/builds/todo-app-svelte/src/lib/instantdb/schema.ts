import { i } from '@instantdb/core';

const _schema = i.schema({
	entities: {
		$users: i.entity({
			email: i.string().unique().indexed()
		}),
		projects: i.entity({
			name: i.string(),
			description: i.string().optional(),
			archived: i.boolean(),
			createdAt: i.string(),
			updatedAt: i.string()
		}),
		tasks: i.entity({
			title: i.string(),
			description: i.string().optional(),
			status: i.string(), // 'todo' | 'in_progress' | 'done'
			priority: i.number(),
			dueDate: i.string().optional(),
			createdAt: i.string(),
			updatedAt: i.string()
		}),
		timelogs: i.entity({
			minutes: i.number(),
			note: i.string().optional(),
			date: i.string(),
			createdAt: i.string(),
			updatedAt: i.string()
		})
	},
	links: {
		// User owns Projects
		projectOwner: {
			forward: { on: 'projects', has: 'one', label: 'owner' },
			reverse: { on: '$users', has: 'many', label: 'projects' }
		},
		// Project has many Tasks - cascade delete when project deleted
		projectTasks: {
			forward: { on: 'tasks', has: 'one', label: 'project', onDelete: 'cascade' },
			reverse: { on: 'projects', has: 'many', label: 'tasks' }
		},
		// Task has many TimeLogs - cascade delete when task deleted
		taskTimelogs: {
			forward: { on: 'timelogs', has: 'one', label: 'task', onDelete: 'cascade' },
			reverse: { on: 'tasks', has: 'many', label: 'timelogs' }
		}
	}
});

type _AppSchema = typeof _schema;
interface AppSchema extends _AppSchema {}
const schema: AppSchema = _schema;

export type { AppSchema };
export default schema;
