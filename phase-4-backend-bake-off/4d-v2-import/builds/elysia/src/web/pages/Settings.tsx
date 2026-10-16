import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { api, unwrap } from '@/lib/api'
import { useMe } from '@/lib/queries'

const BROWSER = '' // blank: use my browser's
const ZONES = Intl.supportedValuesOf('timeZone')
const COUNTRIES = [['IN', 'India'], ['LK', 'Sri Lanka'], ['US', 'United States'], ['GB', 'United Kingdom'], ['AE', 'United Arab Emirates'], ['SG', 'Singapore']]

export function SettingsPage() {
  const me = useMe()
  const qc = useQueryClient()
  const [timeZone, setTimeZone] = useState(BROWSER)
  const [dateOrder, setDateOrder] = useState(BROWSER)
  const [country, setCountry] = useState(BROWSER)
  useEffect(() => {
    if (!me.data) return
    setTimeZone(me.data.timeZone ?? BROWSER)
    setDateOrder(me.data.dateOrder ?? BROWSER)
    setCountry(me.data.country ?? BROWSER)
  }, [me.data])
  const save = useMutation({
    mutationFn: () => unwrap(api.me.settings.patch({
      timeZone: timeZone || null, dateOrder: (dateOrder || null) as 'day/month' | 'month/day' | null, country: country || null,
    })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['me'] })
      toast.success('Settings saved.')
    },
    onError: (e) => toast.error(e.message),
  })
  if (!me.data) return null
  const select = 'h-9 rounded-md border bg-background px-3 text-sm'
  return (
    <Card className="max-w-lg">
      <CardHeader><CardTitle>Profile settings</CardTitle></CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">Used to read and show dates, times and phone numbers. Blank means your browser's.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="tz">Time zone</Label>
          <select id="tz" className={select} value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
            <option value={BROWSER}>My browser's ({Intl.DateTimeFormat().resolvedOptions().timeZone})</option>
            {ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="order">Date order</Label>
          <select id="order" className={select} value={dateOrder} onChange={(e) => setDateOrder(e.target.value)}>
            <option value={BROWSER}>My browser's ({me.data.reading.dateOrder})</option>
            <option value="day/month">day/month</option>
            <option value="month/day">month/day</option>
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="country">Country</Label>
          <select id="country" className={select} value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value={BROWSER}>My browser's ({me.data.reading.country ?? 'unknown'})</option>
            {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        </div>
        <Button className="justify-self-start" onClick={() => save.mutate()} disabled={save.isPending}>Save</Button>
      </CardContent>
    </Card>
  )
}
