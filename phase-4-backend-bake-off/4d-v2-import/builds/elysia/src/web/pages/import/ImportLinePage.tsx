// While an import runs: "<n> of <total> imported"; then its summary. The job is server-side,
// so closing this page changes nothing; reopening it picks up where the import is.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { api, unwrap } from '@/lib/api'

const route = getRouteApi('/imports/$importId')

export function ImportLinePage() {
  const { importId } = route.useParams()
  const qc = useQueryClient()
  const line = useQuery({
    queryKey: ['import', Number(importId)],
    queryFn: () => unwrap(api.imports({ importId: Number(importId) }).get()),
    // until the stored status is final: a line shown as stopped is recorded by the sweep moments later (F26)
    refetchInterval: (q) => (q.state.data && q.state.data.settled ? false : 500),
    refetchIntervalInBackground: true, // a tab left behind still learns the import is done
  })
  const status = line.data?.status
  const runAgain = useMutation({
    mutationFn: () => unwrap(api.imports({ importId: Number(importId) })['run-again'].post()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['import', Number(importId)] }),
  })
  useEffect(() => {
    if (status && status !== 'importing') {
      qc.invalidateQueries({ queryKey: ['modules'] })
      if (line.data?.tableId) {
        qc.invalidateQueries({ queryKey: ['records', line.data.tableId] })
        qc.invalidateQueries({ queryKey: ['table', line.data.tableId] })
      }
    }
  }, [status])
  if (line.error) return <p role="alert" className="text-bad">{line.error.message}</p>
  if (!line.data) return null
  const l = line.data
  return (
    <Card className="max-w-xl">
      <CardHeader><CardTitle>{l.status === 'done' ? 'Imported' : l.status === 'interrupted' ? 'Interrupted' : l.statusText} · {l.fileName}</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        {l.status === 'importing' && l.progress && (
          <>
            <Progress value={l.progress.total ? (100 * l.progress.done) / l.progress.total : 0} aria-label="Import progress" />
            <p role="status" className="text-sm">{l.statusText === 'Queued' ? 'Queued' : l.progress.text}</p>
          </>
        )}
        {l.status === 'done' && (
          <>
            <p role="status" className="text-lg font-medium">{l.summary}</p>
            <div className="flex flex-wrap gap-2">
              {l.tableId && (
                <Button asChild>
                  <Link to="/tables/$tableId" params={{ tableId: String(l.tableId) }}>Open table</Link>
                </Button>
              )}
              {l.rowsToFix && (
                <Button asChild variant="outline">
                  <Link to="/tables/$tableId" params={{ tableId: String(l.rowsToFix.tableId) }} search={{ tab: 'fix', importId: l.rowsToFix.importId }}>{l.rowsToFix.text}</Link>
                </Button>
              )}
            </div>
          </>
        )}
        {l.status === 'interrupted' && (
          <>
            <p role="alert" className="text-sm text-bad">{l.interruptedReason ?? 'The import stopped before it finished. Nothing was saved.'}</p>
            {l.canRunAgain && <Button className="justify-self-start" onClick={() => runAgain.mutate()} disabled={runAgain.isPending}>Run again</Button>}
            {l.offer && <Button asChild variant="outline" className="justify-self-start"><Link to="/tables/$tableId" params={{ tableId: String(l.offer.tableId) }}>{l.offer.label}</Link></Button>}
          </>
        )}
        {l.status === 'done' && l.changedSincePreview && <p className="text-sm text-warn">{l.changedSincePreview}</p>}
      </CardContent>
    </Card>
  )
}
