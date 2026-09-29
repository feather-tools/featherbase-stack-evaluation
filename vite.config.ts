import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
	root: 'src/web',
	plugins: [react()],
	build: { outDir: '../../dist', emptyOutDir: true },
	server: {
		port: 5203,
		strictPort: true,
		proxy: { '/api': 'http://localhost:8103' }
	}
})
