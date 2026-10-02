import { useEffect, useRef, useState } from 'react'
import type { ImportDraft, Review } from '@shared/review'
import { client } from '~/client'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { NativeSelect } from '~/components/ui/native_select'
import { RadioGroup, RadioGroupItem } from '~/components/ui/radio_group'

type Update = (change: (d: ImportDraft) => ImportDraft, options?: { debounce?: boolean }) => void
type Found = { id: number; name: string; moduleName: string }

/**
 * Choose where the rows go: the best existing table when at least half of
 * the file's columns match, else a new table named from the file; both
 * shown and changeable, with a search of every table I can add to or edit.
 */
export function DestinationStep({ review, update }: { review: Review; update: Update }) {
  const destination = review.destination!
  const creatable = review.modules.filter((m) => m.canCreateTables)
  const isNew = destination.kind === 'new'
  const newName = destination.kind === 'new' ? destination.name : ''

  const chooseTable = (tableId: number) =>
    update((d) => ({ ...d, destination: { kind: 'existing', tableId } }))
  const chooseNew = () => update((d) => ({ ...d, destination: { kind: 'new' } }))

  return (
    <section className="grid gap-4">
      <h2 className="text-lg font-semibold">Where should the rows go?</h2>
      <RadioGroup
        value={isNew ? 'new' : 'existing'}
        onValueChange={(value) => {
          if (value === 'new') chooseNew()
          else if (review.candidates[0]) chooseTable(review.candidates[0].id)
        }}
        aria-label="Destination"
        className="grid gap-3"
      >
        {creatable.length > 0 && (
          <div className="grid gap-3 rounded-md border p-4">
            <div className="flex items-center gap-2">
              <RadioGroupItem value="new" id="dest-new" />
              <Label htmlFor="dest-new">A new table</Label>
            </div>
            {isNew && destination.kind === 'new' && (
              <>
                <div className="grid gap-3 pl-6 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="table-name">Table name</Label>
                    <Input
                      id="table-name"
                      key={`${destination.moduleId}`}
                      defaultValue={newName}
                      maxLength={100}
                      aria-invalid={review.nameTakenBy ? 'true' : 'false'}
                      onChange={(e) => {
                        const name = e.target.value
                        update(
                          (d) => ({
                            ...d,
                            destination: {
                              kind: 'new',
                              ...(d.destination?.kind === 'new' ? d.destination : {}),
                              name,
                            },
                          }),
                          { debounce: true }
                        )
                      }}
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="table-module">Module</Label>
                    <NativeSelect
                      id="table-module"
                      value={String(destination.moduleId)}
                      onChange={(e) => {
                        const moduleId = Number(e.target.value)
                        update((d) => ({
                          ...d,
                          destination: {
                            kind: 'new',
                            ...(d.destination?.kind === 'new' ? d.destination : {}),
                            moduleId,
                          },
                        }))
                      }}
                    >
                      {creatable.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
                {review.nameTakenBy ? (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <p role="alert" className="text-sm text-destructive">
                      {review.blockers.find((b) => b.includes('already has a table'))}
                    </p>
                    {review.nameTakenBy.canImportInto && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => chooseTable(review.nameTakenBy!.id)}
                      >
                        Import into {review.nameTakenBy.name}
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="pl-6 text-sm text-muted-foreground">
                    Named from the file; in {destination.moduleName}.
                  </p>
                )}
              </>
            )}
          </div>
        )}
        <div className="grid gap-3 rounded-md border p-4">
          <div className="flex items-center gap-2">
            <RadioGroupItem
              value="existing"
              id="dest-existing"
              disabled={review.candidates.length === 0 && isNew}
            />
            <Label htmlFor="dest-existing">An existing table</Label>
          </div>
          {destination.kind === 'existing' && (
            <p className="pl-6 text-sm">
              Into <strong>{destination.tableName}</strong> ({destination.moduleName})
            </p>
          )}
          {review.candidates.length > 0 && (
            <div className="grid gap-1 pl-6">
              <p className="text-sm text-muted-foreground">Best matches</p>
              <ul className="grid gap-1">
                {review.candidates.map((c) => (
                  <li key={c.id}>
                    <Button
                      variant={
                        destination.kind === 'existing' && destination.tableId === c.id
                          ? 'secondary'
                          : 'ghost'
                      }
                      size="sm"
                      onClick={() => chooseTable(c.id)}
                    >
                      {c.name} ({c.moduleName}, {c.matches} of {c.total} columns match)
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <TableSearch onChoose={chooseTable} />
        </div>
      </RadioGroup>
    </section>
  )
}

/** "I search for a table": every table I can add to or edit, from every module. */
function TableSearch({ onChoose }: { onChoose: (tableId: number) => void }) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<Found[]>([])
  const latest = useRef(0)
  useEffect(() => {
    const ask = ++latest.current
    if (!text.trim()) return
    const timer = setTimeout(async () => {
      const result = (await client.request('imports.tables', {
        query: { q: text },
      } as any)) as unknown as {
        tables: Found[]
      }
      if (ask === latest.current) setFound(result.tables)
    }, 250)
    return () => clearTimeout(timer)
  }, [text])
  const shown = text.trim() ? found : []
  return (
    <div className="grid gap-1.5 pl-6">
      <Label htmlFor="table-search">Search all tables</Label>
      <Input
        id="table-search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Table name"
      />
      {shown.length > 0 && (
        <ul className="grid gap-1" aria-label="Tables found">
          {shown.map((t) => (
            <li key={t.id}>
              <Button variant="ghost" size="sm" onClick={() => onChoose(t.id)}>
                {t.name} ({t.moduleName})
              </Button>
            </li>
          ))}
        </ul>
      )}
      {text.trim() && found.length === 0 && (
        <p className="text-sm text-muted-foreground">No table found.</p>
      )}
    </div>
  )
}
