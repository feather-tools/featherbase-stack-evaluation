import type { ColumnReview, ImportDraft, MapTarget, Review } from '@shared/review'
import { COLUMN_TYPE_LABELS } from '@shared/types'
import { cn } from '~/lib/utils'
import { Badge } from '~/components/ui/badge'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { NativeSelect } from '~/components/ui/native_select'
import { FitBadge, NoteLine, setOverride, TypeSelect, type Update } from './columns_step'

const ADD = 'Add as a new column'
const SKIP = 'Skip'

/**
 * Map the columns of an existing table: each file column goes into a table
 * column (matched by name for me), a new column, or nowhere.
 */
export function MapStep({
  review,
  update,
  draft,
}: {
  review: Review
  update: Update
  draft: ImportDraft | null
}) {
  const table = review.table!
  const tableName = review.destination?.kind === 'existing' ? review.destination.tableName : ''
  return (
    <section className="grid gap-4">
      <div>
        <h2 className="text-lg font-semibold">Columns into “{tableName}”</h2>
        <p className="text-sm text-muted-foreground">
          Each file column goes into the table column with the same name. Change any of them.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {review.columns!.map((column) => (
          <MapCard
            key={column.position}
            column={column}
            review={review}
            update={update}
            chosen={draft?.columns?.[String(column.position)]?.mapTo}
          />
        ))}
      </div>
      {table.missing.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Not in the file: {table.missing.join(', ')}. Added rows leave them blank; updated rows
          keep their values.
        </p>
      )}
    </section>
  )
}

function MapCard({
  column,
  review,
  update,
  chosen,
}: {
  column: ColumnReview
  review: Review
  update: Update
  /** What I chose, shown at once while the review catches up. */
  chosen: MapTarget | undefined
}) {
  const id = `map-${column.position}`
  const target = chosen ?? column.mapTo ?? 'skip'
  const columns = review.table!.columns
  // Option values are what people read: the table column's name, "Add as a new column", "Skip".
  const current =
    target === 'add'
      ? ADD
      : target === 'skip'
        ? SKIP
        : (columns.find((c) => c.id === target)?.name ?? SKIP)
  const pick = (value: string) => {
    const into = columns.find((c) => c.name === value)
    setOverride(update, column.position, { mapTo: into ? into.id : value === ADD ? 'add' : 'skip' })
  }
  return (
    <div
      role="group"
      aria-label={column.header}
      className={cn(
        'grid content-start gap-3 rounded-md border p-3',
        target === 'skip' && 'opacity-70'
      )}
    >
      <p className="font-medium">{column.header}</p>
      <div className="grid gap-1.5">
        <Label htmlFor={id}>Goes into</Label>
        <NativeSelect id={id} value={current} onChange={(e) => pick(e.target.value)}>
          {columns.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
          <option value={ADD}>{ADD}</option>
          <option value={SKIP}>{SKIP}</option>
        </NativeSelect>
      </div>
      {target === 'skip' ? (
        <Badge variant="secondary" className="w-fit">
          skipped
        </Badge>
      ) : (
        <>
          {target === 'add' ? (
            <>
              <Input
                defaultValue={column.name}
                aria-label="New column name"
                onChange={(e) =>
                  setOverride(update, column.position, { name: e.target.value }, { debounce: true })
                }
              />
              {column.nameNote && (
                <p className="text-xs text-muted-foreground">
                  Saved as “{column.name}”: {column.nameNote.toLowerCase()}.
                </p>
              )}
              <TypeSelect
                column={column}
                update={update}
                linkTargets={review.linkTargets}
                chosen={{}}
              />
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{COLUMN_TYPE_LABELS[column.type]}</p>
          )}
          <FitBadge column={column} />
          {column.counts.map((line) => (
            <p key={line} className="text-sm text-destructive">
              {line}
            </p>
          ))}
          <p className="text-sm" aria-label="First values">
            {column.samples.join(' · ') || <span className="text-muted-foreground">No values</span>}
          </p>
          {column.notes.map((note, i) => (
            <NoteLine key={`${note.kind}-${i}`} note={note} column={column} update={update} />
          ))}
        </>
      )}
    </div>
  )
}
