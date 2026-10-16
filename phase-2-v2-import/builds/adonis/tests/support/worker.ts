/**
 * A real queue worker, in this process, on the database adapter, so
 * functional and browser tests run imports the way production does (and
 * container swaps, such as a forced failure, reach the job). It mirrors what
 * `node ace queue:work` does.
 */
import app from '@adonisjs/core/services/app'
import { Worker } from '@boringnode/queue'

let worker: Worker | undefined
let running: Promise<void> | undefined

export async function startWorker() {
  if (worker) return
  const config = app.config.get<any>('queue')
  const queueManager = await app.container.make('queue.manager')
  const logger = await app.container.make('logger')
  const router = await app.container.make('router')
  router.commit()
  await queueManager.loadJobs()
  const adapters: Record<string, unknown> = {}
  for (const [name, adapter] of Object.entries<any>(config.adapters)) {
    adapters[name] = typeof adapter === 'function' ? adapter : await adapter.resolver(app)
  }
  worker = new Worker({
    ...config,
    autoLoadJobs: false,
    adapters,
    jobFactory: (jobClass: any) => app.container.make(jobClass),
    logger,
    worker: { ...config.worker, idleDelay: '100ms' },
  } as any)
  running = worker.start(['default'])
}

export async function stopWorker() {
  await worker?.stop()
  await running
  worker = undefined
  running = undefined
}
