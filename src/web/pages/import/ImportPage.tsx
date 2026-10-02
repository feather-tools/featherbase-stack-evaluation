// The import wizard. Its state is the ImportChoices object in the URL; every screen is a
// view of the server's plan for those choices, so the browser never re-implements a rule.
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import type { ImportChoices, ImportPlan } from '../../../server/imports'
import { Button } from '@/components/ui/button'
import { api, unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ColumnsStep } from './ColumnsStep'
import { DestinationStep } from './DestinationStep'
import { FileStep } from './FileStep'
import { HeaderStep } from './HeaderStep'
import { MappingStep } from './MappingStep'
import { PreviewStep } from './PreviewStep'
import { SheetStep } from './SheetStep'

const route = getRouteApi('/modules/$moduleId/import')
const TITLES: Record<string, string> = { file: 'File', sheet: 'Sheet', header: 'Header row', destination: 'Destination', columns: 'Columns', preview: 'Preview' }

export type StepProps = { plan: ImportPlan; choices: ImportChoices; update: (patch: Partial<ImportChoices>) => void }

export function ImportPage() {
  const { moduleId } = route.useParams()
  const { step, choices } = route.useSearch()
  const navigate = useNavigate()
  const startedFromModuleId = Number(moduleId)

  const plan = useQuery({
    queryKey: ['plan', choices],
    queryFn: () => unwrap(api.imports.plan.post(choices!)),
    enabled: Boolean(choices?.fileId),
    placeholderData: keepPreviousData, // keep showing the last plan while the next one is worked out
  })

  const go = (next: { step?: string; choices?: ImportChoices }, replace = false) =>
    navigate({ to: '/modules/$moduleId/import', params: { moduleId }, search: { step: next.step ?? step, choices: next.choices ?? choices }, replace })
  const update = (patch: Partial<ImportChoices>) => go({ choices: { ...choices!, ...patch } }, true)

  const cancel = useMutation({
    mutationFn: async () => { if (choices?.fileId) await api.imports.files({ fileId: choices.fileId }).delete() },
    onSettled: () => navigate({ to: '/' }),
  })

  if (!choices?.fileId)
    return <FileStep onUploaded={(fileId) => go({ step: undefined, choices: { fileId, startedFromModuleId } })} />

  if (plan.error) return (
    <div className="grid gap-4">
      <p role="alert" className="rounded-md bg-bad-bg px-3 py-2 text-bad">{plan.error.message}</p>
      <Button variant="outline" className="justify-self-start" onClick={() => go({ step: undefined, choices: undefined as never })}>Choose another file</Button>
    </div>
  )
  if (!plan.data) return <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Reading the file…</p>

  const steps = ['file', ...plan.data.steps]
  const current = step && steps.includes(step) ? step : plan.data.steps[0]
  const index = steps.indexOf(current)
  const props: StepProps = { plan: plan.data, choices, update }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Import {plan.data.file.name}</h1>
        {plan.isFetching && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" aria-hidden /> Updating…</span>}
      </div>
      <ol className="flex flex-wrap gap-1.5" aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s} aria-current={s === current ? 'step' : undefined}
            className={cn('rounded-full px-3 py-1 text-xs', s === current ? 'bg-primary text-primary-foreground' : i < index ? 'bg-ok-bg text-ok' : 'bg-muted text-muted-foreground')}>
            {i + 1} · {s === 'columns' && plan.data.destination.kind === 'existing' ? 'Map and mode' : TITLES[s]}
          </li>
        ))}
      </ol>
      {current === 'sheet' && <SheetStep {...props} />}
      {current === 'header' && <HeaderStep {...props} />}
      {current === 'destination' && <DestinationStep {...props} />}
      {current === 'columns' && (plan.data.destination.kind === 'existing' ? <MappingStep {...props} /> : <ColumnsStep {...props} />)}
      {current === 'preview' && <PreviewStep {...props} onStarted={(importId) => navigate({ to: '/imports/$importId', params: { importId: String(importId) } })} />}
      <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
        <div className="flex gap-2">
          <Button variant="outline" disabled={index <= 1} onClick={() => go({ step: steps[index - 1] })}>Back</Button>
          <Button variant="ghost" onClick={() => cancel.mutate()}>Cancel</Button>
        </div>
        {current !== 'preview' && (
          <Button onClick={() => go({ step: steps[index + 1] })} disabled={Boolean(plan.data.file.problem) || (current === 'destination' && Boolean(plan.data.destination.problem))}>
            {steps[index + 1] === 'preview' ? 'Preview import' : 'Next'}
          </Button>
        )}
      </div>
    </div>
  )
}
