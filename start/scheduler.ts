/*
|--------------------------------------------------------------------------
| Scheduler
|--------------------------------------------------------------------------
|
| Scheduled jobs (@adonisjs/queue). The schedules are upserted when the web
| server starts; the worker runs them.
|
*/

import SweepStalledImports from '#jobs/sweep_stalled_imports'
import CleanPendingUploads from '#jobs/clean_pending_uploads'

await SweepStalledImports.schedule({}).id('sweep-stalled-imports').every('1m')
await CleanPendingUploads.schedule({}).id('clean-pending-uploads').cron('0 3 * * *')
