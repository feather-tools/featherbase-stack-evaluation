import AppLayout from '~/layouts/app'
import { router } from '@inertiajs/react'
import { RequestButton } from '~/components/request_button'
import { formatWhen } from '@shared/history'
import { useViewer } from '~/lib/viewer'

type Props = { tables: { id: number; name: string; moduleName: string; removedAt: string }[] }

/** Removed tables I own: Restore brings one back with its records and history. */
export default function TrashIndex({ tables }: Props) {
  const viewer = useViewer()
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Trash</h1>
      {tables.length === 0 ? (
        <p className="text-muted-foreground">Nothing is in the trash.</p>
      ) : (
        <ul className="grid gap-2" aria-label="Removed tables">
          {tables.map((table) => (
            <li
              key={table.id}
              aria-label={table.name}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
            >
              <div>
                <p className="font-medium">{table.name}</p>
                <p className="text-sm text-muted-foreground">
                  {table.moduleName} · removed {formatWhen(table.removedAt, viewer.timeZone)}
                </p>
              </div>
              <RequestButton
                route="tables.restore"
                id={table.id}
                variant="outline"
                size="sm"
                onDone={() => router.visit(`/tables/${table.id}`)}
              >
                Restore
              </RequestButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

TrashIndex.layout = [AppLayout]
