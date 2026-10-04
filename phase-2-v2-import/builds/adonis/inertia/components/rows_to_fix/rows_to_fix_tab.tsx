import { useState } from 'react'
import { router } from '@inertiajs/react'
import { client } from '~/client'
import { cn } from '~/lib/utils'
import { Button } from '~/components/ui/button'
import { Checkbox } from '~/components/ui/checkbox'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { NativeSelect } from '~/components/ui/native_select'
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import type { GroupFixOffer, RowsToFixPage, RowToFixView } from '@shared/rows_to_fix'
import { messageOf } from '~/components/import/use_import_review'
import { useViewer } from '~/lib/viewer'
import { formatWhen } from '@shared/history'

/**
 * The open editor, held outside the list [R5]: it keeps the version it
 * started from and its own text, so a refresh of the rows never replaces it.
 */
type Editor = { rowId: number; columnId: number; version: number; text: string; notice?: string }

const ACTION: Record<RowToFixView['action'], string> = {
  add: 'to be added',
  update: 'to update its record',
}

function reload() {
  router.reload({ only: ['rowsToFix', 'rowsToFixCount'] })
}

/** A table's Rows to fix: filters, group fixes, the waiting rows, editing, discarding, export. */
export function RowsToFixTab({ tableId, page }: { tableId: number; page: RowsToFixPage }) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState<number[] | null>(null)
  const [discussing, setDiscussing] = useState<RowToFixView | null>(null)
  const viewer = useViewer()
  const { filters } = page

  const filter = (change: Record<string, string | undefined>) => {
    const query = {
      tab: 'rows-to-fix',
      import: filters.importId?.toString(),
      problem: filters.problem,
      status: filters.status,
      assignee: filters.assignee?.toString(),
      ...change,
    }
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v) as [string, string][])
    router.visit(`/tables/${tableId}?${qs}`, {
      preserveScroll: true,
      only: ['rowsToFix', 'rowsToFixCount'],
    })
  }

  async function save(e: Editor, asItIs = false) {
    setError(null)
    try {
      await client.request('rows_to_fix.update', {
        params: { id: e.rowId },
        body: { cells: asItIs ? {} : { [e.columnId]: e.text }, version: e.version },
      } as any)
      setEditor(null)
      reload()
    } catch (failure: any) {
      const body = failure?.response ?? null
      if (body?.code === 'E_STALE_ROW_TO_FIX' && asItIs) {
        setError(body?.message)
        reload()
        return
      }
      if (body?.code === 'E_STALE_ROW_TO_FIX') {
        // Keep what I typed; show the row as it is now [R5].
        setEditor({ ...e, version: body?.row?.version ?? e.version, notice: body?.message })
        reload()
        return
      }
      // Anything else (an import running into the table, V10): nothing was saved;
      // the editor stays open with what I typed.
      setError((await messageOf(failure)) ?? 'The row could not be saved. Try again.')
    }
  }

  /** "Fits now": save the row as it is, as the action it remembers. */
  function saveRow(row: RowToFixView) {
    return save({ rowId: row.id, columnId: 0, version: row.version, text: '' }, true)
  }

  /** Assign the selected rows to someone who can fix them, or to nobody. */
  async function assign(to: string) {
    setError(null)
    try {
      await client.request('rows_to_fix.assign', {
        params: { id: tableId },
        body: { rowIds: selected, assigneeId: to === 'nobody' ? null : Number(to) },
      } as any)
      setSelected([])
      reload()
    } catch (failure) {
      setError((await messageOf(failure)) ?? 'The rows could not be assigned. Try again.')
    }
  }

  async function groupFix(offer: GroupFixOffer, value?: string) {
    setError(null)
    try {
      await client.request('rows_to_fix.fix', {
        params: { id: tableId },
        body: {
          kind: offer.kind,
          columnId: offer.columnId,
          value: offer.kind === 'add_option' ? offer.value : value,
          rowIds: selected.length ? selected : undefined,
        },
      } as any)
      setSelected([])
      reload()
    } catch (failure) {
      setError((await messageOf(failure)) ?? 'The fix could not be applied.')
    }
  }

  const exportUrl = `/tables/${tableId}/rows-to-fix/export?${new URLSearchParams(
    Object.entries({
      import: filters.importId?.toString(),
      problem: filters.problem,
      status: filters.status,
    }).filter(([, v]) => v) as [string, string][]
  )}`

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Rows wait here until they’re fixed, by people who can edit this table. Fixed rows join the
        table.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="filter-import">Import</Label>
          <NativeSelect
            id="filter-import"
            value={filters.importId?.toString() ?? ''}
            onChange={(e) => filter({ import: e.target.value || undefined })}
          >
            <option value="">All imports</option>
            {page.imports.map((i) => (
              <option key={i.id} value={i.id}>
                {i.fileName} · {formatWhen(i.createdAt, viewer.timeZone)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-problem">Problem</Label>
          <NativeSelect
            id="filter-problem"
            value={filters.problem ?? ''}
            onChange={(e) => filter({ problem: e.target.value || undefined })}
          >
            <option value="">All problems</option>
            {page.problems.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-status">Status</Label>
          <NativeSelect
            id="filter-status"
            value={filters.status ?? 'open'}
            onChange={(e) => filter({ status: e.target.value })}
          >
            <option value="open">Open</option>
            <option value="added">Added</option>
            <option value="updated">Updated</option>
            <option value="discarded">Discarded</option>
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-assignee">Assigned to</Label>
          <NativeSelect
            id="filter-assignee"
            value={filters.assignee?.toString() ?? ''}
            onChange={(e) => filter({ assignee: e.target.value || undefined })}
          >
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            {page.assignees.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button asChild variant="outline" className="ml-auto">
          <a href={exportUrl}>Export these rows</a>
        </Button>
      </div>

      {page.fixes.length > 0 && filters.status === 'open' && (
        <section aria-label="Fix a group at once" className="grid gap-2 rounded-md border p-3">
          <h2 className="text-sm font-medium">
            Fix a group at once{selected.length ? ` (${selected.length} selected)` : ''}
          </h2>
          {page.fixes.map((offer) => (
            <GroupFixLine
              key={`${offer.kind}-${offer.columnId}-${'value' in offer ? offer.value : ''}`}
              offer={offer}
              columns={page.columns}
              onFix={groupFix}
            />
          ))}
        </section>
      )}

      {page.can.assign && selected.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor="assign-to">
              Assign {selected.length} selected {selected.length === 1 ? 'row' : 'rows'} to
            </Label>
            <NativeSelect
              id="assign-to"
              value=""
              onChange={(e) => e.target.value && assign(e.target.value)}
            >
              <option value="">Choose a person…</option>
              {page.assignees.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="nobody">Nobody</option>
            </NativeSelect>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="w-8 px-2 py-2">
                <span className="sr-only">Select</span>
              </th>
              <th className="px-2 py-2">Row</th>
              <th className="px-2 py-2">Problem</th>
              {page.columns.map((c) => (
                <th key={c.id} className="px-2 py-2">
                  {c.name}
                </th>
              ))}
              <th className="px-2 py-2">Status</th>
              <th className="px-2 py-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => (
              <tr
                key={row.id}
                aria-label={`Row ${row.rowNumber} of ${row.fileName}`}
                className="border-t align-top"
              >
                <td className="px-2 py-2">
                  {row.status === 'open' && page.can.fix && (
                    <Checkbox
                      aria-label={`Select row ${row.rowNumber}`}
                      checked={selected.includes(row.id)}
                      onCheckedChange={(on) =>
                        setSelected((s) => (on ? [...s, row.id] : s.filter((id) => id !== row.id)))
                      }
                    />
                  )}
                </td>
                <td className="px-2 py-2 whitespace-nowrap">
                  {row.rowNumber}
                  <div className="text-xs text-muted-foreground">{row.fileName}</div>
                </td>
                <td
                  aria-label={`Problem: ${row.status === 'discarded' ? `discarded, ${row.discardedReason}` : row.problems}`}
                  className="max-w-72 px-2 py-2 text-destructive"
                >
                  {row.status === 'discarded' ? (
                    <span className="text-muted-foreground">Discarded: {row.discardedReason}</span>
                  ) : row.fitsNow ? (
                    <span className="flex flex-wrap items-center gap-2 text-foreground">
                      Fits now
                      {row.canSave && (
                        <Button size="sm" onClick={() => saveRow(row)}>
                          Save
                        </Button>
                      )}
                    </span>
                  ) : (
                    row.problems
                  )}
                </td>
                {page.columns.map((column) => (
                  <CellView
                    key={column.id}
                    row={row}
                    column={column}
                    editor={
                      editor?.rowId === row.id && editor.columnId === column.id ? editor : null
                    }
                    canEdit={page.can.fix && row.status === 'open'}
                    onEdit={() =>
                      setEditor({
                        rowId: row.id,
                        columnId: column.id,
                        version: row.version,
                        text: row.cells[column.id] ?? '',
                      })
                    }
                    onChange={(text) => setEditor((e) => (e ? { ...e, text } : e))}
                    onSave={() => editor && save(editor)}
                    onCancel={() => setEditor(null)}
                  />
                ))}
                <td className="px-2 py-2 whitespace-nowrap">
                  {row.status}
                  <div className="text-xs text-muted-foreground">{ACTION[row.action]}</div>
                  {row.assignedTo && (
                    <div className="text-xs">Assigned to {row.assignedTo.name}</div>
                  )}
                </td>
                <td className="px-2 py-2 whitespace-nowrap">
                  <Button variant="ghost" size="sm" onClick={() => setDiscussing(row)}>
                    Comments ({row.comments.length})
                  </Button>
                  {row.status === 'open' && page.can.fix && (
                    <Button variant="ghost" size="sm" onClick={() => setDiscarding([row.id])}>
                      Discard
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {page.rows.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">No rows here.</p>
        )}
      </div>
      {editor?.notice && (
        <p role="alert" className="text-sm text-warning">
          {editor.notice}
        </p>
      )}
      {discussing && (
        <CommentsDialog
          row={page.rows.find((r) => r.id === discussing.id) ?? discussing}
          canComment={page.can.comment}
          onClose={() => setDiscussing(null)}
        />
      )}
      <DiscardDialog
        tableId={tableId}
        rowIds={discarding}
        onDone={() => {
          setDiscarding(null)
          reload()
        }}
      />
    </div>
  )
}

function CellView(props: {
  row: RowToFixView
  column: { id: number; name: string }
  editor: Editor | null
  canEdit: boolean
  onEdit: () => void
  onChange: (text: string) => void
  onSave: () => void
  onCancel: () => void
}) {
  const { row, column, editor } = props
  const value = row.cells[column.id] ?? ''
  const original = row.original[column.id]
  const problem = row.problemColumns.includes(column.id)
  const shown = (
    <span className={cn(value === '' && 'text-muted-foreground')}>
      {value === '' ? '—' : value}
    </span>
  )
  return (
    <td
      aria-label={`${column.name}: ${value}`}
      aria-invalid={problem ? 'true' : undefined}
      className={cn('px-2 py-2', problem && 'bg-destructive/10')}
    >
      {editor ? (
        <Input
          autoFocus
          aria-label={`${column.name} on row ${row.rowNumber}`}
          value={editor.text}
          onChange={(e) => props.onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') props.onSave()
            if (e.key === 'Escape') props.onCancel()
          }}
        />
      ) : (
        <div className="flex items-center gap-1">
          {original !== undefined ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0}>{shown}</span>
              </TooltipTrigger>
              <TooltipContent>In the file: {original === '' ? '(blank)' : original}</TooltipContent>
            </Tooltip>
          ) : (
            shown
          )}
          {props.canEdit && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1 text-xs"
              aria-label={`Edit ${column.name}`}
              onClick={props.onEdit}
            >
              Edit
            </Button>
          )}
        </div>
      )}
    </td>
  )
}

function GroupFixLine({
  offer,
  columns,
  onFix,
}: {
  offer: GroupFixOffer
  columns: { id: number; name: string }[]
  onFix: (offer: GroupFixOffer, value?: string) => void
}) {
  const [value, setValue] = useState(offer.kind === 'fill' ? (offer.defaultValue ?? '') : '')
  const column = columns.find((c) => c.id === offer.columnId)?.name ?? ''
  if (offer.kind === 'fill') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>
          {column}: is blank ({offer.rows})
        </span>
        <Input
          aria-label={`Fill ${column} with`}
          className="h-8 w-48"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!value.trim()}
          onClick={() => onFix(offer, value)}
        >
          {offer.label}
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>{column}</span>
      <Button size="sm" variant="outline" onClick={() => onFix(offer)}>
        {offer.label}
      </Button>
    </div>
  )
}

function DiscardDialog({
  tableId,
  rowIds,
  onDone,
}: {
  tableId: number
  rowIds: number[] | null
  onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <Dialog open={rowIds !== null} onOpenChange={(open) => !open && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard {rowIds?.length === 1 ? 'this row' : 'these rows'}</DialogTitle>
          <DialogDescription>
            A discarded row stays under Discarded and never joins the table.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="discard-reason">Reason</Label>
          <Input id="discard-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button
            variant="destructive"
            disabled={!reason.trim()}
            onClick={async () => {
              try {
                await client.request('rows_to_fix.discard', {
                  params: { id: tableId },
                  body: { rowIds: rowIds ?? [], reason },
                } as any)
                setReason('')
                onDone()
              } catch (failure) {
                setError((await messageOf(failure)) ?? 'The row could not be discarded.')
              }
            }}
          >
            Discard
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A waiting row's comments, oldest first, and a box to add one. */
function CommentsDialog({
  row,
  canComment,
  onClose,
}: {
  row: RowToFixView
  canComment: boolean
  onClose: () => void
}) {
  const viewer = useViewer()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  async function send() {
    try {
      await client.request('rows_to_fix.comment', {
        params: { id: row.id },
        body: { body: text },
      } as any)
      setText('')
      router.reload({ only: ['rowsToFix'] })
    } catch (failure) {
      setError((await messageOf(failure)) ?? 'The comment could not be saved. Try again.')
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Comments on row {row.rowNumber}</DialogTitle>
          <DialogDescription>{row.fileName}</DialogDescription>
        </DialogHeader>
        {row.comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No comments yet.</p>
        ) : (
          <ul className="grid gap-2" aria-label="Comments">
            {row.comments.map((c, i) => (
              <li key={i} className="text-sm">
                <p>
                  <span className="font-medium">{c.by}</span>{' '}
                  <span className="text-muted-foreground">{formatWhen(c.at, viewer.timeZone)}</span>
                </p>
                <p className="whitespace-pre-wrap">{c.body}</p>
              </li>
            ))}
          </ul>
        )}
        {canComment && (
          <div className="grid gap-1.5">
            <Label htmlFor="comment-body">Your comment</Label>
            <Input id="comment-body" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {canComment && (
            <Button disabled={!text.trim()} onClick={send}>
              Comment
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
