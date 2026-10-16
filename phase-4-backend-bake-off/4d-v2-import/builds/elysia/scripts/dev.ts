// Development: the API (with --watch) and Vite's dev server, together. Ctrl-C stops both.
const procs = [
  Bun.spawn(['bun', '--watch', 'src/server/index.ts'], { stdout: 'inherit', stderr: 'inherit' }),
  Bun.spawn(['bunx', 'vite'], { stdout: 'inherit', stderr: 'inherit' }),
]
const stop = () => {
  for (const p of procs) p.kill('SIGTERM')
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
await Promise.race(procs.map((p) => p.exited))
stop()
export {}
