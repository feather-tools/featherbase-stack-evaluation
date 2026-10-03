import { useEffect } from 'react'
import { router, usePoll } from '@inertiajs/react'
import { Link } from '@adonisjs/inertia/react'
import AppLayout from '~/layouts/app'
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card'
import { Progress } from '~/components/ui/progress'
import { Button } from '~/components/ui/button'
import { RequestButton } from '~/components/request_button'
import { importInto } from '~/components/import_history/import_lines'
import { useViewer } from '~/lib/viewer'
import { undoneText } from '@shared/history'

type Line = {
  id: number
  fileName: string
  tableName: string
  tableId: number | null
  status: 'importing' | 'done' | 'interrupted' | 'undone'
  totalRows: number
  processedRows: number
  added: number
  updated: number
  unchanged: number
  sentToFix: number
  moreToFix: number
  stopReason: string | null
  progressNote: string | null
  /** "No progress since 2 Oct 10:42." when the worker seems gone. */
  stalled: string | null
  canRunAgain: boolean
  /** "Someone took the name first": the table to import into instead (V13). */
  importInto: { tableId: number; name: string } | null
  /** Not started by a worker yet, or waiting for another import into its table. */
  queued: boolean
  /** Undone: by whom and when (H2). */
  undone: { by: string; at: string } | null
  createdBy: string
  createdAt: string
}

const n = (value: number) => value.toLocaleString('en-US')

/** An import while it runs ("<n> of 50,000 imported"), then its summary. */
export default function ImportShow({ line }: { line: Line }) {
  const viewer = useViewer()
  const running = line.status === 'importing'
  const poll = usePoll(1000, { only: ['line'] }, { autoStart: running })
  useEffect(() => {
    if (running) poll.start()
    else poll.stop()
  }, [running, poll])

  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl">
            {line.queued
              ? 'Queued'
              : running
                ? 'Importing'
                : line.status === 'done'
                  ? 'Imported'
                  : line.status === 'undone'
                    ? 'Undone'
                    : 'Interrupted'}{' '}
            {line.fileName}
          </h1>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {running && (
          <div className="grid gap-2" role="status">
            <Progress
              value={line.totalRows ? (100 * line.processedRows) / line.totalRows : 0}
              aria-label="Import progress"
            />
            <p>
              {line.queued
                ? (line.progressNote ?? 'Waiting for a worker to start it.')
                : (line.progressNote ??
                  `${n(line.processedRows)} of ${n(line.totalRows)} imported`)}
            </p>
            {line.stalled ? (
              <p className="text-sm text-warning">{line.stalled}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                You can close this page; the import carries on and its summary will be in the
                history.
              </p>
            )}
          </div>
        )}
        {line.status === 'done' && (
          <>
            <p className="text-lg" role="status">
              <strong>
                {[
                  line.added || (!line.updated && !line.unchanged) ? `${n(line.added)} added` : '',
                  line.updated ? `${n(line.updated)} updated` : '',
                  line.unchanged ? `${n(line.unchanged)} unchanged` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </strong>{' '}
              in “{line.tableName}”
            </p>
            {line.tableId && (
              <div className="flex flex-wrap items-center gap-3">
                <Button asChild>
                  <Link route="tables.show" routeParams={{ id: line.tableId }}>
                    Open table
                  </Link>
                </Button>
                {line.sentToFix > 0 && (
                  <Button asChild variant="outline">
                    <Link
                      route="tables.show"
                      routeParams={{ id: line.tableId }}
                      qs={{ tab: 'rows-to-fix', import: line.id }}
                    >
                      {n(line.sentToFix)} sent to Rows to fix
                    </Link>
                  </Button>
                )}
              </div>
            )}
            {line.moreToFix > 0 && (
              <p className="text-sm">
                {n(line.moreToFix)} more {line.moreToFix === 1 ? 'row' : 'rows'} went to Rows to fix
                because the table changed after the preview
              </p>
            )}
          </>
        )}
        {line.status === 'undone' && line.undone && (
          <div className="grid gap-1" role="status">
            <p>{undoneText(line.undone, viewer.timeZone)}</p>
            <p className="text-sm text-muted-foreground">
              It had {line.added.toLocaleString('en-US')} added
              {line.updated ? ` and ${line.updated.toLocaleString('en-US')} updated` : ''} in “
              {line.tableName}”.
            </p>
          </div>
        )}
        {line.status === 'interrupted' && (
          <div className="grid gap-3">
            <p role="alert" className="text-destructive">
              {line.stopReason ?? 'The import stopped. Nothing was saved.'}
            </p>
            {line.canRunAgain && (
              <RequestButton route="imports.run_again" id={line.id} onDone={() => router.reload()}>
                Run again
              </RequestButton>
            )}
            {line.importInto && (
              <Button variant="outline" className="w-fit" onClick={() => importInto(line.id)}>
                Import into {line.importInto.name}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

ImportShow.layout = [AppLayout]
