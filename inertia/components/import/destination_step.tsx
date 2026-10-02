import type { ImportDraft, Review } from '@shared/review'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { NativeSelect } from '~/components/ui/native_select'
import { RadioGroup, RadioGroupItem } from '~/components/ui/radio_group'

/** Choose where the rows go: a new table, named from the file, in the module I started from. */
export function DestinationStep({
  review,
  update,
}: {
  review: Review
  update: (change: (d: ImportDraft) => ImportDraft, options?: { debounce?: boolean }) => void
}) {
  const destination = review.destination!
  const creatable = review.modules.filter((m) => m.canCreateTables)
  return (
    <section className="grid gap-4">
      <h2 className="text-lg font-semibold">Where should the rows go?</h2>
      <RadioGroup value="new" aria-label="Destination">
        <div className="grid gap-3 rounded-md border p-4">
          <div className="flex items-center gap-2">
            <RadioGroupItem value="new" id="dest-new" />
            <Label htmlFor="dest-new">A new table</Label>
          </div>
          <div className="grid gap-3 pl-6 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="table-name">Table name</Label>
              <Input
                id="table-name"
                defaultValue={destination.name}
                maxLength={100}
                onChange={(e) => {
                  const name = e.target.value
                  update((d) => ({ ...d, destination: { kind: 'new', ...d.destination, name } }), {
                    debounce: true,
                  })
                }}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="table-module">Module</Label>
              <NativeSelect
                id="table-module"
                value={String(destination.moduleId)}
                onChange={(e) => {
                  const moduleId = Number(e.target.value)
                  update((d) => ({
                    ...d,
                    destination: { kind: 'new', ...d.destination, moduleId },
                  }))
                }}
              >
                {creatable.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <p className="pl-6 text-sm text-muted-foreground">
            Named from the file; in {destination.moduleName}, where you started.
          </p>
        </div>
      </RadioGroup>
    </section>
  )
}
