import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Ports come from configuration (the environment, or .env at the repository
// root): WEB_PORT for this dev server, PORT for the API it proxies to (the
// same variable the API listens on).
export default defineConfig(({ mode }) => {
	const env = { ...loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), ''), ...process.env }
	const webPort = Number(env.WEB_PORT || 5203)
	const apiPort = Number(env.PORT || 8103)
	return {
		root: 'src/web',
		plugins: [react(), tailwindcss()],
		// shadcn/ui components import from "@/…", meaning src/web.
		resolve: { alias: { '@': fileURLToPath(new URL('./src/web', import.meta.url)) } },
		build: { outDir: '../../dist', emptyOutDir: true },
		server: {
			port: webPort,
			strictPort: true,
			// Only /api/… goes to Elysia: a bare '/api' prefix would also catch the UI's own api.ts module.
			proxy: { '^/api/': `http://localhost:${apiPort}` }
		}
	}
})
