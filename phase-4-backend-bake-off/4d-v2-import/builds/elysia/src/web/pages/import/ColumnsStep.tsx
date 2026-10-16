import { useState } from 'react'
import { TYPE_LABEL, type ColumnType } from '@shared/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useModules } from '@/lib/queries'
import { cn } from '@/lib/utils'
import type { ColumnChoice } from '../../../server/imports/choices'
import type { StepProps } from './ImportPage'

const TYPES = (Object.keys(TYPE_LABEL) as ColumnType[]).filter((t) => t !== 'link')
const COUNTRIES = [['IN', 'India'], ['LK', 'Sri Lanka'], ['US', 'United States'], ['GB', 'United Kingdom'], ['AE', 'United Arab Emirates'], ['SG', 'Singapore']]
/** Overrides already applied, each with the way back. */
const KEPT = [
  ['keepSpaces', 'Spaces kept as written', 'Trim them'],
  ['keepLinks', 'Links kept as written', 'Add https://'],
  ['keepPhones', 'Phone numbers kept as written', 'Tidy them'],
  ['keepSpellingsApart', 'Spellings kept apart', 'Merge them'],
] as const
const ZONES = Intl.supportedValuesOf('timeZone')

export function ColumnsStep({ plan, choices, update }: StepProps) {
  const setColumn = (position: number, patch: Partial<ColumnChoice>) => {
    const prev = choices.columns?.[String(position)] ?? {}
    update({ columns: { ...choices.columns, [String(position)]: { ...prev, ...patch } } })
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{plan.destination.kind === 'new' ? `Columns of the new table "${plan.destination.name}"` : `Columns going into "${plan.destination.tableName}"`}</CardTitle>
        <CardDescription>Each type is chosen for you, with the reason. Change any of them.</CardDescription>
        {plan.displayColumn && (
          <label className="flex items-center gap-2 text-sm">
            Records show as
            <select aria-label="Display column" className="h-8 rounded-md border bg-background px-2 text-sm" value={plan.displayColumn.position}
              onChange={(e) => update({ displayColumn: Number(e.target.value) })}>
              {plan.columns.filter((c) => !c.skip).map((c) => <option key={c.position} value={c.position}>{c.name}</option>)}
            </select>
          </label>
        )}
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {plan.columns.map((c) => <ColumnCard key={`${c.position}:${c.name}`} column={c} existing={plan.destination.kind === 'existing'} set={(p) => setColumn(c.position, p)} />)}
      </CardContent>
    </Card>
  )
}

type Column = StepProps['plan']['columns'][number]

