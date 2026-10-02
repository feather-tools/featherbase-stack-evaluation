import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { StepProps } from './ImportPage'
import { plural } from '@shared/wording'

export function SheetStep({ plan, update }: StepProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Which sheet?</CardTitle>
        <CardDescription>The first visible sheet with data under a header is chosen. Choose another if you need to.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2" role="radiogroup" aria-label="Sheets">
        {plan.file.sheets.map((s) => {
          const on = s.name === plan.file.sheet
          return (
            <label key={s.name} className={cn('flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2', on && 'border-info bg-info-bg')}>
              <input type="radio" name="sheet" checked={on} onChange={() => update({ sheet: s.name, header: undefined, columns: undefined })} />
              <span className="font-medium">{s.name}</span>
              {s.hidden && <Badge variant="secondary">hidden</Badge>}
              <span className="text-xs text-muted-foreground">{plural(s.rows, 'row', 'rows')}</span>
            </label>
          )
        })}
        {plan.file.problem && <p role="alert" className="text-sm text-bad">{plan.file.problem}</p>}
      </CardContent>
    </Card>
  )
}
