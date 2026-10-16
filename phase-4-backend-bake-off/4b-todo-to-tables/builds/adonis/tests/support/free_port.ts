import { createServer } from 'node:net'

/**
 * Asks the OS for a free TCP port, so a test run never collides with the
 * dev server on 8101 (or another test run).
 */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, 'localhost', () => {
      const address = server.address()
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })
}
