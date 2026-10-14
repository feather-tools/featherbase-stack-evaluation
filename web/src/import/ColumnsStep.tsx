import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Choices, Review } from "./types";

type Column = Review["columns"][number];
type ColumnChoice = NonNullable<Choices["columns"]>[number];

const CURRENCIES = ["₹", "$", "€", "£", "¥"];

/** Notes whose action switches a reading choice on or off; the action's
 * wording says which way. */
const TOGGLES: Record<string, (action: string) => Partial<ColumnChoice>> = {
  spaces: (a) => ({ keep_spaces: a === "Keep them" }),
  percent_reading: (a) => ({ percent_reading: a === "Read as fractions" ? "fractions" : "percentages" }),
  spellings: (a) => ({ keep_spellings_apart: a === "Keep them apart" }),
  links: (a) => ({ keep_links: a === "Keep as written" }),
  phones: (a) => ({ keep_phones: a === "Keep as written" }),
};
const PRECISIONS = ["minute", "second", "millisecond"];

function zones(): string[] {
  try {
    return ["UTC", ...Intl.supportedValuesOf("timeZone")];
  } catch {
    return ["UTC", "Asia/Kolkata"];
  }
}

export function ColumnsStep({
  review,
  choices,
  onChange,
  onNext,
  onBack,
}: {
  review: Review;
  choices: Choices;
  onChange: (c: Choices) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  function setColumn(position: number, patch: Partial<ColumnChoice>) {
    const others = (choices.columns ?? []).filter((c) => c.position !== position);
    const current = (choices.columns ?? []).find((c) => c.position === position) ?? { position };
    onChange({ ...choices, columns: [...others, { ...current, ...patch }] });
  }
  const existing = review.destination.kind === "existing";
  const updates = review.mode === "update" || review.mode === "update_and_add";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{existing ? `Map the columns to “${review.destination.name}”` : `Columns of the new table “${review.destination.name}”`}</h2>
        </CardTitle>
        <CardDescription>
          {existing ? "Each file column goes into the table column with its name. Change any of them." : "Each type is chosen for you, with the reason. Change any of them."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {existing && (
          <div className="grid gap-2">
            <RadioGroup value={review.mode ?? undefined} onValueChange={(v) => onChange({ ...choices, mode: v as Choices["mode"] })} aria-label="Mode">
              {review.modes.map((m) => (
                <label key={m.value} className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value={m.value} aria-label={m.label} />
                  {m.label}
                </label>
              ))}
            </RadioGroup>
            {updates && (
              <div className="flex items-center gap-2 text-sm">
                <span>Match rows on</span>
                <Select value={review.match_column ? String(review.match_column) : undefined} onValueChange={(v) => onChange({ ...choices, match_column: Number(v) })}>
                  <SelectTrigger className="w-48" aria-label="Match rows on">
                    <SelectValue placeholder="Choose a column" />
                  </SelectTrigger>
                  <SelectContent>
                    {review.match_options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}
        <div className={existing ? "hidden" : "flex flex-wrap items-center gap-2 text-sm"}>
          <span>Records show as</span>
          <Select
            value={review.display_column ? String(review.display_column) : undefined}
            onValueChange={(v) => onChange({ ...choices, display_column: Number(v) })}
          >
            <SelectTrigger className="w-56" aria-label="Display column">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {review.columns
                .filter((c) => !c.skip)
                .map((c) => (
                  <SelectItem key={c.position} value={String(c.position)}>
                    {c.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {review.columns.map((col) => (
            <ColumnCard
              key={col.position}
              col={col}
              review={review}
              existing={existing}
              isKey={review.key_column === col.position}
              onKey={(on) => onChange({ ...choices, key_column: on ? col.position : null })}
              onChange={(p) => setColumn(col.position, p)}
            />
          ))}
        </div>
        <div className="flex justify-between">
          <Button variant="outline" onClick={onBack}>
            Back
          </Button>
          <Button onClick={onNext}>Preview import</Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ColumnCard({
  col,
  review,
  existing,
  isKey,
  onKey,
  onChange,
}: {
  col: Column;
  review: Review;
  existing: boolean;
  isKey: boolean;
  onKey: (on: boolean) => void;
  onChange: (p: Partial<ColumnChoice>) => void;
}) {
  const [name, setName] = useState(col.name);
  const [open, setOpen] = useState<string | null>(null);
  const [showBad, setShowBad] = useState(false);
  useEffect(() => setName(col.name), [col.name]);
  return (
    <fieldset role="group" aria-label={col.header} className="grid gap-2 rounded-lg border p-3">
      {existing && (
        <Select
          value={col.skip ? "skip" : col.adds ? "add" : String(col.maps_to)}
          onValueChange={(v) =>
            onChange(v === "skip" ? { skip: true, add: null, maps_to: null } : v === "add" ? { add: true, skip: null, maps_to: null } : { maps_to: Number(v), skip: null, add: null })
          }
        >
          <SelectTrigger className="w-full" aria-label={`${col.header} goes into`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {review.table_columns.map((t) => (
              <SelectItem key={t.id} value={String(t.id)}>
                {t.name}
              </SelectItem>
            ))}
            <SelectItem value="skip">Skip</SelectItem>
            {review.can_add_columns && <SelectItem value="add">Add as a new column</SelectItem>}
          </SelectContent>
        </Select>
      )}
      {existing && !col.adds ? (
        <p className="text-sm font-medium">{col.header}</p>
      ) : (
      <Input
        aria-label={`Name of ${col.header}`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name !== col.name && onChange({ name })}
      />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(!existing || col.adds) && <Select value={col.type} onValueChange={(v) => onChange({ type: v as ColumnChoice["type"] })}>
          <SelectTrigger className="w-44" aria-label={`Type of ${col.header}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {review.type_options.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>}
        {col.bad_count ? (
          <Button variant="link" size="sm" className="h-auto p-0 text-destructive" aria-expanded={showBad} onClick={() => setShowBad(!showBad)}>
            {col.fit}
          </Button>
        ) : (
          <Badge variant="secondary">{col.fit}</Badge>
        )}
      </div>
      {showBad && (
        <ul className="grid gap-0.5 text-sm" aria-label={`Values of ${col.header} that don't fit`}>
          {col.bad_values.map((b) => (
            <li key={b.row}>
              Row {b.row}: {b.value} <span className="text-muted-foreground">({b.reason})</span>
            </li>
          ))}
        </ul>
      )}
      <div className={existing && !col.adds ? "hidden" : "flex flex-wrap gap-4 text-sm"}>
        {(
          [
            ["Skip", col.skip, (on: boolean) => onChange({ skip: on })],
            ["Required", col.required, (on: boolean) => onChange({ required: on })],
            ["Unique", col.unique, (on: boolean) => onChange({ unique: on })],
            ["Key column", isKey, onKey],
          ] as const
        ).map(([label, checked, set]) => (
          <label key={label} className="flex items-center gap-1.5">
            <Checkbox
              aria-label={`${label}: ${col.header}`}
              checked={checked}
              disabled={label !== "Skip" && col.skip}
              onCheckedChange={(v) => set(v === true)}
            />
            {label}
          </label>
        ))}
      </div>
      {col.type === "link" && (
        <Select value={col.link_to ? String(col.link_to) : undefined} onValueChange={(v) => onChange({ type: "link", link_to: Number(v) })}>
          <SelectTrigger className="w-56" aria-label={`Link ${col.header} to`}>
            <SelectValue placeholder="Link to…" />
          </SelectTrigger>
          <SelectContent>
            {review.link_options.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                Link to {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <p className="text-sm text-muted-foreground">{col.type_reason}</p>
      <p className="truncate text-sm" title={col.samples.join(" · ")}>
        {col.samples.join(" · ")}
      </p>
      {col.options.length > 0 && (
        <p className="truncate text-sm text-muted-foreground" title={col.options.join(", ")}>
          Options: {col.options.join(", ")}
        </p>
      )}
      {col.notes.map((n) => (
        <div key={n.key} className="grid gap-1 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span>{n.text}</span>
            {n.action && (
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={() => {
                  const toggle = TOGGLES[n.key];
                  if (toggle) onChange(toggle(n.action ?? ""));
                  else setOpen(open === n.key ? null : n.key);
                }}
              >
                {n.action}
              </Button>
            )}
          </div>
          {open === n.key && n.key === "decimals" && (
            <Select
              value={col.decimal_places === null || col.decimal_places === undefined ? "general" : String(col.decimal_places)}
              onValueChange={(v) => onChange({ decimal_places: v === "general" ? "general" : Number(v) })}
            >
              <SelectTrigger className="w-44" aria-label={`Decimal places of ${col.header}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="general">General</SelectItem>
                {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {open === n.key && n.key === "currency" && (
            <Select value={col.currency} onValueChange={(v) => onChange({ currency: v as ColumnChoice["currency"] })}>
              <SelectTrigger className="w-28" aria-label={`Currency of ${col.header}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {open === n.key && n.key === "time_shown_to" && (
            <Select value={col.time_shown_to} onValueChange={(v) => onChange({ time_shown_to: v as ColumnChoice["time_shown_to"] })}>
              <SelectTrigger className="w-40" aria-label={`Times of ${col.header} shown to the`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRECISIONS.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {open === n.key && n.key === "date_order" && (
            <Select value={col.date_order} onValueChange={(v) => onChange({ date_order: v as ColumnChoice["date_order"] })}>
              <SelectTrigger className="w-40" aria-label={`Date order of ${col.header}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="day/month">day/month</SelectItem>
                <SelectItem value="month/day">month/day</SelectItem>
              </SelectContent>
            </Select>
          )}
          {open === n.key && n.key === "phone_country" && (
            <Select value={col.phone_country || "none"} onValueChange={(v) => onChange({ phone_country: v === "none" ? "" : v })}>
              <SelectTrigger className="w-64" aria-label={`Phone country of ${col.header}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No country: keep as written</SelectItem>
                {review.country_options.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {open === n.key && n.key === "time_zone" && (
            <>
              <Input
                list="time-zones"
                aria-label={`Time zone of ${col.header}`}
                defaultValue={col.time_zone}
                onKeyDown={(e) => e.key === "Enter" && onChange({ time_zone: (e.target as HTMLInputElement).value })}
                onBlur={(e) => e.target.value !== col.time_zone && onChange({ time_zone: e.target.value })}
              />
              <datalist id="time-zones">
                {zones().map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </>
          )}
        </div>
      ))}
    </fieldset>
  );
}
