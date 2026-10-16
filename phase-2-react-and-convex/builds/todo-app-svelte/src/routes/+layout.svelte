<script lang="ts">
	import favicon from '$lib/assets/favicon.svg';
	import '../app.css';
	import Auth from '$lib/components/Auth.svelte';
	import { createAuthState, signOut } from '$lib/instantdb/auth.svelte';

	let { children } = $props();

	const auth = createAuthState();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Todo App</title>
</svelte:head>

{#if auth.isLoading}
	<div class="loading-screen">
		<p>Loading...</p>
	</div>
{:else if !auth.user}
	<Auth />
{:else}
	<div class="app-wrapper">
		<header class="app-header">
			<span class="user-email">{auth.user.email}</span>
			<button class="btn btn-secondary btn-sm" onclick={() => signOut()}>Sign Out</button>
		</header>
		{@render children()}
	</div>
{/if}

<style>
	.loading-screen {
		min-height: 100vh;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.app-wrapper {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
	}

	.app-header {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		gap: 1rem;
		padding: 0.5rem 1rem;
		background: var(--color-bg-secondary, #f5f5f5);
		border-bottom: 1px solid var(--color-border, #e0e0e0);
	}

	.user-email {
		font-size: 0.875rem;
		color: var(--color-text-secondary, #666);
	}
</style>
