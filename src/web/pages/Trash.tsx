import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api, unwrap } from '@/lib/api'

export function TrashPage() {
  const qc = useQueryClient()
  const trash = useQuery({ queryKey: ['trash'], queryFn: () => unwrap(api.trash.get()) })
  const restore = useMutation({
    mutationFn: (tableId: number) => unwrap(api.trash({ tableId }).restore.post()),
    onSuccess: () => { toast.success('Table restored.'); qc.invalidateQueries() },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">Trash</h1>
      {!trash.data ? <p className="text-muted-foreground">Loading…</p> : !trash.data.length ? <p className="text-sm text-muted-foreground">The trash is empty.</p> : (
        <ul className="grid gap-2">
          {trash.data.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <span className="font-medium">{t.name}</span>
              <Button size="sm" variant="outline" onClick={() => restore.mutate(t.id)} disabled={restore.isPending}>Restore</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
