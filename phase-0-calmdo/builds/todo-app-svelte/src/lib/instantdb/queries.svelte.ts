import { db } from './client';
import type { AppSchema } from './schema';

type QueryResult<T> = {
	data: T | null;
	isLoading: boolean;
	error: string | null;
};

// Reactive query hook using Svelte 5 runes
export function useQuery<T>(query: object): QueryResult<T> {
	let data = $state<T | null>(null);
	let isLoading = $state(true);
	let error = $state<string | null>(null);

	$effect(() => {
		isLoading = true;
		error = null;

		const unsubscribe = db.subscribeQuery(query, (result) => {
			if (result.error) {
				error = result.error.message;
				data = null;
			} else {
				data = result.data as T;
				error = null;
			}
			isLoading = false;
		});

		return () => {
			unsubscribe();
		};
	});

	return {
		get data() {
			return data;
		},
		get isLoading() {
			return isLoading;
		},
		get error() {
			return error;
		}
	};
}

// Type helpers for query results
export type Project = {
	id: string;
	name: string;
	description?: string;
	archived: boolean;
	createdAt: string;
	updatedAt: string;
	owner?: { id: string; email: string };
	tasks?: Task[];
};

export type Task = {
	id: string;
	title: string;
	description?: string;
	status: string;
	priority: number;
	dueDate?: string;
	createdAt: string;
	updatedAt: string;
	project?: Project;
	timelogs?: TimeLog[];
};

export type TimeLog = {
	id: string;
	minutes: number;
	note?: string;
	date: string;
	createdAt: string;
	updatedAt: string;
	task?: Task;
};

export type ProjectsWithTasks = {
	projects: Project[];
};
