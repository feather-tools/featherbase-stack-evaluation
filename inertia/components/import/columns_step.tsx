import type { ColumnOverride, ColumnReview, ImportDraft, Review } from '@shared/review'
import { COLUMN_TYPE_LABELS, COLUMN_TYPES, type ColumnType } from '@shared/types'
import { CURRENCIES } from '@shared/currencies'
import { getCountries } from 'libphonenumber-js/min'
import { cn } from '~/lib/utils'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { NativeSelect } from '~/components/ui/native_select'
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover'

/** Every type a new column can have; Link arrives with slice 3 (3.5). */
const OFFERED: ColumnType[] = COLUMN_TYPES.filter((t) => t !== 'link')

const COUNTRIES: string[] = getCountries()
const regionName = (code: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

const TIME_ZONES: string[] = (() => {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC']
  }
})()

type Update = (change: (d: ImportDraft) => ImportDraft, options?: { debounce?: boolean }) => void

function setOverride(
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
export function ColumnsStep({ review, update }: { review: Review; update: Update }) {
  return (
    <section className="grid gap-4">
      <div>
        <h2 className="text-lg font-semibold">
          Columns of the new table “{review.destination?.name}”
        </h2>
        <p className="text-sm text-muted-foreground">
          Each type is chosen for you, with the reason. Change any of them.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {review.columns!.map((column) => (
          <ColumnCard key={column.position} column={column} update={update} />
        ))}
      </div>
    </section>
  )
}

function ColumnCard({ column, update }: { column: ColumnReview; update: Update }) {
  const id = `column-${column.position}`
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
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-type`}>Type</Label>
        <NativeSelect
          id={`${id}-type`}
          value={COLUMN_TYPE_LABELS[column.type]}
          onChange={(e) => {
            const type = OFFERED.find((t) => COLUMN_TYPE_LABELS[t] === e.target.value)
            if (type) setOverride(update, column.position, { type })
          }}
        >
          {OFFERED.map((t) => (
            <option key={t} value={COLUMN_TYPE_LABELS[t]}>
              {COLUMN_TYPE_LABELS[t]}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">{column.why}</p>
      </div>
      {column.skip ? (
        <Badge variant="secondary">skipped</Badge>
      ) : column.misfitCount === 0 ? (
        <Badge variant="outline" className="w-fit">
          {column.fit}
        </Badge>
      ) : (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="w-fit border-destructive text-destructive"
            >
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
      )}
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

/** A default the app chose, with its override. */
function NoteLine({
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
            <option key={c} value={c}>
              {regionName(c)}
            </option>
          ))}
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
