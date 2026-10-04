import { db } from './client';

type AuthUser = { id: string; email: string };

// Auth state using Svelte 5 runes - must be used in component context
export function createAuthState() {
	let user = $state<AuthUser | null>(null);
	let isLoading = $state(true);
	let error = $state<string | null>(null);

	// Subscribe to auth state changes
	db.subscribeAuth((authState) => {
		if (authState.user) {
			user = {
				id: authState.user.id,
				email: authState.user.email ?? ''
			};
		} else {
			user = null;
		}
		isLoading = false;
		error = authState.error?.message ?? null;
	});

	return {
		get user() {
			return user;
		},
		get isLoading() {
			return isLoading;
		},
		get error() {
			return error;
		}
	} as const;
}

export async function sendMagicCode(email: string) {
	return db.auth.sendMagicCode({ email });
}

export async function signInWithMagicCode(email: string, code: string) {
	return db.auth.signInWithMagicCode({ email, code });
}

export async function signOut() {
	return db.auth.signOut();
}
