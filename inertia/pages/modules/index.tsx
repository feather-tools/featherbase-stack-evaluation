import AppLayout from '~/layouts/app'
import { Link } from '@adonisjs/inertia/react'
import { FileUp, Table2 } from 'lucide-react'
import { Button } from '~/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card'

type Props = {
  modules: {
    id: number
    name: string
    canCreateTables: boolean
    tables: { id: number; name: string }[]
  }[]
}

export default function ModulesIndex({ modules }: Props) {
  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Modules</h1>
      {modules.length === 0 && <p className="text-muted-foreground">There are no modules yet.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {modules.map((module) => (
          <Card key={module.id}>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>
                <h2>{module.name}</h2>
              </CardTitle>
              <Button asChild size="sm" variant="outline">
                <Link route="imports.create" routeParams={{ id: module.id }}>
                  <FileUp /> Import a file
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {module.tables.length === 0 ? (
                <p className="text-sm text-muted-foreground">No tables you can see yet.</p>
              ) : (
                <ul className="grid gap-1">
                  {module.tables.map((table) => (
                    <li key={table.id}>
                      <Link
                        route="tables.show"
                        routeParams={{ id: table.id }}
                        className="inline-flex items-center gap-2 text-sm hover:underline"
                      >
                        <Table2 className="size-4 text-muted-foreground" /> {table.name}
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

ModulesIndex.layout = [AppLayout]
