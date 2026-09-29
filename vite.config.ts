import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
	root: 'src/web',
	plugins: [react(), tailwindcss()],
	// shadcn/ui components import from "@/…", meaning src/web.
	resolve: { alias: { '@': fileURLToPath(new URL('./src/web', import.meta.url)) } },
	build: { outDir: '../../dist', emptyOutDir: true },
	server: {
		port: 5203,
		strictPort: true,
		// Only /api/… goes to Elysia: a bare '/api' prefix would also catch the UI's own api.ts module.
		proxy: { '^/api/': 'http://localhost:8103' }
	}
})
