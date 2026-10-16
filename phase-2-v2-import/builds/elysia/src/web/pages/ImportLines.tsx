// Import history lines: a table's Imports tab and the app's Imports page share them.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import type { ImportLine } from '../../server/imports'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'

const STATUS_CLASS: Record<string, string> = { Done: 'bg-ok-bg text-ok', Interrupted: 'bg-bad-bg text-bad', Undone: 'bg-muted text-muted-foreground', Importing: 'bg-info-bg text-info', Queued: 'bg-info-bg text-info' }

export function ImportLines({ lines, showTable, onChanged }: { lines: ImportLine[]; showTable?: boolean; onChanged: () => void }) {
  if (!lines.length) return <p className="text-sm text-muted-foreground">No imports yet.</p>
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>File</TableHead>
            {showTable && <TableHead>Table</TableHead>}
            <TableHead>By</TableHead>
            <TableHead>When</TableHead>
            <TableHead>Counts</TableHead>
            <TableHead>Status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>{lines.map((l) => <Line key={l.id} line={l} showTable={showTable} onChanged={onChanged} />)}</TableBody>
      </Table>
    </div>
  )
}

function Line({ line: l, showTable, onChanged }: { line: ImportLine; showTable?: boolean; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const qc = useQueryClient()
  const warning = useQuery({
    queryKey: ['undo-warning', l.id],
    queryFn: () => unwrap(api.tables({ tableId: l.tableId! }).imports({ importId: l.id }).undo.get()),
    enabled: confirming && l.tableId !== null,
  })
  const undo = useMutation({
    mutationFn: () => unwrap(api.tables({ tableId: l.tableId! }).imports({ importId: l.id }).undo.post()),
    onSuccess: () => { toast.success('Import undone.'); qc.invalidateQueries(); onChanged() },
    onError: (e) => toast.error(e.message),
  })
  const runAgain = useMutation({
    mutationFn: () => unwrap(api.imports({ importId: l.id })['run-again'].post()),
    onSuccess: () => { qc.invalidateQueries(); onChanged() },
    onError: (e) => toast.error(e.message),
  })
  const fileUrl = showTable ? `/api/admin/imports/${l.id}/file` : `/api/tables/${l.tableId}/imports/${l.id}/file`
  return (
    <TableRow>
      <TableCell className="font-medium">{l.fileName}</TableCell>
      {showTable && <TableCell>{l.tableRemoved || !l.tableId ? <span>{l.tableName}{l.tableRemoved && <Badge variant="secondary" className="ml-2">table removed</Badge>}</span>
        : <Link className="underline-offset-2 hover:underline" to="/tables/$tableId" params={{ tableId: String(l.tableId) }}>{l.tableName}</Link>}</TableCell>}
      <TableCell>{l.by}</TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">{l.atText}</TableCell>
      <TableCell className="text-sm">
        {l.summary ?? l.progress?.text}
        {l.left && <span className="block text-xs text-muted-foreground">{l.left}</span>}
        {l.changedSincePreview && <span className="block text-xs text-warn">{l.changedSincePreview}</span>}
      </TableCell>
      <TableCell>
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_CLASS[l.statusText])}>{l.statusText}</span>
        {l.undone && <span className="block text-xs text-muted-foreground">{l.undone}</span>}
        {l.status === 'interrupted' && l.interruptedReason && <span className="block max-w-64 text-xs text-muted-foreground">{l.interruptedReason}</span>}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {l.canDownload && <Button asChild size="xs" variant="ghost"><a href={fileUrl} download>Download file</a></Button>}
        {l.canRunAgain && <Button size="xs" variant="outline" onClick={() => runAgain.mutate()} disabled={runAgain.isPending}>Run again</Button>}
        {l.canUndo && <Button size="xs" variant="outline" onClick={() => setConfirming(true)}>Undo</Button>}
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Undo the import of {l.fileName}?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="grid gap-1">{warning.data ? warning.data.lines.map((w) => <p key={w}>{w}</p>) : <p>Checking…</p>}</div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={!warning.data?.canUndo || undo.isPending} onClick={() => undo.mutate()}>Undo the import</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </TableCell>
    </TableRow>
  )
}
