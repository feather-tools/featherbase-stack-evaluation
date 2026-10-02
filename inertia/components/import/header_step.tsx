import type { Review } from '@shared/review'
import { cn } from '~/lib/utils'
import { Badge } from '~/components/ui/badge'
import { Checkbox } from '~/components/ui/checkbox'
import { Label } from '~/components/ui/label'
import { RadioGroup, RadioGroupItem } from '~/components/ui/radio_group'

/** Find the header row: the first 10 rows; click one to use it, or say there is none. */
export function HeaderStep({
  review,
  onPick,
  onSheet,
}: {
  review: Review
  onPick: (headerRow: number | null) => void
  onSheet: (sheet: string) => void
}) {
  const header = review.headerRow
  return (
    <section className="grid gap-4">
      {review.askSheet && (
        <div className="grid gap-2">
          <h2 className="text-lg font-semibold">Which sheet?</h2>
          <p className="text-sm text-muted-foreground">
            The first visible sheet with data under a header is chosen. Choose another if you need
            to.
          </p>
          <RadioGroup
            value={review.sheet}
            onValueChange={onSheet}
            className="grid gap-2 sm:grid-cols-3"
          >
            {review.sheets.map((sheet) => {
              const label = `${sheet.name}${sheet.hidden ? ', hidden' : ''}, ${sheet.dataRows.toLocaleString('en-US')} rows`
              return (
                <Label
                  key={sheet.name}
                  className="flex cursor-pointer items-center gap-2 rounded-md border p-3 font-normal"
                >
                  <RadioGroupItem value={sheet.name} aria-label={label} />
                  <span className="font-medium">{sheet.name}</span>
                  {sheet.hidden && <Badge variant="secondary">hidden</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {sheet.dataRows.toLocaleString('en-US')} {sheet.dataRows === 1 ? 'row' : 'rows'}
                  </span>
                </Label>
              )
            })}
          </RadioGroup>
        </div>
      )}
      <div>
        <h2 className="text-lg font-semibold">Which row holds the column names?</h2>
        <p className="text-sm text-muted-foreground">
          {header === null
            ? 'Columns are named Column 1, Column 2…; row 1 is imported as data.'
            : 'The first row with at least two filled cells is chosen. Click another row to use it instead.'}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id="no-header"
          checked={header === null}
          onCheckedChange={(checked) =>
            onPick(checked ? null : (review.firstRows[0]?.rowNumber ?? 1))
          }
        />
        <Label htmlFor="no-header">My file has no header row</Label>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <tbody>
            {review.firstRows.map((row) => {
              const isHeader = row.rowNumber === header
              const above = header !== null && row.rowNumber < header
              return (
                <tr
                  key={row.rowNumber}
                  aria-label={`Row ${row.rowNumber}${isHeader ? ' · header' : above ? ' · not imported' : ''}`}
                  aria-selected={isHeader}
                  tabIndex={0}
                  onClick={() => onPick(row.rowNumber)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onPick(row.rowNumber)
                    }
                  }}
                  className={cn(
                    'cursor-pointer border-b last:border-0 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring',
                    isHeader && 'bg-secondary font-semibold',
                    above && 'text-muted-foreground line-through'
                  )}
                >
                  <td className="w-12 border-r px-2 py-1.5 text-center text-muted-foreground">
                    {row.rowNumber}
                  </td>
                  {row.cells.map((cell, i) => (
                    <td key={i} className="max-w-48 truncate px-2 py-1.5 whitespace-nowrap">
                      {cell}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {header !== null && header > 1 && (
        <p className="text-sm text-muted-foreground">
          {header === 2
            ? 'Row 1 above the header is not imported.'
            : `Rows 1–${header - 1} above the header are not imported.`}
        </p>
      )}
    </section>
  )
}
