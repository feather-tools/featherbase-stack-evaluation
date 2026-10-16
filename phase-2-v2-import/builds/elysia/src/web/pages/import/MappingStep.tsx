// Map the columns of an existing table, and choose how rows are applied (Add or update rows).
import { TYPE_LABEL, type ColumnType } from '@shared/types'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { ColumnChoice } from '../../../server/imports/choices'
import type { StepProps } from './ImportPage'

const MODES = { add: 'Add every row', update: 'Update matching rows', 'add-or-update': 'Update matching rows and add the rest' } as const
const TYPES = (Object.keys(TYPE_LABEL) as ColumnType[]).filter((t) => t !== 'link')

export function MappingStep({ plan, choices, update }: StepProps) {
  if (plan.destination.kind !== 'existing') return null
  const table = plan.destination.tableName
  const setColumn = (position: number, patch: Partial<ColumnChoice>) =>
    update({ columns: { ...choices.columns, [String(position)]: { ...(choices.columns?.[String(position)] ?? {}), ...patch } } })
  const select = 'h-8 rounded-md border bg-background px-2 text-sm'
  const m = plan.mode
  return (
    <Card>
      <CardHeader>
        <CardTitle>Map the columns to "{table}"</CardTitle>
        <CardDescription>Mapped by name, ignoring letter case and spaces. Change any mapping.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>File column</TableHead><TableHead>Goes to</TableHead><TableHead>First values</TableHead><TableHead>Fit</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {plan.columns.map((c) => (
                <TableRow key={c.position}>
                  <TableCell className="font-medium">{c.header}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <select aria-label={`${c.header} goes to`} className={select}
                        value={c.action === 'map' ? String(c.columnId) : c.action}
                        onChange={(e) => {
                          const v = e.target.value
                          if (v === 'skip' || v === 'add') setColumn(c.position, { action: v, columnId: undefined, type: undefined })
                          else setColumn(c.position, { action: 'map', columnId: Number(v) })
                        }}>
                        {plan.tableColumns.map((t) => <option key={t.id} value={String(t.id)}>{t.name}{t.id === plan.mode.matchColumnId ? ' (match column)' : ''}</option>)}
                        <option value="skip">Skip</option>
                        {plan.canAddColumns && <option value="add">Add as a new column</option>}
                      </select>
                      {c.action === 'add' && (
                        <select aria-label={`Type of new column ${c.header}`} className={select} value={c.type} onChange={(e) => setColumn(c.position, { type: e.target.value as ColumnType })}>
                          {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                        </select>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{c.why}</p>
                  </TableCell>
                  <TableCell className="max-w-72 truncate text-sm text-muted-foreground" title={c.samples.join(' · ')}>{c.skip ? '' : c.samples.join(' · ')}</TableCell>
                  <TableCell>{c.skip ? <Badge variant="secondary">skipped</Badge> : (
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', c.dontFit ? 'bg-warn-bg text-warn' : 'bg-ok-bg text-ok')}>{c.fitText}</span>
                  )}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {plan.preview.problem && <p role="alert" className="text-sm text-bad">{plan.preview.problem}</p>}

        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">How should rows be applied? <span className="font-normal text-muted-foreground">{m.why}</span></legend>
          {m.offered.map((mode) => (
            <label key={mode} className={cn('flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm', m.chosen === mode && 'border-info bg-info-bg')}>
              <input type="radio" name="mode" checked={m.chosen === mode} onChange={() => update({ mode })} />
              <span className="font-medium">{MODES[mode]}</span>
              {mode !== 'add' && m.chosen === mode && m.matchColumnId && <span className="text-muted-foreground">on {m.matchOptions.find((o) => o.id === m.matchColumnId)?.name}</span>}
            </label>
          ))}
          {m.chosen !== 'add' && (m.needsMatchColumn || m.matchOptions.length > 1) && (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              {m.needsMatchColumn ? 'Which unique column should rows match on?' : 'Match rows on'}
              <select aria-label="Match column" className={select} value={m.matchColumnId ?? ''} onChange={(e) => update({ matchColumnId: Number(e.target.value) })}>
                {m.needsMatchColumn && <option value="" disabled>Choose a column…</option>}
                {m.matchOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          )}
        </fieldset>
      </CardContent>
    </Card>
  )
}
