import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api, unwrap } from '@/lib/api'
import type { StepProps } from './ImportPage'

export function PreviewStep({ plan, choices, onStarted }: StepProps & { onStarted: (importId: number) => void }) {
  const start = useMutation({
    mutationFn: () => unwrap(api.imports.post({ choices, previewed: plan.stamp })),
    onSuccess: (r) => onStarted(r.importId),
  })
  const p = plan.preview
  return (
    <Card>
      <CardHeader>
        <CardTitle>Preview</CardTitle>
        <CardDescription>Nothing has been saved yet.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <p className="text-lg font-medium" data-testid="preview-counts">{p.countsText}</p>
        {p.grouped.length > 0 && (
          <ul className="grid gap-1 rounded-md bg-warn-bg p-3 text-sm text-warn">
            {p.grouped.map((g) => <li key={g}>{g}</li>)}
          </ul>
        )}
        {p.leftOut && <p className="text-sm text-muted-foreground">{p.leftOut}</p>}
        {start.error && <p role="alert" className="text-sm text-bad">{start.error.message}</p>}
        <Button className="justify-self-start" onClick={() => start.mutate()} disabled={!p.canImport || start.isPending}>{p.button}</Button>
      </CardContent>
    </Card>
  )
}
