import { useEffect, useState } from 'react'
import { router } from '@inertiajs/react'
import AppLayout from '~/layouts/app'
import { client, urlFor } from '~/client'
import { Button } from '~/components/ui/button'
import { Card, CardContent } from '~/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { FileStep } from '~/components/import/file_step'
import { HeaderStep } from '~/components/import/header_step'
import { DestinationStep } from '~/components/import/destination_step'
import { ColumnsStep } from '~/components/import/columns_step'
import { MapStep } from '~/components/import/map_step'
import { PreviewStep } from '~/components/import/preview_step'
import { messageOf, useImportReview } from '~/components/import/use_import_review'
import type { ImportDraft, Review, ReviewStep } from '@shared/review'

const TITLES: Record<ReviewStep, string> = {
  file: 'File',
  header: 'Header row',
  destination: 'Destination',
  columns: 'Columns',
  preview: 'Preview',
}
const ORDER: ReviewStep[] = ['file', 'header', 'destination', 'columns', 'preview']

/** A blocker a step already shows beside its field isn't repeated below it. */
function shownByStep(review: Review, step: ReviewStep, blocker: string) {
  return (
    step === 'destination' &&
    Boolean(review.nameTakenBy) &&
    blocker.includes('already has a table called')
  )
}

/**
 * The mapping I saw, sent with Import: each file column's table column by
 * id and name, so a column removed since the preview is refused by name
 * ("Notes no longer exists in Products") instead of silently skipped.
 */
function pinnedMapping(draft: ImportDraft, review: Review | null): ImportDraft {
  if (!review?.table || !review.columns) return draft
  // The mode and match column the preview showed, so a right lost since is refused (H1).
  const pinned: ImportDraft = {
    ...draft,
    ...(review.modes
      ? {
          mode: review.modes.mode,
          ...(review.modes.matchColumnId ? { matchColumnId: review.modes.matchColumnId } : {}),
        }
      : {}),
  }
  const columns = { ...pinned.columns }
  for (const c of review.columns) {
    if (typeof c.mapTo !== 'number') continue
    columns[String(c.position)] = {
      ...columns[String(c.position)],
      mapTo: c.mapTo,
      mapToName: c.name,
    }
  }
  // Columns the preview showed being added stay asked for, so a lost column right is refused.
  for (const c of review.columns) {
    if (c.mapTo === 'add') {
      columns[String(c.position)] = { ...columns[String(c.position)], mapTo: 'add' }
    }
  }
  return { ...pinned, columns }
}

/** The import wizard, started from a module. */
export default function ImportNew({
  module,
  start,
}: {
  module: { id: number; name: string }
  /** "Import into <table>": a file I already have, into that table. */
  start: { uploadId: string; tableId: number } | null
}) {
  const wizard = useImportReview(module.id)
  useEffect(() => {
    if (start) wizard.start(start.uploadId, { kind: 'existing', tableId: start.tableId })
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const { review, step, loading, error } = wizard
  const [starting, setStarting] = useState(false)
  /** More than 1,000 updates: the dialog where I type their number. */
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const shown = review && review.step === step ? review : null
  const index = ORDER.indexOf(step)

  const mustType = shown?.preview?.confirmUpdates

  async function startImport() {
    if (!wizard.draftRef.current) return
    setStarting(true)
    try {
      const { importId } = (await client.request('imports.store', {
        body: {
          draft: pinnedMapping(wizard.draftRef.current, shown),
          ...(mustType === undefined ? {} : { confirmUpdates: typed }),
        },
      } as any)) as unknown as { importId: number }
      router.visit(urlFor('imports.show', { id: importId }))
    } catch (e) {
      wizard.setError((await messageOf(e)) ?? 'The import could not start. Try again.')
      setStarting(false)
      setConfirming(false)
    }
  }

  return (
    <div className="grid gap-4">
      <ol className="flex flex-wrap gap-2 text-xs" aria-label="Steps">
        {ORDER.map((s, i) => (
          <li
            key={s}
            aria-current={s === step ? 'step' : undefined}
            className={
              s === step
                ? 'rounded-full bg-primary px-3 py-1 text-primary-foreground'
                : i < index
                  ? 'rounded-full bg-secondary px-3 py-1'
                  : 'rounded-full px-3 py-1 text-muted-foreground'
            }
          >
            {i + 1} · {TITLES[s]}
          </li>
        ))}
      </ol>
      <Card>
        <CardContent className="grid gap-6" aria-busy={loading}>
          {step === 'file' && (
            <FileStep moduleName={module.name} onUploaded={(uploadId) => wizard.start(uploadId)} />
          )}
          {step !== 'file' && !shown && !error && (
            <p className="text-muted-foreground">Reading the file…</p>
          )}
          {shown && step === 'header' && (
            <HeaderStep
              review={shown}
              onPick={(headerRow) => wizard.update((d) => ({ ...d, headerRow }))}
              onSheet={(sheet) =>
                wizard.update((d) => ({ ...d, sheet, headerRow: undefined, columns: undefined }))
              }
            />
          )}
          {shown && step === 'destination' && (
            <DestinationStep review={shown} update={wizard.update} />
          )}
          {shown && step === 'columns' && shown.table && (
            <MapStep review={shown} update={wizard.update} draft={wizard.draft} />
          )}
          {shown && step === 'columns' && !shown.table && (
            <ColumnsStep review={shown} update={wizard.update} draft={wizard.draft} />
          )}
          {shown && step === 'preview' && <PreviewStep review={shown} />}

          {shown?.blockers
            .filter((b) => !shownByStep(shown, step, b))
            .map((b) => (
              <p key={b} role="alert" className="text-sm text-destructive">
                {b}
              </p>
            ))}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          {step !== 'file' && (
            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="outline" onClick={() => wizard.goTo(ORDER[index - 1])}>
                Back
              </Button>
              {step === 'preview' ? (
                <Button
                  disabled={!shown?.preview || shown.blockers.length > 0 || starting || loading}
                  onClick={() => (mustType === undefined ? startImport() : setConfirming(true))}
                >
                  {starting ? 'Starting…' : (shown?.preview?.button ?? 'Import')}
                </Button>
              ) : (
                <Button
                  disabled={!shown || loading || shown.blockers.length > 0}
                  onClick={() => wizard.goTo(ORDER[index + 1])}
                >
                  {step === 'columns' ? 'Preview import' : 'Next'}
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      {mustType !== undefined && (
        <Dialog open={confirming} onOpenChange={setConfirming}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Update {mustType.toLocaleString('en-US')} rows?</DialogTitle>
              <DialogDescription>
                Undo can’t restore their old values. Type {mustType} to start the import.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="confirm-updates">Number of rows to update</Label>
              <Input
                id="confirm-updates"
                inputMode="numeric"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                disabled={typed.replaceAll(',', '').trim() !== String(mustType) || starting}
                onClick={startImport}
              >
                {starting ? 'Starting…' : 'Start import'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

ImportNew.layout = [AppLayout]
