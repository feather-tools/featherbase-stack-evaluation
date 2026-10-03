import { useEffect, useState } from 'react'
import { router } from '@inertiajs/react'
import { Link } from '@adonisjs/inertia/react'
import { Download, Undo2 } from 'lucide-react'
import { client } from '~/client'
import { RequestButton } from '~/components/request_button'
import { messageOf } from '~/components/import/use_import_review'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import type { ImportLine } from '@shared/history'
import { formatWhen, undoneText } from '@shared/history'
import { useViewer } from '~/lib/viewer'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'

const STATUS_VARIANT: Record<
  ImportLine['status'],
  'default' | 'secondary' | 'outline' | 'destructive'
> = {
  Queued: 'secondary',
  Importing: 'secondary',
  Done: 'outline',
  Interrupted: 'destructive',
  Undone: 'secondary',
}

/**
 * Import history lines: file, who, when, counts and status; "Download
 * file" for people who can edit the table. `showTable` adds the table's
 * name, for the app's Imports page.
 */
export function ImportLines({
  lines,
  showTable = false,
}: {
  lines: ImportLine[]
  showTable?: boolean
}) {
  const viewer = useViewer()
  const [undoing, setUndoing] = useState<ImportLine | null>(null)
  if (lines.length === 0) {
    return <p className="text-sm text-muted-foreground">No imports yet.</p>
  }
  return (
    <ul className="grid gap-2" aria-label="Imports">
      {lines.map((line) => (
        <li
          key={line.id}
          aria-label={`Import of ${line.fileName}`}
          className="grid gap-1 rounded-md border p-3 sm:grid-cols-[1fr_auto] sm:items-center"
        >
          <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                route="imports.show"
                routeParams={{ id: line.id }}
                className="font-medium hover:underline"
              >
                {line.fileName}
              </Link>
              <Badge variant={STATUS_VARIANT[line.status]}>{line.status}</Badge>
              {showTable && (
                <span className="text-sm text-muted-foreground">
                  into {line.tableName}
                  {line.tableRemoved && ' (table removed)'}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {line.createdBy}, {formatWhen(line.createdAt, viewer.timeZone)}
              {line.counts && ` · ${line.counts}`}
            </p>
            {line.leftToFix && line.tableId && !line.tableRemoved && (
              <Link
                route="tables.show"
                routeParams={{ id: line.tableId }}
                qs={{ tab: 'rows-to-fix', import: line.id }}
                className="text-sm hover:underline"
              >
                {line.leftToFix}
              </Link>
            )}
            {line.stopReason && <p className="text-sm text-destructive">{line.stopReason}</p>}
            {line.undone && <p className="text-sm">{undoneText(line.undone, viewer.timeZone)}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {line.importInto && (
              <Button variant="outline" size="sm" onClick={() => importInto(line.id)}>
                Import into {line.importInto.name}
              </Button>
            )}
            {line.can.runAgain && (
              <RequestButton
                route="imports.run_again"
                id={line.id}
                variant="outline"
                size="sm"
                onDone={() => router.visit(`/imports/${line.id}`)}
              >
                Run again
              </RequestButton>
            )}
            {line.can.undo && (
              <Button variant="outline" size="sm" onClick={() => setUndoing(line)}>
                <Undo2 /> Undo
              </Button>
            )}
            {line.can.download && (
              <Button asChild variant="outline" size="sm">
                <a href={`/imports/${line.id}/file`} download>
                  <Download /> Download file
                </a>
              </Button>
            )}
          </div>
        </li>
      ))}
      {undoing && <UndoDialog line={undoing} onClose={() => setUndoing(null)} />}
    </ul>
  )
}

/** "Import into <table>": the file again, into the table that took its name. */
export async function importInto(importId: number) {
  const { url } = (await client.request('imports.import_into', {
    params: { id: importId },
  } as any)) as unknown as { url: string }
  router.visit(url)
}

/** What undo will do, then Undo import; refused while other rows link to the rows it added (Q18). */
function UndoDialog({ line, onClose }: { line: ImportLine; onClose: () => void }) {
  const [warning, setWarning] = useState<{ lines: string[]; blocked: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    client
      .request('imports.undo_warning', { params: { id: line.id } } as any)
      .then((body) => live && setWarning(body as unknown as { lines: string[]; blocked: boolean }))
      .catch(
        async (e) => live && setError((await messageOf(e)) ?? 'Undo is not possible right now.')
      )
    return () => {
      live = false
    }
  }, [line.id])
  async function confirm() {
    setBusy(true)
    try {
      const result = (await client.request('imports.undo', {
        params: { id: line.id },
      } as any)) as unknown as { tableRemoved: boolean }
      onClose()
      // A table the import created is in the trash now; its page is gone.
      if (result.tableRemoved) router.visit('/trash')
      else router.reload()
    } catch (e) {
      setError((await messageOf(e)) ?? 'The import could not be undone. Try again.')
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Undo the import of {line.fileName}?</DialogTitle>
          <DialogDescription>
            {warning ? 'Check what it does first.' : 'Checking…'}
          </DialogDescription>
        </DialogHeader>
        {warning && (
          <ul className="grid gap-1 text-sm">
            {warning.lines.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!warning || warning.blocked || busy} onClick={confirm}>
            {busy ? 'Undoing…' : 'Undo import'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
