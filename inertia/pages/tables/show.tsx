import AppLayout from '~/layouts/app'
import { Form, Link } from '@adonisjs/inertia/react'
import { Button } from '~/components/ui/button'
import { router } from '@inertiajs/react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs'
import { RowsToFixTab } from '~/components/rows_to_fix/rows_to_fix_tab'
import { ImportLines } from '~/components/import_history/import_lines'
import type { ImportLine } from '@shared/history'
import type { RowsToFixPage } from '@shared/rows_to_fix'
import { formatValue } from '@shared/display'
import type { ColumnType, StoredValue } from '@shared/types'
import { useViewer } from '~/lib/viewer'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'

type Props = {
  tab: 'records' | 'imports' | 'rows-to-fix'
  rowsToFix: RowsToFixPage | null
  imports: ImportLine[] | null
  rowsToFixCount: number
  table: { id: number; name: string; moduleId: number }
  columns: {
    ref: string
    name: string
    type: ColumnType
    decimalPlaces: number | null
    currency: string | null
    dateFormat: string | null
  }[]
  records: {
    id: number
    version: number
    values: Record<string, StoredValue>
    titles: Record<string, string>
  }[]
  total: number
  page: number
  perPage: number
  /** The table's owner (or an admin) can remove it: it goes to the trash. */
  canRemove: boolean
}

const NUMERIC: ColumnType[] = ['whole_number', 'number', 'currency', 'percent']

export default function TableShow(props: Props) {
  const { table, tab, rowsToFixCount } = props
  const go = (next: string) =>
    router.visit(`/tables/${table.id}${next === 'records' ? '' : `?tab=${next}`}`, {
      preserveScroll: true,
    })
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{table.name}</h1>
        {props.canRemove && (
          <Form route="tables.remove" routeParams={{ id: table.id }}>
            <Button type="submit" variant="outline" size="sm">
              Remove table
            </Button>
          </Form>
        )}
      </div>
      <Tabs value={tab} onValueChange={go}>
        <TabsList>
          <TabsTrigger value="records">Records</TabsTrigger>
          <TabsTrigger value="imports">Imports</TabsTrigger>
          <TabsTrigger value="rows-to-fix">
            Rows to fix ({rowsToFixCount.toLocaleString('en-US')})
          </TabsTrigger>
        </TabsList>
        <TabsContent value="records">
          <RecordsTab {...props} />
        </TabsContent>
        <TabsContent value="imports">
          {props.imports && <ImportLines lines={props.imports} />}
        </TabsContent>
        <TabsContent value="rows-to-fix">
          {props.rowsToFix && <RowsToFixTab tableId={table.id} page={props.rowsToFix} />}
        </TabsContent>
      </Tabs>
    </div>
  )
}

function RecordsTab({ table, columns, records, total, page, perPage }: Props) {
  const viewer = useViewer()
  const pages = Math.max(1, Math.ceil(total / perPage))
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        {total.toLocaleString('en-US')} {total === 1 ? 'record' : 'records'}
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((c) => (
                <TableHead
                  key={c.ref}
                  className={NUMERIC.includes(c.type) ? 'text-right' : undefined}
                >
                  {c.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.map((record) => (
              <TableRow key={record.id}>
                {columns.map((c) => (
                  <TableCell
                    key={c.ref}
                    className={
                      NUMERIC.includes(c.type) ? 'text-right tabular-nums' : 'whitespace-pre-wrap'
                    }
                  >
                    {c.type === 'link'
                      ? (record.titles[c.ref] ?? '')
                      : formatValue(record.values[c.ref] ?? null, c, viewer)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {page > 1 && (
            <Link route="tables.show" routeParams={{ id: table.id }} qs={{ page: page - 1 }}>
              Previous
            </Link>
          )}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link route="tables.show" routeParams={{ id: table.id }} qs={{ page: page + 1 }}>
              Next
            </Link>
          )}
        </nav>
      )}
    </div>
  )
}

TableShow.layout = [AppLayout]
