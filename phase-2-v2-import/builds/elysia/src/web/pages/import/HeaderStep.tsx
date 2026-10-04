import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { StepProps } from './ImportPage'
import { plural } from '@shared/wording'

export function HeaderStep({ plan, update }: StepProps) {
  const header = plan.header.row
  const width = Math.max(1, ...plan.header.firstRows.map((r) => r.length))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Which row holds the column names?</CardTitle>
        <CardDescription>
          {header ? `Row ${header} is the first row with at least two filled cells. Click another row to use it instead.` : 'Your file has no header row.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 overflow-x-auto">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={header === null} onChange={(e) => update({ header: e.target.checked ? { none: true } : undefined })} />
          My file has no header row
        </label>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">The first 10 rows</caption>
          <tbody>
            {plan.header.firstRows.map((r, i) => {
              const n = i + 1
              return (
                <tr key={n} onClick={() => update({ header: { row: n } })} aria-selected={n === header}
                  className={cn('cursor-pointer hover:bg-accent', n === header && 'bg-info-bg font-semibold text-info', header && n < header && 'text-muted-foreground line-through')}>
                  <td className="w-10 border bg-muted px-2 py-1 text-center text-muted-foreground">{n}</td>
                  {Array.from({ length: width }, (_, c) => <td key={c} className="whitespace-nowrap border px-2 py-1">{r[c] ?? ''}</td>)}
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="text-xs text-muted-foreground">
          The first 10 rows. {header === null ? 'Columns are named Column 1, Column 2…; row 1 is imported as data.' : header > 1 ? `Rows 1–${header - 1} above the header are not imported.` : ''}
          {' '}{plural(plan.header.dataRows, 'row', 'rows')} of data.
        </p>
        {plan.file.problem && <p role="alert" className="text-sm text-bad">{plan.file.problem}</p>}
      </CardContent>
    </Card>
  )
}
