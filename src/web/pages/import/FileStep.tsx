import { useMutation } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api, unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'
import { MAX_UPLOAD_BYTES, TOO_LARGE } from '@shared/wording'

export function FileStep({ onUploaded }: { onUploaded: (fileId: number) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const upload = useMutation({
    mutationFn: (file: File) => unwrap(api.imports.files.post({ file })),
    onSuccess: (r) => onUploaded(r.fileId),
  })
  const [tooLarge, setTooLarge] = useState(false)
  // over 50 MB is refused here, before uploading: past the server's own limit the request can't even be answered
  const pick = (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setTooLarge(file.size > MAX_UPLOAD_BYTES)
    if (file.size > MAX_UPLOAD_BYTES) { upload.reset(); return }
    upload.mutate(file)
  }
  return (
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Import from Excel or CSV</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files) }}
          className={cn('grid place-items-center gap-2 rounded-lg border-2 border-dashed p-10 text-center', over && 'border-ring bg-accent')}
        >
          <Upload className="size-6 text-muted-foreground" aria-hidden />
          <p className="text-sm">Drop an .xlsx, .xls or .csv file here, or</p>
          <Button onClick={() => input.current?.click()} disabled={upload.isPending}>{upload.isPending ? 'Uploading…' : 'Choose a file'}</Button>
          <input ref={input} type="file" aria-label="File to import" className="sr-only" accept=".xlsx,.xls,.csv" onChange={(e) => pick(e.target.files)} />
        </div>
        {(tooLarge || upload.error) && <p role="alert" className="text-sm text-bad">{tooLarge ? TOO_LARGE : upload.error!.message}</p>}
      </CardContent>
    </Card>
  )
}
