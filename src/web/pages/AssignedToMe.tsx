import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { api, unwrap } from '@/lib/api'

/** "Assigned to me": my waiting rows, by table. */
export function AssignedToMePage() {
  const mine = useQuery({ queryKey: ['assigned-to-me'], queryFn: () => unwrap(api['assigned-to-me'].get()) })
  if (mine.error) return <p role="alert" className="text-bad">{mine.error.message}</p>
  if (!mine.data) return <p className="text-muted-foreground">Loading…</p>
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">Assigned to me</h1>
      {!mine.data.length && <p className="text-sm text-muted-foreground">No rows are waiting for you.</p>}
      {mine.data.map((t) => (
        <section key={t.tableId} className="grid gap-2 rounded-lg border p-3">
          <h2 className="font-medium"><Link to="/tables/$tableId" params={{ tableId: String(t.tableId) }} search={{ tab: 'fix' }} className="underline-offset-2 hover:underline">{t.tableName}</Link> <span className="text-sm font-normal text-muted-foreground">{t.rows.length === 1 ? '1 row' : `${t.rows.length} rows`}</span></h2>
          <ul className="grid gap-1 text-sm">{t.rows.map((r) => <li key={r.id}>Row {r.rowNumber}: {r.problemText}</li>)}</ul>
        </section>
      ))}
    </div>
  )
}
