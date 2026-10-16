import type { ColumnOverride, ColumnReview, ImportDraft, Review } from '@shared/review'
import { COLUMN_TYPE_LABELS, COLUMN_TYPES, type ColumnType } from '@shared/types'
import { CURRENCIES } from '@shared/currencies'
import { COUNTRIES, TIME_ZONES } from '~/lib/regions'
import { cn } from '~/lib/utils'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Checkbox } from '~/components/ui/checkbox'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { NativeSelect } from '~/components/ui/native_select'
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover'

/** Every type a new column can have; Link arrives with slice 3 (3.5). */
const OFFERED: ColumnType[] = COLUMN_TYPES.filter((t) => t !== 'link')

export type Update = (
  change: (d: ImportDraft) => ImportDraft,
  options?: { debounce?: boolean }
) => void

export function setOverride(
  update: Update,
  position: number,
  change: ColumnOverride,
  options?: { debounce?: boolean }
) {
  update(
    (d) => ({
      ...d,
      columns: { ...d.columns, [position]: { ...d.columns?.[String(position)], ...change } },
    }),
    options
  )
}

/** Review the columns of a new table: type and why, samples, how many fit, and every default. */
export function ColumnsStep({
  review,
  update,
  draft,
}: {
  review: Review
  update: Update
  draft: ImportDraft | null
}) {
  return (
    <section className="grid gap-4">
      <div>
        <h2 className="text-lg font-semibold">
          Columns of the new table “
          {review.destination?.kind === 'new' ? review.destination.name : ''}”
        </h2>
        <p className="text-sm text-muted-foreground">
          Each type is chosen for you, with the reason. Change any of them.
        </p>
      </div>
      <div className="grid gap-1.5 sm:max-w-xs">
        <Label htmlFor="display-column">Records show as</Label>
        <NativeSelect
          id="display-column"
          value={String(draft?.displayColumn ?? review.displayColumn ?? '')}
          onChange={(e) => update((d) => ({ ...d, displayColumn: Number(e.target.value) }))}
        >
          {review
            .columns!.filter((c) => !c.skip)
            .map((c) => (
              <option key={c.position} value={c.position}>
                {c.name}
              </option>
            ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">
          The display column: what a link to one of its records shows.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {review.columns!.map((column) => (
          <ColumnCard
            key={column.position}
            column={column}
            update={update}
            linkTargets={review.linkTargets}
            chosen={draft?.columns?.[String(column.position)] ?? {}}
          />
        ))}
      </div>
    </section>
  )
}

function ColumnCard({
  column,
  update,
  linkTargets,
  chosen,
}: {
  column: ColumnReview
  update: Update
  linkTargets: Review['linkTargets']
  /** What I chose for this column, shown at once while the review catches up. */
  chosen: ColumnOverride
}) {
  const id = `column-${column.position}`
  const rule = (name: 'required' | 'unique' | 'key') => chosen[name] ?? column[name]
  const isKey = rule('key')
  return (
    <div
      role="group"
      aria-label={column.header}
      className={cn('grid content-start gap-3 rounded-md border p-3', column.skip && 'opacity-60')}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-name`} className="sr-only">
          Column name
        </Label>
        <Input
          id={`${id}-name`}
          defaultValue={column.name}
          aria-label="Column name"
          onChange={(e) =>
            setOverride(update, column.position, { name: e.target.value }, { debounce: true })
          }
        />
      </div>
      {column.nameNote && <p className="text-xs text-muted-foreground">{column.nameNote}</p>}
      <TypeSelect column={column} update={update} linkTargets={linkTargets} chosen={chosen} />
      {column.skip ? <Badge variant="secondary">skipped</Badge> : <FitBadge column={column} />}
      {column.counts.map((line) => (
        <p key={line} className="text-sm text-destructive">
          {line}
        </p>
      ))}
      <div className="flex flex-wrap gap-3 text-sm">
        {(['required', 'unique', 'key'] as const).map((name) => (
          <Label key={name} className="flex items-center gap-1.5 font-normal">
            <Checkbox
              checked={rule(name) || (name !== 'key' && isKey)}
              disabled={name !== 'key' && isKey}
              onCheckedChange={(checked) =>
                setOverride(update, column.position, { [name]: checked === true })
              }
            />
            {name === 'key' ? 'Key' : name === 'required' ? 'Required' : 'Unique'}
          </Label>
        ))}
      </div>
      <p className="text-sm" aria-label="First values">
        {column.samples.join(' · ') || <span className="text-muted-foreground">No values</span>}
      </p>
      {column.notes.map((note, i) => (
        <NoteLine key={`${note.kind}-${i}`} note={note} column={column} update={update} />
      ))}
      <div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOverride(update, column.position, { skip: !column.skip })}
        >
          {column.skip ? 'Include' : 'Skip'}
        </Button>
      </div>
    </div>
  )
}

/** The type of a new column, with why it was chosen; Link offers the tables I can view. */
export function TypeSelect({
  column,
  update,
  linkTargets,
  chosen,
}: {
  column: ColumnReview
  update: Update
  linkTargets: Review['linkTargets']
  chosen: ColumnOverride
}) {
  const id = `column-${column.position}`
  // Option values are what people read ("Whole number", "Link to Suppliers").
  const linkLabel = (t: { name: string }) => `Link to ${t.name}`
  const type = chosen.type ?? column.type
  const linkTableId = chosen.linkTableId ?? column.linkTableId
  const current =
    type === 'link'
      ? linkLabel(linkTargets.find((t) => t.id === linkTableId) ?? { name: '…' })
      : COLUMN_TYPE_LABELS[type]
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-type`}>Type</Label>
      <NativeSelect
        id={`${id}-type`}
        value={current}
        onChange={(e) => {
          const target = linkTargets.find((t) => linkLabel(t) === e.target.value)
          if (target) {
            setOverride(update, column.position, { type: 'link', linkTableId: target.id })
            return
          }
          const picked = OFFERED.find((t) => COLUMN_TYPE_LABELS[t] === e.target.value)
          if (picked) setOverride(update, column.position, { type: picked })
        }}
      >
        {OFFERED.map((t) => (
          <option key={t} value={COLUMN_TYPE_LABELS[t]}>
            {COLUMN_TYPE_LABELS[t]}
          </option>
        ))}
        {linkTargets.length > 0 && (
          <optgroup label="Link to another table">
            {linkTargets.map((t) => (
              <option key={t.id} value={linkLabel(t)}>
                {linkLabel(t)}
              </option>
            ))}
          </optgroup>
        )}
      </NativeSelect>
      <p className="text-xs text-muted-foreground">{column.why}</p>
    </div>
  )
}

/** "all 40 fit", or "2 of 40 don't fit" opening the values that don't. */
export function FitBadge({ column }: { column: ColumnReview }) {
  if (column.misfitCount === 0) {
    return (
      <Badge variant="outline" className="w-fit">
        {column.fit}
      </Badge>
    )
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="w-fit border-destructive text-destructive">
          {column.fit}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="max-h-72 overflow-y-auto">
        <ul className="grid gap-1 text-sm">
          {column.misfits.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        {column.moreMisfits > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            and {column.moreMisfits.toLocaleString('en-US')} more
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** A default the app chose, with its override. */
export function NoteLine({
  note,
  column,
  update,
}: {
  note: ColumnReview['notes'][number]
  column: ColumnReview
  update: Update
}) {
  const { action } = note
  const control = () => {
    if (!action) return null
    if (action.value !== undefined) {
      return (
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() =>
            setOverride(update, column.position, {
              [action.override]: action.value,
            } as ColumnOverride)
          }
        >
          {action.label}
        </Button>
      )
    }
    if (action.override === 'decimalPlaces') {
      return (
        <NativeSelect
          aria-label="Decimal places"
          className="h-7 w-20"
          value={String(column.decimalPlaces ?? 0)}
          onChange={(e) =>
            setOverride(update, column.position, { decimalPlaces: Number(e.target.value) })
          }
        >
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </NativeSelect>
      )
    }
    if (action.override === 'currency') {
      return (
        <NativeSelect
          aria-label="Currency"
          className="h-7 w-24"
          value={column.currency ?? ''}
          onChange={(e) => setOverride(update, column.position, { currency: e.target.value })}
        >
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.symbol} {c.code}
            </option>
          ))}
        </NativeSelect>
      )
    }
    if (action.override === 'dateOrder') {
      return (
        <NativeSelect
          aria-label="Date order"
          className="h-7 w-36"
          value={column.dateOrder}
          onChange={(e) =>
            setOverride(update, column.position, {
              dateOrder: e.target.value as ColumnReview['dateOrder'],
            })
          }
        >
          <option value="dmy">day/month</option>
          <option value="mdy">month/day</option>
        </NativeSelect>
      )
    }
    if (action.override === 'phoneCountry') {
      return (
        <NativeSelect
          aria-label="Phone country"
          className="h-7 w-44"
          value={column.phoneCountry}
          onChange={(e) => setOverride(update, column.position, { phoneCountry: e.target.value })}
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      )
    }
    if (action.override === 'timePrecision') {
      const current = /millisecond/.test(note.text)
        ? 'millisecond'
        : /second/.test(note.text)
          ? 'second'
          : 'minute'
      return (
        <NativeSelect
          aria-label="Show times to the"
          className="h-7 w-36"
          value={current}
          onChange={(e) =>
            setOverride(update, column.position, {
              timePrecision: e.target.value as ColumnOverride['timePrecision'],
            })
          }
        >
          <option value="minute">minute</option>
          <option value="second">second</option>
          <option value="millisecond">millisecond</option>
        </NativeSelect>
      )
    }
    if (action.override === 'timeZone') {
      return (
        <NativeSelect
          aria-label="Time zone"
          className="h-7 w-48"
          value={column.timeZone}
          onChange={(e) => setOverride(update, column.position, { timeZone: e.target.value })}
        >
          {TIME_ZONES.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </NativeSelect>
      )
    }
    return null
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded bg-muted px-2 py-1.5 text-xs">
      <span>{note.text}</span>
      {control()}
    </div>
  )
}
