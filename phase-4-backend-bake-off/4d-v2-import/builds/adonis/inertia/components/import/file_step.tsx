import { useId, useState } from 'react'
import { FileUp } from 'lucide-react'
import { client } from '~/client'
import { Label } from '~/components/ui/label'
import { messageOf } from './use_import_review'

/** Choose a file: upload it, then go straight on to the header row. */
export function FileStep({
  moduleName,
  onUploaded,
}: {
  moduleName: string
  onUploaded: (uploadId: string) => void
}) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function upload(file: File) {
    setBusy(true)
    setError(null)
    try {
      const result = (await client.request('imports.upload', {
        body: { file },
      } as any)) as unknown as {
        uploadId: string
      }
      onUploaded(result.uploadId)
    } catch (e) {
      setError((await messageOf(e)) ?? 'The file could not be uploaded. Try again.')
      setBusy(false)
    }
  }

  return (
    <section className="grid gap-4">
      <h2 className="text-lg font-semibold">Import a file into {moduleName}</h2>
      <Label
        htmlFor={id}
        className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-10 text-center hover:bg-accent"
      >
        <FileUp className="size-6" aria-hidden="true" />
        <span className="font-medium">{busy ? 'Uploading…' : 'Choose a file'}</span>
        <span className="text-sm font-normal text-muted-foreground">
          .xlsx, .xls or .csv, up to 50 MB
        </span>
      </Label>
      <input
        id={id}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void upload(file)
          e.target.value = ''
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}