function ColumnCard({ column: c, set, existing }: { column: Column; existing: boolean; set: (p: Partial<ColumnChoice>) => void }) {
  const linkable = (useModules().data ?? []).flatMap((m) => m.tables)
  const [name, setName] = useState(c.name)
  const [showMisfits, setShowMisfits] = useState(false)
  return (
    <div className={cn('grid content-start gap-2 rounded-lg border p-3', c.skip && 'opacity-60')}>
      <Input aria-label={`Name of column ${c.header}`} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== c.name && set({ name: name.trim() })} />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={`Type of ${c.name}`} className="h-8 rounded-md border bg-background px-2 text-sm" disabled={c.skip || existing}
          value={c.type === 'link' ? `link:${c.settings.linkTableId}` : c.type}
          onChange={(e) => {
            const v = e.target.value
            if (v.startsWith('link:')) set({ type: 'link', settings: { linkTableId: Number(v.slice(5)) } })
            else set({ type: v as ColumnType, settings: undefined })
          }}>
          {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          {c.type === 'link' && !linkable.some((t) => t.id === c.settings.linkTableId) && <option value={`link:${c.settings.linkTableId}`}>{c.typeLabel}</option>}
          {linkable.length > 0 && <optgroup label="Link to…">{linkable.map((t) => <option key={t.id} value={`link:${t.id}`}>Link to {t.name}</option>)}</optgroup>}
        </select>
        {c.skip ? <Badge variant="secondary">skipped</Badge> : c.dontFit ? (
          <button type="button" onClick={() => setShowMisfits((v) => !v)} aria-expanded={showMisfits}
            className="rounded-full bg-warn-bg px-2 py-0.5 text-xs font-medium text-warn underline-offset-2 hover:underline">{c.fitText}</button>
        ) : <span className="rounded-full bg-ok-bg px-2 py-0.5 text-xs font-medium text-ok">{c.fitText}</span>}
      </div>
      <p className="text-xs text-muted-foreground">{c.why}</p>
      {showMisfits && (
        <ul className="grid gap-0.5 rounded-md bg-muted p-2 text-xs">
          {c.misfits.slice(0, 20).map((m) => <li key={m.row}>{m.text} <span className="text-muted-foreground">({m.reason})</span></li>)}
          {c.misfits.length > 20 && <li className="text-muted-foreground">and {c.misfits.length - 20} more</li>}
        </ul>
      )}
      {c.ruleNotes.map((r) => <p key={r} className="rounded-md bg-warn-bg px-2 py-1 text-xs text-warn">{r}</p>)}
      {!c.skip && <p className="truncate text-sm" title={c.samples.join(' · ')}>{c.samples.join(' · ') || <span className="text-muted-foreground">all blank</span>}</p>}
      {c.notes.map((n) => (
        <div key={n.kind} className="flex flex-wrap items-center gap-2 rounded-md bg-muted px-2 py-1 text-xs">
          <span>{n.text}</span>
          <NoteAction column={c} kind={n.kind} label={n.action} set={set} />
        </div>
      ))}
      {KEPT.filter(([key]) => c.reading[key]).map(([key, text, undo]) => (
        <div key={key} className="flex flex-wrap items-center gap-2 rounded-md bg-muted px-2 py-1 text-xs">{text}
          <Button size="xs" variant="outline" onClick={() => set({ reading: { ...c.reading, [key]: false } })}>{undo}</Button></div>
      ))}
      {!c.skip && (c.type === 'number' || c.type === 'currency' || c.type === 'percent') && (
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
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        {!existing && !c.skip ? (
          <div className="flex flex-wrap gap-3">
            {(['required', 'unique', 'key'] as const).map((rule) => (
              <label key={rule} className="flex items-center gap-1">
                <input type="checkbox" checked={c[rule] || (rule !== 'key' && c.key)} disabled={rule !== 'key' && c.key}
                  onChange={(e) => set({ [rule]: e.target.checked })} /> {rule === 'key' ? 'Key' : rule[0].toUpperCase() + rule.slice(1)}
              </label>
            ))}
          </div>
        ) : <span />}
        {!existing && <Button size="xs" variant="ghost" onClick={() => set({ skip: !c.skip })}>{c.skip ? 'Include' : 'Skip'}</Button>}
      </div>
    </div>
  )
}

/** The override a note offers: one click for keep-as-written, a picker where there is a choice to make. */
function NoteAction({ column: c, kind, label, set }: { column: Column; kind: string; label?: string; set: (p: Partial<ColumnChoice>) => void }) {
  const [open, setOpen] = useState(false)
  if (!label) return null
  const reading = (patch: Partial<ColumnChoice['reading'] & object>) => set({ reading: { ...c.reading, ...patch } })
  const select = 'h-7 rounded border bg-background px-1'
  switch (kind) {
    case 'trimmed': return <Button size="xs" variant="outline" onClick={() => reading({ keepSpaces: true })}>{label}</Button>
    case 'https': return <Button size="xs" variant="outline" onClick={() => reading({ keepLinks: true })}>{label}</Button>
    case 'phones': return <Button size="xs" variant="outline" onClick={() => reading({ keepPhones: true })}>{label}</Button>
    case 'merged': return <Button size="xs" variant="outline" onClick={() => reading({ keepSpellingsApart: true })}>{label}</Button>
    case 'percentReading': return (
      <Button size="xs" variant="outline" onClick={() => reading({ percentReading: c.reading.percentReading === 'fractions' ? 'percentages' : 'fractions' })}>{label}</Button>
    )
  }
  if (!open) return <Button size="xs" variant="outline" onClick={() => setOpen(true)}>{label}</Button>
  const done = (patch: Partial<ColumnChoice['reading'] & object>) => { reading(patch); setOpen(false) }
  switch (kind) {
    case 'timeZone': return (
      <select aria-label={`Time zone of ${c.name}`} className={select} value={c.reading.timeZone} onChange={(e) => done({ timeZone: e.target.value })}>
        {ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
      </select>
    )
    case 'dateOrder': return (
      <select aria-label={`Date order of ${c.name}`} className={select} value={c.reading.dateOrder} onChange={(e) => done({ dateOrder: e.target.value as 'day/month' | 'month/day' })}>
        <option value="day/month">day/month</option><option value="month/day">month/day</option>
      </select>
    )
    case 'timeShownTo': return (
      <select aria-label={`Times of ${c.name} shown to`} className={select} value={c.settings.timeShownTo}
        onChange={(e) => { set({ settings: { ...c.settings, timeShownTo: e.target.value as 'minutes' | 'seconds' | 'milliseconds' } }); setOpen(false) }}>
        <option value="minutes">the minute</option><option value="seconds">the second</option><option value="milliseconds">the millisecond</option>
      </select>
    )
    case 'phoneCountry': return (
      <select aria-label={`Phone country of ${c.name}`} className={select} value={c.reading.phoneCountry} onChange={(e) => done({ phoneCountry: e.target.value })}>
        {COUNTRIES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    )
  }
  return null
}
