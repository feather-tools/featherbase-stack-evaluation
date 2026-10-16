import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { StepProps } from './ImportPage'

export function DestinationStep({ plan, update }: StepProps) {
  const d = plan.destination
  const intoNew = d.kind === 'new'
  const fileName = plan.file.name
  const [name, setName] = useState(intoNew ? d.name : '')
  const [search, setSearch] = useState('')
  useEffect(() => { if (d.kind === 'new') setName(d.name) }, [d.kind === 'new' ? d.name : ''])
  // send the name once typing pauses, so each keystroke doesn't re-plan
  useEffect(() => {
    if (d.kind !== 'new' || name === d.name || !name.trim()) return
    const t = setTimeout(() => update({ destination: { kind: 'new', moduleId: d.moduleId, name } }), 300)
    return () => clearTimeout(t)
  }, [name])
  const found = useQuery({
    queryKey: ['destinations', search],
    queryFn: () => unwrap(api.imports.destinations.get({ query: { q: search } })),
    enabled: search.trim().length > 0,
  })
  const choose = (tableId: number) => update({ destination: { kind: 'existing', tableId } })
  const option = (o: { tableId: number; name: string; moduleName: string }, detail?: string) => {
    const on = d.kind === 'existing' && d.tableId === o.tableId
    return (
      <button key={o.tableId} type="button" onClick={() => choose(o.tableId)} aria-pressed={on}
        className={cn('flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent', on && 'border-info bg-info-bg')}>
        <span><span className="font-medium">{o.name}</span> <span className="text-muted-foreground">in {o.moduleName}</span></span>
        {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
      </button>
    )
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where should the rows go?</CardTitle>
        <CardDescription>
          {d.kind === 'existing' ? `${d.tableName} has the most columns in common with ${fileName}.` : `A new table, named from the file, in ${d.moduleName}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <section className={cn('grid gap-3 rounded-lg border p-3', intoNew && 'border-info')} aria-label="A new table">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="radio" name="destination" checked={intoNew} onChange={() => update({ destination: { kind: 'new' } })} /> A new table
          </label>
          {d.kind === 'new' && (
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="grid gap-1.5">
                <Label htmlFor="table-name">New table name</Label>
                <Input id="table-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(d.problem)} aria-describedby={d.problem ? 'name-problem' : undefined} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="module">Module</Label>
                <select id="module" className="h-9 rounded-md border bg-background px-3 text-sm" value={d.moduleId}
                  onChange={(e) => update({ destination: { kind: 'new', moduleId: Number(e.target.value), name } })}>
                  {d.modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
              {d.problem && (
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                  <p id="name-problem" role="alert" className="text-sm text-bad">{d.problem}</p>
                  {d.offer && <Button size="sm" variant="outline" onClick={() => choose(d.offer!.tableId)}>{d.offer.label}</Button>}
                </div>
              )}
            </div>
          )}
        </section>
        <section className={cn('grid gap-2 rounded-lg border p-3', !intoNew && 'border-info')} aria-label="An existing table">
          <p className="text-sm font-medium">An existing table</p>
          {d.options.length > 0 ? (
            <div className="grid gap-1.5">
              <p className="text-xs text-muted-foreground">Best matches</p>
              {d.options.map((o) => option(o, `${o.matches} of ${o.of} columns match`))}
            </div>
          ) : <p className="text-xs text-muted-foreground">No table has half of this file's columns.</p>}
          <Input placeholder="Search all tables" aria-label="Search tables" value={search} onChange={(e) => setSearch(e.target.value)} />
          {found.data && (found.data.length ? <div className="grid gap-1.5">{found.data.map((o) => option(o))}</div>
            : <p className="text-xs text-muted-foreground">No table you can import into matches "{search}".</p>)}
        </section>
      </CardContent>
    </Card>
  )
}
