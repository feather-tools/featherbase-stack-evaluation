import { Form } from '@adonisjs/inertia/react'
import AppLayout from '~/layouts/app'
import { Button } from '~/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card'
import { Label } from '~/components/ui/label'
import { NativeSelect } from '~/components/ui/native_select'
import { COUNTRIES, TIME_ZONES } from '~/lib/regions'

type Props = {
  settings: { timeZone: string | null; dateOrder: string | null; country: string | null }
}

/** Profile settings: how I read and see dates, times and phone numbers. */
export default function ProfileSettings({ settings }: Props) {
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl">Profile settings</h1>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Leave a setting on “Use my browser’s” to follow this browser.
        </p>
      </CardHeader>
      <CardContent>
        <Form route="settings.profile.update" className="grid gap-4">
          {({ errors, processing }) => (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="timeZone">Time zone</Label>
                <NativeSelect id="timeZone" name="timeZone" defaultValue={settings.timeZone ?? ''}>
                  <option value="">Use my browser’s ({browserZone})</option>
                  {TIME_ZONES.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </NativeSelect>
                {errors.timeZone && <p className="text-sm text-destructive">{errors.timeZone}</p>}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="dateOrder">Date order</Label>
                <NativeSelect
                  id="dateOrder"
                  name="dateOrder"
                  defaultValue={settings.dateOrder ?? ''}
                >
                  <option value="">Use my browser’s</option>
                  <option value="dmy">day/month/year</option>
                  <option value="mdy">month/day/year</option>
                  <option value="ymd">year/month/day</option>
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="country">Country</Label>
                <NativeSelect id="country" name="country" defaultValue={settings.country ?? ''}>
                  <option value="">Use my browser’s</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <Button type="submit" disabled={processing}>
                  Save settings
                </Button>
              </div>
            </>
          )}
        </Form>
      </CardContent>
    </Card>
  )
}

ProfileSettings.layout = [AppLayout]
