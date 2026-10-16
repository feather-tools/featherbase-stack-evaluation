import type { Review } from '@shared/review'
import { MODE_LABELS } from './map_step'

/** Preview the import: what will happen to every row, before anything is saved. */
export function PreviewStep({ review }: { review: Review }) {
  const preview = review.preview!
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold">Preview</h2>
        <p className="text-sm text-muted-foreground">
          {review.destination?.kind === 'existing' && review.modes && (
            <>
              Into {review.destination.tableName} · {MODE_LABELS[review.modes.mode]}
              {review.modes.mode !== 'add' &&
                ` on ${review.modes.matchColumns.find((c) => c.id === review.modes!.matchColumnId)?.name ?? '…'}`}
              .{' '}
            </>
          )}
          Nothing has been saved yet.
        </p>
      </div>
      <p className="text-2xl font-semibold" role="status">
        {preview.headline}
      </p>
      {preview.undoNote && <p className="text-sm text-warning">{preview.undoNote}</p>}
      {preview.leftOut && <p className="text-sm text-muted-foreground">{preview.leftOut}.</p>}
      {preview.groups.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {preview.groups.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
