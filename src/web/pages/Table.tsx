// The read-only table view: rows, 100 at a time (Imports and Rows to fix tabs come in slices 4 and 6).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { display } from '@shared/display'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api, unwrap } from '@/lib/api'
import { useViewer } from '@/lib/queries'
import { RowsToFix } from './RowsToFix'
import { ImportLines } from './ImportLines'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'

const route = getRouteApi('/tables/$tableId')
const PAGE = 100

export function TablePage() {
  const { tableId } = route.useParams()
  const search = route.useSearch()
  const page = search.page ?? 0
  const id = Number(tableId)
  const viewer = useViewer()
  const table = useQuery({ queryKey: ['table', id], queryFn: () => unwrap(api.tables({ tableId: id }).get()) })
  const records = useQuery({
    queryKey: ['records', id, page],
    queryFn: () => unwrap(api.tables({ tableId: id }).records.get({ query: { offset: page * PAGE, limit: PAGE } })),
    placeholderData: keepPreviousData,
  })
  if (table.error) return <p role="alert" className="text-bad">{table.error.message}</p>
  if (!table.data || !records.data || !viewer) return <p className="text-muted-foreground">Loading…</p>
  const pages = Math.max(1, Math.ceil(records.data.total / PAGE))
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{table.data.name}</h1>
        {table.data.rights.own && <RemoveTable tableId={id} name={table.data.name} />}
      </div>
      <Tabs value={search.tab ?? 'rows'}>
        <TabsList>
          <TabsTrigger value="rows" asChild><Link to="/tables/$tableId" params={{ tableId }} search={{}}>Rows ({records.data.total.toLocaleString('en-US')})</Link></TabsTrigger>
          <TabsTrigger value="imports" asChild><Link to="/tables/$tableId" params={{ tableId }} search={{ tab: 'imports' }}>Imports</Link></TabsTrigger>
          <TabsTrigger value="fix" asChild><Link to="/tables/$tableId" params={{ tableId }} search={{ tab: 'fix' }}>{table.data.rowsToFixTab}</Link></TabsTrigger>
        </TabsList>
      </Tabs>
      {search.tab === 'fix' ? <RowsToFix tableId={id} /> : search.tab === 'imports' ? <ImportsTab tableId={id} /> : (<>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16 text-muted-foreground">#</TableHead>
              {table.data.columns.map((c) => <TableHead key={c.id}>{c.name}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.data.rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-muted-foreground">{r.id}</TableCell>
                {table.data.columns.map((c) => (
                  <TableCell key={c.id} className={['whole_number', 'number', 'currency', 'percent'].includes(c.type) ? 'text-right tabular-nums' : ''}>
                    {c.type === 'link' ? (records.data.labels[String(c.id)]?.[r.values[String(c.id)] as number] ?? '') : display(r.values[String(c.id)], c, viewer)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {pages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button asChild variant="outline" size="sm" disabled={page === 0}>
            <Link to="/tables/$tableId" params={{ tableId }} search={{ page: Math.max(0, page - 1) }}>Previous</Link>
          </Button>
          <span>Page {page + 1} of {pages}</span>
          <Button asChild variant="outline" size="sm" disabled={page + 1 >= pages}>
            <Link to="/tables/$tableId" params={{ tableId }} search={{ page: Math.min(pages - 1, page + 1) }}>Next</Link>
          </Button>
        </div>
      )}
      </>)}
    </div>
  )
}

function ImportsTab({ tableId }: { tableId: number }) {
  const lines = useQuery({ queryKey: ['table-imports', tableId], queryFn: () => unwrap(api.tables({ tableId }).imports.get()) })
  if (lines.error) return <p role="alert" className="text-bad">{lines.error.message}</p>
  return lines.data ? <ImportLines lines={lines.data} onChanged={() => lines.refetch()} /> : <p className="text-muted-foreground">Loading…</p>
}

function RemoveTable({ tableId, name }: { tableId: number; name: string }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: () => unwrap(api.tables({ tableId }).remove.post()),
    onSuccess: () => { toast.success(`${name} is in the trash.`); qc.invalidateQueries(); navigate({ to: '/' }) },
    onError: (e) => toast.error(e.message),
  })
  return <Button size="sm" variant="outline" onClick={() => { if (confirm(`Move ${name} to the trash? You can restore it from there.`)) remove.mutate() }}>Remove table</Button>
}
