import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig } from 'vite'

const apiPort = Number(process.env.PORT ?? 8104)

export default defineConfig({
  root: 'src/web',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src/web'),
      '@shared': path.resolve(import.meta.dirname, 'src/shared'),
    },
  },
  server: {
    port: Number(process.env.WEB_PORT ?? 5204),
    strictPort: true,
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
  build: { outDir: path.resolve(import.meta.dirname, 'dist'), emptyOutDir: true },
})
