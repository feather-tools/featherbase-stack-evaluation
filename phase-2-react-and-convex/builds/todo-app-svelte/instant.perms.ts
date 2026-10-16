// InstantDB permission rules
// Run: npx instant-cli push perms -a <app-id> -t <token> -y

const rules = {
	projects: {
		allow: {
			// Only owner can view their projects
			view: "auth.id in data.ref('owner.id')",
			// Any authenticated user can create projects
			create: 'auth.id != null',
			// Only owner can update their projects
			update: "auth.id in data.ref('owner.id')",
			// Only owner can delete their projects
			delete: "auth.id in data.ref('owner.id')"
		}
	},
	tasks: {
		allow: {
			// Only project owner can view tasks
			view: "auth.id in data.ref('project.owner.id')",
			// Any authenticated user can create tasks
			create: 'auth.id != null',
			// Only project owner can update tasks
			update: "auth.id in data.ref('project.owner.id')",
			// Only project owner can delete tasks
			delete: "auth.id in data.ref('project.owner.id')"
		}
	},
	timelogs: {
		allow: {
			// Only task's project owner can view timelogs
			view: "auth.id in data.ref('task.project.owner.id')",
			// Any authenticated user can create timelogs
			create: 'auth.id != null',
			// Only task's project owner can update timelogs
			update: "auth.id in data.ref('task.project.owner.id')",
			// Only task's project owner can delete timelogs
			delete: "auth.id in data.ref('task.project.owner.id')"
		}
	}
};

export default rules;
