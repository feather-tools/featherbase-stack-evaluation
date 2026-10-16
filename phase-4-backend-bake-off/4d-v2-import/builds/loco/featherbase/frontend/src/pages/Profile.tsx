import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, put } from "@/api/client";
import type { MeView } from "@/bindings/MeView";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { browserSettings } from "@/lib/browser";

export function Profile() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: () => get<MeView>("/api/me") });
  const [tz, setTz] = useState("");
  const [order, setOrder] = useState("");
  const [country, setCountry] = useState("");
  useEffect(() => {
    if (me.data) {
      setTz(me.data.time_zone ?? "");
      setOrder(me.data.date_order ?? "");
      setCountry(me.data.country ?? "");
    }
  }, [me.data]);
  const save = useMutation({
    mutationFn: () => put<MeView>("/api/me", { time_zone: tz, date_order: order, country }),
    onSuccess: (data) => qc.setQueryData(["me"], data),
  });
  const browser = browserSettings();
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Profile</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">Leave a field blank to use your browser's ({browser.time_zone}, {browser.date_order}, {browser.country ?? "no country"}).</p>
        <div className="space-y-1">
          <Label htmlFor="tz">Time zone</Label>
          <Input id="tz" placeholder="Asia/Kolkata" value={tz} onChange={(e) => setTz(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="order">Date order</Label>
          <select id="order" className="h-9 w-full rounded-md border bg-transparent px-2 text-sm" value={order} onChange={(e) => setOrder(e.target.value)}>
            <option value="">Browser's</option>
            <option value="day/month">day/month</option>
            <option value="month/day">month/day</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="country">Country (two letters)</Label>
          <Input id="country" placeholder="IN" value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
        </div>
        {save.isError && <p className="text-sm text-destructive">{(save.error as Error).message}</p>}
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isSuccess ? "Saved" : "Save"}
        </Button>
      </CardContent>
    </Card>
  );
}
