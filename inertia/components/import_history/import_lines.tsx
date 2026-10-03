import { Link } from '@adonisjs/inertia/react'
import { Download } from 'lucide-react'
import type { ImportLine } from '@shared/history'
import { formatWhen, undoneText } from '@shared/history'
import { useViewer } from '~/lib/viewer'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'

const STATUS_VARIANT: Record<
  ImportLine['status'],
  'default' | 'secondary' | 'outline' | 'destructive'
> = {
  Importing: 'secondary',
  Done: 'outline',
  Interrupted: 'destructive',
  Undone: 'secondary',
}

/**
 * Import history lines: file, who, when, counts and status; "Download
 * file" for people who can edit the table. `showTable` adds the table's
 * name, for the app's Imports page.
 */
export function ImportLines({
  lines,
  showTable = false,
}: {
  lines: ImportLine[]
  showTable?: boolean
}) {
  const viewer = useViewer()
  if (lines.length === 0) {
    return <p className="text-sm text-muted-foreground">No imports yet.</p>
  }
  return (
    <ul className="grid gap-2" aria-label="Imports">
      {lines.map((line) => (
        <li
          key={line.id}
          aria-label={`Import of ${line.fileName}`}
          className="grid gap-1 rounded-md border p-3 sm:grid-cols-[1fr_auto] sm:items-center"
        >
          <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                route="imports.show"
                routeParams={{ id: line.id }}
                className="font-medium hover:underline"
              >
                {line.fileName}
              </Link>
              <Badge variant={STATUS_VARIANT[line.status]}>{line.status}</Badge>
              {showTable && (
                <span className="text-sm text-muted-foreground">
                  into {line.tableName}
                  {line.tableRemoved && ' (table removed)'}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {line.createdBy}, {formatWhen(line.createdAt, viewer.timeZone)}
              {line.counts && ` · ${line.counts}`}
            </p>
            {line.stopReason && <p className="text-sm text-destructive">{line.stopReason}</p>}
            {line.undone && <p className="text-sm">{undoneText(line.undone, viewer.timeZone)}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {line.can.download && (
              <Button asChild variant="outline" size="sm">
                <a href={`/imports/${line.id}/file`} download>
                  <Download /> Download file
                </a>
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
