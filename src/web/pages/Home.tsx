import { Link } from '@tanstack/react-router'
import { FileSpreadsheet, Table2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useModules } from '@/lib/queries'

export function HomePage() {
  const modules = useModules()
  if (modules.isPending) return <p className="text-muted-foreground">Loading…</p>
  if (modules.error) return <p role="alert" className="text-bad">{modules.error.message}</p>
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">Modules</h1>
      {!modules.data.length && <p className="text-muted-foreground">You don't have access to any modules yet. Ask an admin to share a table with you.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {modules.data.map((m) => (
          <Card key={m.id}>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>{m.name}</CardTitle>
              <Button asChild size="sm" variant="outline">
                <Link to="/modules/$moduleId/import" params={{ moduleId: String(m.id) }}>
                  <FileSpreadsheet aria-hidden /> Import from a file
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {m.tables.length === 0 ? (
                <p className="text-sm text-muted-foreground">No tables yet.</p>
              ) : (
                <ul className="grid gap-1">
                  {m.tables.map((t) => (
                    <li key={t.id}>
                      <Link to="/tables/$tableId" params={{ tableId: String(t.id) }} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent">
                        <Table2 className="size-4 text-muted-foreground" aria-hidden /> {t.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
