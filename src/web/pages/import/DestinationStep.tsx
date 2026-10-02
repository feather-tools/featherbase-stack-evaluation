import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useModules } from '@/lib/queries'
import type { StepProps } from './ImportPage'

export function DestinationStep({ plan, update }: StepProps) {
  const d = plan.destination
  const modules = useModules().data?.filter((m) => m.canCreateTables) ?? []
  const [name, setName] = useState(d.name)
  useEffect(() => setName(d.name), [d.name])
  // send the name once typing pauses, so each keystroke doesn't re-plan
  useEffect(() => {
    if (name === d.name || !name.trim()) return
    const t = setTimeout(() => update({ destination: { kind: 'new', moduleId: d.moduleId, name } }), 300)
    return () => clearTimeout(t)
  }, [name])
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where should the rows go?</CardTitle>
        <CardDescription>A new table, named from the file, in {d.moduleName}, where you started.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="table-name">New table name</Label>
          <Input id="table-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(d.problem)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="module">Module</Label>
          <select id="module" className="h-9 rounded-md border bg-background px-3 text-sm" value={d.moduleId}
            onChange={(e) => update({ destination: { kind: 'new', moduleId: Number(e.target.value), name } })}>
            {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        {d.problem && <p role="alert" className="text-sm text-bad sm:col-span-2">{d.problem}</p>}
      </CardContent>
    </Card>
  )
}
