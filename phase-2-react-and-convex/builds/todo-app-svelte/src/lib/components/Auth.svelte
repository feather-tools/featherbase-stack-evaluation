<script lang="ts">
	import { sendMagicCode, signInWithMagicCode } from '$lib/instantdb/auth.svelte';

	let email = $state('');
	let code = $state('');
	let step = $state<'email' | 'code'>('email');
	let isLoading = $state(false);
	let error = $state<string | null>(null);

	async function handleSendCode(e: Event) {
		e.preventDefault();
		if (!email.trim()) return;

		isLoading = true;
		error = null;

		try {
			await sendMagicCode(email.trim());
			step = 'code';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to send code';
		} finally {
			isLoading = false;
		}
	}

	async function handleVerifyCode(e: Event) {
		e.preventDefault();
		if (!code.trim()) return;

		isLoading = true;
		error = null;

		try {
			await signInWithMagicCode(email.trim(), code.trim());
		} catch (err) {
			error = err instanceof Error ? err.message : 'Invalid code';
		} finally {
			isLoading = false;
		}
	}

	function handleBack() {
		step = 'email';
		code = '';
		error = null;
	}
</script>

<div class="auth-container">
	<div class="auth-card">
		<h1>Todo App</h1>
		<p class="subtitle">Sign in to manage your projects</p>

		{#if step === 'email'}
			<form onsubmit={handleSendCode}>
				<div class="form-group">
					<label for="email">Email</label>
					<input
						id="email"
						type="email"
						class="input"
						bind:value={email}
						placeholder="you@example.com"
						required
						disabled={isLoading}
					/>
				</div>

				{#if error}
					<p class="error">{error}</p>
				{/if}

				<button type="submit" class="btn btn-primary" disabled={isLoading || !email.trim()}>
					{isLoading ? 'Sending...' : 'Send Magic Code'}
				</button>
			</form>
		{:else}
			<form onsubmit={handleVerifyCode}>
				<p class="info">We sent a code to <strong>{email}</strong></p>

				<div class="form-group">
					<label for="code">Verification Code</label>
					<input
						id="code"
						type="text"
						class="input"
						bind:value={code}
						placeholder="Enter 6-digit code"
						required
						disabled={isLoading}
						autocomplete="one-time-code"
					/>
				</div>

				{#if error}
					<p class="error">{error}</p>
				{/if}

				<button type="submit" class="btn btn-primary" disabled={isLoading || !code.trim()}>
					{isLoading ? 'Verifying...' : 'Sign In'}
				</button>

				<button type="button" class="btn btn-secondary" onclick={handleBack} disabled={isLoading}>
					Back
				</button>
			</form>
		{/if}
	</div>
</div>

<style>
	.auth-container {
		min-height: 100vh;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
		background: var(--color-bg-secondary, #f5f5f5);
	}

	.auth-card {
		background: var(--color-bg, white);
		padding: 2rem;
		border-radius: 8px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
		width: 100%;
		max-width: 400px;
	}

	h1 {
		margin: 0 0 0.5rem;
		font-size: 1.5rem;
		text-align: center;
	}

	.subtitle {
		color: var(--color-text-secondary, #666);
		text-align: center;
		margin-bottom: 1.5rem;
	}

	.info {
		background: var(--color-bg-secondary, #f5f5f5);
		padding: 0.75rem;
		border-radius: 4px;
		margin-bottom: 1rem;
		font-size: 0.9rem;
	}

	.form-group {
		margin-bottom: 1rem;
	}

	label {
		display: block;
		margin-bottom: 0.25rem;
		font-weight: 500;
		font-size: 0.9rem;
	}

	.error {
		color: var(--color-danger, #dc3545);
		font-size: 0.875rem;
		margin-bottom: 1rem;
	}

	button {
		width: 100%;
		margin-bottom: 0.5rem;
	}

	button:last-child {
		margin-bottom: 0;
	}
</style>
