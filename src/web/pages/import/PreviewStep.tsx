import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { api, unwrap } from '@/lib/api'
import type { StepProps } from './ImportPage'

export function PreviewStep({ plan, choices, onStarted }: StepProps & { onStarted: (importId: number) => void }) {
  const [typing, setTyping] = useState(false)
  const [typed, setTyped] = useState('')
  const start = useMutation({
    mutationFn: (confirmedCount?: number) => unwrap(api.imports.post({ choices, previewed: plan.stamp, ...(confirmedCount !== undefined ? { confirmedCount } : {}) })),
    onSuccess: (r) => onStarted(r.importId),
  })
  const p = plan.preview
  const big = p.needsTyping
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
        {p.warnings.map((w) => <p key={w} className="rounded-md bg-info-bg px-3 py-2 text-sm text-info">{w}</p>)}
        {p.leftOut && <p className="text-sm text-muted-foreground">{p.leftOut}</p>}
        {p.problem && <p role="alert" className="text-sm text-bad">{p.problem}</p>}
        {start.error && <p role="alert" className="text-sm text-bad">{start.error.message}</p>}
        <Button className="justify-self-start" onClick={() => (big ? setTyping(true) : start.mutate(undefined))} disabled={!p.canImport || start.isPending}>{p.button}</Button>
      </CardContent>
      {big !== null && (
        <AlertDialog open={typing} onOpenChange={setTyping}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Update {big.toLocaleString('en-US')} rows?</AlertDialogTitle>
              <AlertDialogDescription>Undo can't restore their old values. Type {big} to start.</AlertDialogDescription>
            </AlertDialogHeader>
            <Input aria-label={`Type ${big} to start`} value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoFocus />
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={typed.trim() !== String(big)} onClick={() => start.mutate(big)}>Import</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Card>
  )
}
