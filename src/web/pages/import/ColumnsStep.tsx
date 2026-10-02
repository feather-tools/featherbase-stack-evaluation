import { useState } from 'react'
import { TYPE_LABEL, type ColumnType } from '@shared/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { ColumnChoice } from '../../../server/imports/choices'
import type { StepProps } from './ImportPage'

const TYPES = Object.keys(TYPE_LABEL).filter((t) => t !== 'link' && ['text', 'long_text', 'whole_number', 'number', 'currency', 'yes_no', 'date', 'datetime'].includes(t)) as ColumnType[]
const ZONES = Intl.supportedValuesOf('timeZone')

export function ColumnsStep({ plan, choices, update }: StepProps) {
  const setColumn = (position: number, patch: Partial<ColumnChoice>) => {
    const prev = choices.columns?.[String(position)] ?? {}
    update({ columns: { ...choices.columns, [String(position)]: { ...prev, ...patch } } })
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Columns of the new table "{plan.destination.name}"</CardTitle>
        <CardDescription>Each type is chosen for you, with the reason. Change any of them.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {plan.columns.map((c) => <ColumnCard key={c.position} column={c} set={(p) => setColumn(c.position, p)} />)}
      </CardContent>
    </Card>
  )
}

type Column = StepProps['plan']['columns'][number]

function ColumnCard({ column: c, set }: { column: Column; set: (p: Partial<ColumnChoice>) => void }) {
  const [name, setName] = useState(c.name)
  const [showMisfits, setShowMisfits] = useState(false)
  const [changingZone, setChangingZone] = useState(false)
  return (
    <div className={cn('grid content-start gap-2 rounded-lg border p-3', c.skip && 'opacity-60')}>
      <Input aria-label={`Name of column ${c.header}`} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== c.name && set({ name: name.trim() })} />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={`Type of ${c.name}`} className="h-8 rounded-md border bg-background px-2 text-sm" value={c.type} disabled={c.skip}
          onChange={(e) => set({ type: e.target.value as ColumnType, settings: undefined })}>
          {[...new Set([c.type, ...TYPES])].map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        {c.skip ? <Badge variant="secondary">skipped</Badge> : c.dontFit ? (
          <button type="button" onClick={() => setShowMisfits((v) => !v)} aria-expanded={showMisfits}
            className="rounded-full bg-warn-bg px-2 py-0.5 text-xs font-medium text-warn underline-offset-2 hover:underline">{c.fitText}</button>
        ) : <span className="rounded-full bg-ok-bg px-2 py-0.5 text-xs font-medium text-ok">{c.fitText}</span>}
      </div>
      <p className="text-xs text-muted-foreground">{c.why}</p>
      {showMisfits && (
        <ul className="grid gap-0.5 rounded-md bg-muted p-2 text-xs">
          {c.misfits.slice(0, 20).map((m) => <li key={m.row}>Row {m.row}: {m.value} <span className="text-muted-foreground">({m.reason})</span></li>)}
          {c.misfits.length > 20 && <li className="text-muted-foreground">and {c.misfits.length - 20} more</li>}
        </ul>
      )}
      {!c.skip && <p className="truncate text-sm" title={c.samples.join(' · ')}>{c.samples.join(' · ') || <span className="text-muted-foreground">all blank</span>}</p>}
      {c.notes.map((n) => (
        <div key={n.kind} className="flex flex-wrap items-center gap-2 rounded-md bg-muted px-2 py-1 text-xs">
          <span>{n.text}</span>
          {n.kind === 'trimmed' && <Button size="xs" variant="outline" onClick={() => set({ reading: { ...c.reading, keepSpaces: true } })}>{n.action}</Button>}
          {n.kind === 'timeZone' && !changingZone && <Button size="xs" variant="outline" onClick={() => setChangingZone(true)}>{n.action}</Button>}
          {n.kind === 'timeZone' && changingZone && (
            <select aria-label={`Time zone of ${c.name}`} className="h-7 rounded border bg-background px-1" value={c.reading.timeZone}
              onChange={(e) => { set({ reading: { ...c.reading, timeZone: e.target.value } }); setChangingZone(false) }}>
              {ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          )}
        </div>
      ))}
      {c.reading.keepSpaces && c.type === 'text' && (
        <div className="flex items-center gap-2 rounded-md bg-muted px-2 py-1 text-xs">Spaces kept as written
          <Button size="xs" variant="outline" onClick={() => set({ reading: { ...c.reading, keepSpaces: false } })}>Trim them</Button></div>
      )}
      {!c.skip && (c.type === 'number' || c.type === 'currency') && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">Decimal places
            <input type="number" min={0} max={10} className="h-7 w-14 rounded border bg-background px-1" value={c.settings.decimals ?? ''}
              placeholder="as stored" onChange={(e) => set({ settings: { ...c.settings, decimals: e.target.value === '' ? null : Number(e.target.value) } })} />
          </label>
          {c.type === 'currency' && (
            <label className="flex items-center gap-1">Currency
              <select className="h-7 rounded border bg-background px-1" value={c.settings.currency}
                onChange={(e) => set({ settings: { ...c.settings, currency: e.target.value } })}>
                {['INR', 'USD', 'EUR', 'GBP', 'LKR'].map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="flex justify-end">
        <Button size="xs" variant="ghost" onClick={() => set({ skip: !c.skip })}>{c.skip ? 'Include' : 'Skip'}</Button>
      </div>
    </div>
  )
}
