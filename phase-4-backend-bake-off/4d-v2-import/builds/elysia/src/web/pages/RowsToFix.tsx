// A table's Rows to fix: waiting rows with their problems, fixed one at a time or in groups.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { Download } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, ApiError, unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'

const route = getRouteApi('/tables/$tableId')
type View = Awaited<ReturnType<typeof load>>
type Row = View['rows'][number]
const load = (tableId: number, q: { importId?: number; problem?: string; status?: 'open' | 'discarded'; assignee?: string }) =>
  unwrap(api.tables({ tableId })['rows-to-fix'].get({ query: q }))

export function RowsToFix({ tableId }: { tableId: number }) {
  const search = route.useSearch()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const filter = { importId: search.importId, problem: search.problem, status: search.status === 'discarded' ? 'discarded' as const : undefined, assignee: search.assignee }
  const view = useQuery({ queryKey: ['rows-to-fix', tableId, filter], queryFn: () => load(tableId, filter) })
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const canFixAny = (view.data?.rows ?? []).some((r) => r.canFix)
  // only people who can fix the rows can be assigned them, and only they see the list
  const people = useQuery({ queryKey: ['assignees', tableId], queryFn: () => unwrap(api.tables({ tableId })['rows-to-fix'].assignees.get()), enabled: canFixAny })
  const assign = useMutation({
    mutationFn: (userId: string | null) => unwrap(api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: [...selected], userId })),
    onSuccess: (r) => { toast.success(`${r.assigned} assigned.`); refresh() },
    onError: (e) => toast.error(e.message),
  })
  const setFilter = (patch: Partial<typeof search>) => navigate({ to: '/tables/$tableId', params: { tableId: String(tableId) }, search: { ...search, ...patch, tab: 'fix' } })
  const refresh = () => {
    setSelected(new Set())
    qc.invalidateQueries({ queryKey: ['rows-to-fix', tableId] })
    qc.invalidateQueries({ queryKey: ['table', tableId] })
    qc.invalidateQueries({ queryKey: ['records', tableId] })
  }
  if (view.error) return <p role="alert" className="text-bad">{view.error.message}</p>
  if (!view.data) return <p className="text-muted-foreground">Loading…</p>
  const v = view.data
  const exportUrl = `/api/tables/${tableId}/rows-to-fix/export?${new URLSearchParams(Object.entries(filter).filter(([, x]) => x !== undefined).map(([k, x]) => [k, String(x)]))}`
  const select = 'h-8 rounded-md border bg-background px-2 text-sm'
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Filter by import" className={select} value={search.importId ?? ''} onChange={(e) => setFilter({ importId: e.target.value ? Number(e.target.value) : undefined })}>
          <option value="">All imports</option>
          {v.imports.map((i) => <option key={i.id} value={i.id}>From {i.fileName}</option>)}
        </select>
        <select aria-label="Filter by problem" className={select} value={search.problem ?? ''} onChange={(e) => setFilter({ problem: e.target.value || undefined })}>
          <option value="">All problems</option>
          {v.problems.map((p) => <option key={p.label} value={p.label}>{p.label} ({p.count})</option>)}
        </select>
        {people.data && (
          <select aria-label="Filter by person" className={select} value={search.assignee ?? ''} onChange={(e) => setFilter({ assignee: e.target.value || undefined })}>
            <option value="">Anyone</option>
            {people.data.map((p) => <option key={p.id} value={p.id}>Assigned to {p.name}</option>)}
          </select>
        )}
        <select aria-label="Status" className={select} value={search.status === 'discarded' ? 'discarded' : 'open'} onChange={(e) => setFilter({ status: e.target.value === 'discarded' ? 'discarded' : undefined })}>
          <option value="open">Open</option>
          <option value="discarded">Discarded</option>
        </select>
        <Button asChild size="sm" variant="outline" className="ml-auto">
          <a href={exportUrl} download><Download aria-hidden /> Export these rows</a>
        </Button>
      </div>
      {selected.size > 0 && people.data && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{selected.size} selected:</span>
          <select aria-label="Assign selected rows to" className={select} defaultValue="" onChange={(e) => { if (e.target.value) assign.mutate(e.target.value === 'nobody' ? null : e.target.value) }}>
            <option value="" disabled>Assign to…</option>
            {people.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="nobody">Nobody</option>
          </select>
        </div>
      )}
      {v.fixes.length > 0 && (
        <div className="grid gap-2 rounded-lg border p-3">
          <p className="text-sm font-medium">Fix a group at once {selected.size > 0 && <span className="font-normal text-muted-foreground">(applies to the {selected.size} selected rows)</span>}</p>
          {v.fixes.map((f) => <GroupFix key={`${f.kind}-${f.columnId}-${f.value ?? ''}`} tableId={tableId} fix={f} rowIds={selected.size ? [...selected] : undefined} onDone={refresh} />)}
        </div>
      )}
      {v.rows.length === 0 ? <p className="text-sm text-muted-foreground">{filter.status === 'discarded' ? 'No discarded rows.' : 'No rows are waiting.'}</p> : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                {!filter.status && <TableHead className="w-8"><span className="sr-only">Select</span></TableHead>}
                <TableHead>Row</TableHead>
                <TableHead>Problem</TableHead>
                {v.columns.map((c) => <TableHead key={c.id}>{c.name}</TableHead>)}
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {v.rows.map((r) => (
                <WaitingRow key={r.id} tableId={tableId} row={r} columns={v.columns} selectable={!filter.status}
                  selected={selected.has(r.id)} onSelect={(on) => setSelected((s) => { const n = new Set(s); on ? n.add(r.id) : n.delete(r.id); return n })} onChanged={refresh} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function GroupFix({ tableId, fix, rowIds, onDone }: { tableId: number; fix: View['fixes'][number]; rowIds?: number[]; onDone: () => void }) {
  const [value, setValue] = useState('')
  const apply = useMutation({
    mutationFn: () => unwrap(api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: fix.kind, columnId: fix.columnId, code: fix.code, value: fix.kind === 'fill' ? value : fix.value }, rowIds })),
    onSuccess: (r) => { toast.success(`${r.saved} saved${r.stillOpen ? `, ${r.stillOpen} still open` : ''}.`); onDone() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <span>{fix.column}: {fix.count} {fix.count === 1 ? 'row' : 'rows'}</span>
      <span className="flex items-center gap-2">
        {fix.kind === 'fill' && <Input className="h-8 w-44" placeholder="Fill all with…" aria-label={`Fill ${fix.column} with`} value={value} onChange={(e) => setValue(e.target.value)} />}
        <Button size="sm" onClick={() => apply.mutate()} disabled={apply.isPending || (fix.kind === 'fill' && !value.trim())}>{fix.kind === 'fill' ? (rowIds ? 'Fill selected' : 'Fill all') : fix.label}</Button>
      </span>
    </div>
  )
}

function WaitingRow({ tableId, row: r, columns, selectable, selected, onSelect, onChanged }: {
  tableId: number; row: Row; columns: View['columns']; selectable: boolean; selected: boolean; onSelect: (on: boolean) => void; onChanged: () => void
}) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [discarding, setDiscarding] = useState(false)
  // one edit is one save: Enter and then the field losing focus must not send it twice
  const inFlight = useRef(false)
  const [talking, setTalking] = useState(false)
  const [note, setNote] = useState('')
  const say = useMutation({
    mutationFn: () => unwrap(api.tables({ tableId })['rows-to-fix']({ rowId: r.id }).comments.post({ body: note })),
    onSuccess: () => { setNote(''); onChanged() },
    onError: (e) => toast.error(e.message),
  })
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: (cells: Record<string, string>) => unwrap(api.tables({ tableId })['rows-to-fix']({ rowId: r.id }).patch({ cells, version: r.version })),
    onSettled: () => { inFlight.current = false },
    onSuccess: (res) => {
      setDraft({})
      if (res.row.status !== 'open') toast.success(`Row ${r.rowNumber} ${res.row.status === 'added' ? 'added' : 'updated'}.`)
      onChanged()
    },
    // an import holding the table (423): my edit stays, to save again in a moment (V10);
    // anything else, such as someone else's change (409), shows the row as it now is
    onError: (e) => { toast.error(e.message); if (!(e instanceof ApiError && e.status === 423)) { setDraft({}); onChanged() } },
  })
  const discard = useMutation({
    mutationFn: () => unwrap(api.tables({ tableId })['rows-to-fix'].discard.post({ rowIds: [r.id], reason })),
    onSuccess: onChanged,
    onError: (e) => toast.error(e.message),
  })
  const commit = (key: string) => {
    if (inFlight.current || draft[key] === undefined || draft[key] === r.cells[key].shown) return
    inFlight.current = true
    save.mutate({ [key]: draft[key] })
  }
  return (
    <>
    <TableRow data-state={selected ? 'selected' : undefined}>
      {selectable && <TableCell><input type="checkbox" aria-label={`Select row ${r.rowNumber}`} checked={selected} onChange={(e) => onSelect(e.target.checked)} /></TableCell>}
      <TableCell className="tabular-nums text-muted-foreground">{r.rowNumber}</TableCell>
      <TableCell className="max-w-64 text-xs">
        {r.fitsNow ? <Badge className="bg-ok-bg text-ok">Fits now</Badge> : <span className="line-clamp-3 break-all" title={r.problemText}>{r.problemText}</span>}
      </TableCell>
      {columns.map((c) => {
        const key = String(c.id)
        const cell = r.cells[key]
        // hovering the cell shows the file's original value (and screen readers hear it)
        const original = cell.original !== undefined ? `In the file: ${cell.original || '(blank)'}` : undefined
        const hint = [cell.problem, original].filter(Boolean).join('\n') || undefined
        const describedBy = original ? `orig-${r.id}-${key}` : undefined
        return (
          <TableCell key={key} title={hint}>
            <Input className={cn('h-8 min-w-28', cell.problem && 'border-bad bg-bad-bg text-bad')} aria-label={`Row ${r.rowNumber} ${c.name}`}
              aria-invalid={Boolean(cell.problem)} aria-describedby={describedBy} title={hint} disabled={!r.canFix} readOnly={save.isPending} aria-busy={save.isPending}
              value={draft[key] ?? cell.shown} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
              onBlur={() => commit(key)} onKeyDown={(e) => e.key === 'Enter' && commit(key)} />
            {original && <span id={describedBy} className="sr-only">{original}</span>}
          </TableCell>
        )
      })}
      <TableCell>
        <Badge variant="secondary" className={cn(r.status === 'open' && 'bg-warn-bg text-warn')}>{r.status}</Badge>
        <span className="ml-1 text-xs text-muted-foreground">to be {r.action === 'add' ? 'added' : 'updated'}</span>
        {r.assignee && <span className="block text-xs text-muted-foreground">Assigned to {r.assignee}</span>}
        {r.discardedReason && <span className="block text-xs text-muted-foreground">{r.discardedReason}</span>}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <Button size="xs" variant="ghost" aria-expanded={talking} onClick={() => setTalking((t) => !t)}>Comments ({r.comments.length})</Button>
        {r.status === 'open' && r.canSave && r.fitsNow && <Button size="xs" onClick={() => save.mutate({})}>Save</Button>}
        {r.status === 'open' && r.canFix && !discarding && <Button size="xs" variant="ghost" onClick={() => setDiscarding(true)}>Discard</Button>}
        {discarding && (
          <span className="flex items-center gap-1">
            <Input className="h-7 w-40" placeholder="Why?" aria-label={`Reason to discard row ${r.rowNumber}`} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            <Button size="xs" onClick={() => discard.mutate()} disabled={!reason.trim()}>Discard</Button>
            <Button size="xs" variant="ghost" onClick={() => setDiscarding(false)}>Cancel</Button>
          </span>
        )}
      </TableCell>
    </TableRow>
    {talking && (
      <TableRow>
        <TableCell colSpan={columns.length + 5} className="bg-muted/40">
          <div className="grid max-w-xl gap-2 text-sm">
            {r.comments.length === 0 && <p className="text-muted-foreground">No comments yet.</p>}
            {r.comments.map((c, i) => <p key={i}><span className="font-medium">{c.by}</span> <span className="text-xs text-muted-foreground">{c.atText}</span><br />{c.body}</p>)}
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) say.mutate() }}>
              <Input className="h-8" placeholder="Write a comment" aria-label={`Comment on row ${r.rowNumber}`} value={note} onChange={(e) => setNote(e.target.value)} />
              <Button size="sm" type="submit" disabled={say.isPending || !note.trim()}>Comment</Button>
            </form>
          </div>
        </TableCell>
      </TableRow>
    )}
    </>
  )
}
