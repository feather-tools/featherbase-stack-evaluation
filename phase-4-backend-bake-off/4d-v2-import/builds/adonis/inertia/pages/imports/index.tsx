import AppLayout from '~/layouts/app'
import type { ImportLine } from '@shared/history'
import { ImportLines } from '~/components/import_history/import_lines'

/** The app's Imports page, for admins: every import, including those of removed tables. */
export default function ImportsIndex({ imports }: { imports: ImportLine[] }) {
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Imports</h1>
      <ImportLines lines={imports} showTable />
    </div>
  )
}

ImportsIndex.layout = [AppLayout]
