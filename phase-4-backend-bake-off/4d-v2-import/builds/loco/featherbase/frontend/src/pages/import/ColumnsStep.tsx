import { useState } from "react";
import type { ColumnChoice } from "@/bindings/ColumnChoice";
import type { ColumnView } from "@/bindings/ColumnView";
import type { ImportChoices } from "@/bindings/ImportChoices";
import type { Review } from "@/bindings/Review";
import type { TableRefView } from "@/bindings/TableRefView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { useReview } from "./useReview";
import { Blocking, Nav } from "./Nav";

const select = "h-8 rounded-md border bg-transparent px-2 text-sm";

function NoteControl({ column, action, changeColumn }: { column: ColumnView; action: string; changeColumn: (p: Partial<ColumnChoice>) => void }) {
  switch (action) {
    case "decimals":
      return (
        <select aria-label={`Decimal places of ${column.name}`} className={select} value={column.decimals.kind === "General" ? "General" : String(column.decimals.places)} onChange={(e) => changeColumn({ decimals: e.target.value === "General" ? { kind: "General" } : { kind: "Places", places: Number(e.target.value) } })}>
          <option value="General">As stored (General)</option>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n} decimal places
            </option>
          ))}
        </select>
      );
    case "currency":
      return (
        <select aria-label={`Currency of ${column.name}`} className={select} value={column.currency ?? "₹"} onChange={(e) => changeColumn({ currency: e.target.value })}>
          {["₹", "$", "€", "£", "¥"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      );
    case "time_shown_to":
      return (
        <select aria-label={`Times of ${column.name} shown to`} className={select} value={column.time_shown_to} onChange={(e) => changeColumn({ time_shown_to: e.target.value })}>
          <option value="minutes">the minute</option>
          <option value="seconds">the second</option>
          <option value="milliseconds">the millisecond</option>
        </select>
      );
    case "date_order":
      return (
        <select aria-label={`Date order of ${column.name}`} className={select} value={column.date_order ?? "day/month"} onChange={(e) => changeColumn({ date_order: e.target.value })}>
          <option value="day/month">day/month</option>
          <option value="month/day">month/day</option>
        </select>
      );
    case "phone_country":
      return <Input aria-label={`Phone country of ${column.name}`} className="h-8 w-20" defaultValue={column.phone_country} onBlur={(e) => changeColumn({ phone_country: e.target.value })} />;
    case "time_zone":
      return <Input aria-label={`Time zone of ${column.name}`} className="h-8 w-48" defaultValue={column.time_zone} onBlur={(e) => changeColumn({ time_zone: e.target.value })} />;
    default:
      return null;
  }
}

function ColumnNotes({ column, changeColumn, open, setOpen }: { column: ColumnView; changeColumn: (p: Partial<ColumnChoice>) => void; open: string | null; setOpen: (a: string | null) => void }) {
  return (
    <>
            {column.notes.map((n) => (
        <div key={n.text} className="flex flex-wrap items-center gap-2 rounded bg-muted/50 px-2 py-1 text-xs">
          <span>{n.text}</span>
          {n.action === "keep_spaces" || n.action === "keep_as_written" || n.action === "percent_fractions" ? (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs"
              onClick={() =>
                changeColumn(
                  n.action === "keep_spaces"
                    ? { keep_spaces: !column.keep_spaces }
                    : n.action === "keep_as_written"
                      ? { keep_as_written: !column.keep_as_written }
                      : { percent_fractions: !column.percent_fractions },
                )
              }
            >
              {n.action_label}
            </Button>
          ) : open === n.action ? (
            <NoteControl column={column} action={n.action!} changeColumn={changeColumn} />
          ) : (
            n.action && (
              <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setOpen(n.action!)}>
                {n.action_label}
              </Button>
            )
          )}
        </div>
      ))}
    </>
  );
}

/** A file column going into an existing table: which column it goes into. */
function ExistingColumnCard({ column, review, types, changeColumn }: { column: ColumnView; review: Review; types: string[]; changeColumn: (p: Partial<ColumnChoice>) => void }) {
  const [showBad, setShowBad] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const bad = column.fit < column.total;
  const value = column.skipped ? "skip" : column.added ? "add" : String(column.maps_to ?? "skip");
  const choose = (v: string) =>
    changeColumn(v === "skip" ? { skip: true, add_column: false, map_to: undefined } : v === "add" ? { skip: false, add_column: true, map_to: undefined } : { skip: false, add_column: false, map_to: Number(v) });
  return (
    <Card className={column.skipped ? "opacity-50" : ""}>
      <CardContent className="space-y-2 p-4 text-sm">
        <div className="font-medium">{column.header}</div>
        <select aria-label={`Where ${column.header} goes`} className={select} value={value} onChange={(e) => choose(e.target.value)}>
          {review.table_columns.map((t) => (
            <option key={t.id} value={t.id}>
              Into {t.name}
            </option>
          ))}
          <option value="skip">Skip</option>
          {review.can_add_columns && <option value="add">Add as a new column</option>}
        </select>
        {column.name_note && <p className="text-xs text-amber-700">{column.name_note}</p>}
        {!column.skipped && (
          <>
            <div className="flex items-center gap-2">
              {column.added ? (
                <select aria-label={`Type of ${column.name}`} className={select} value={column.col_type} onChange={(e) => changeColumn({ col_type: e.target.value })}>
                  {types.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              ) : (
                <Badge variant="outline">{column.col_type}</Badge>
              )}
              <button type="button" onClick={() => setShowBad(!showBad)} disabled={!bad}>
                <Badge variant={bad ? "destructive" : "secondary"}>{column.fit_text}</Badge>
              </button>
            </div>
            <div className="text-muted-foreground">{column.type_reason}</div>
            {showBad && (
              <ul className="rounded bg-muted p-2 text-xs">
                {column.dont_fit.map((d) => (
                  <li key={d.row}>
                    Row {d.row}: {d.value}
                  </li>
                ))}
              </ul>
            )}
            <div className="truncate">{column.samples.join(" · ")}</div>
            <ColumnNotes column={column} changeColumn={changeColumn} open={open} setOpen={setOpen} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ColumnCard({ column, types, targets, changeColumn, makeDisplay }: { column: ColumnView; types: string[]; targets: TableRefView[]; changeColumn: (p: Partial<ColumnChoice>) => void; makeDisplay: () => void }) {
  const [showBad, setShowBad] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const bad = column.fit < column.total;
  return (
    <Card className={column.skipped ? "opacity-50" : ""}>
      <CardContent className="space-y-2 p-4 text-sm">
        <div className="flex items-center gap-2">
          <Input aria-label={`Name of ${column.header}`} defaultValue={column.name} key={column.name} onBlur={(e) => e.target.value !== column.name && changeColumn({ name: e.target.value })} className="h-8 font-medium" />
          <Button variant="ghost" size="sm" onClick={() => changeColumn({ skip: !column.skipped })}>
            {column.skipped ? "Include" : "Skip"}
          </Button>
        </div>
        {column.name_note && <p className="text-xs text-amber-700">{column.name_note}</p>}
        {column.skipped ? (
          <Badge variant="secondary">skipped</Badge>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <select aria-label={`Type of ${column.name}`} className={select} value={column.col_type} onChange={(e) => changeColumn({ col_type: e.target.value })}>
                {types.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <button type="button" onClick={() => setShowBad(!showBad)} disabled={!bad}>
                <Badge variant={bad ? "destructive" : "secondary"}>{column.fit_text}</Badge>
              </button>
            </div>
            {column.col_type === "Link" && (
              <select aria-label={`Table ${column.name} links to`} className={select} value={column.link_to ?? ""} onChange={(e) => changeColumn({ link_to: Number(e.target.value) })}>
                <option value="" disabled>
                  Link to…
                </option>
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    Link to {t.name} ({t.module})
                  </option>
                ))}
              </select>
            )}
            <div className="text-muted-foreground">{column.type_reason}</div>
            {showBad && (
              <ul className="rounded bg-muted p-2 text-xs">
                {column.dont_fit.map((d) => (
                  <li key={d.row}>
                    Row {d.row}: {d.value}
                  </li>
                ))}
              </ul>
            )}
            <div className="truncate">{column.samples.join(" · ")}</div>
            {column.options.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {column.options.map((o) => (
                  <Badge key={o} variant="outline">
                    {o}
                  </Badge>
                ))}
              </div>
            )}
            <ColumnNotes column={column} changeColumn={changeColumn} open={open} setOpen={setOpen} />
            {column.blank_required && <Badge variant="outline">{column.blank_required}</Badge>}
            {column.repeated && <Badge variant="outline">{column.repeated}</Badge>}
            <div className="flex flex-wrap gap-3 pt-1 text-xs">
              {(["required", "unique", "key"] as const).map((flag) => (
                <label key={flag} className="flex items-center gap-1">
                  <Checkbox checked={column[flag]} onCheckedChange={(v) => changeColumn({ [flag]: !!v })} />
                  {flag === "key" ? "Key" : flag === "required" ? "Required" : "Unique"}
                </label>
              ))}
              <label className="flex items-center gap-1">
                <input type="radio" name="display" checked={column.display} onChange={makeDisplay} />
                Display column
              </label>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function ColumnsStep({ review, changeColumn, change, onBack, onNext }: { review: ReturnType<typeof useReview>; changeColumn: (position: number, p: Partial<ColumnChoice>) => void; change: (p: Partial<ImportChoices>) => void; onBack: () => void; onNext: () => void }) {
  const r = review.data;
  if (!r) return <p className="text-muted-foreground">Loading…</p>;
  const existing = r.destination.kind === "existing";
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          {existing ? (
            <>
              <CardTitle>Columns into "{r.destination.table?.name}"</CardTitle>
              <p className="text-sm text-muted-foreground">Each file column goes into the table column with the same name. Change any of them.</p>
            </>
          ) : (
            <>
              <CardTitle>Columns of the new table "{r.destination.table_name}"</CardTitle>
              <p className="text-sm text-muted-foreground">Each type is chosen for you, with the reason. Change any of them.</p>
            </>
          )}
        </CardHeader>
      </Card>
      {existing && r.mode && (
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <div className="font-medium">How rows go in</div>
            <div className="flex flex-wrap gap-4">
              {r.mode.offered.map((m) => (
                <label key={m.mode} className="flex items-center gap-1">
                  <input type="radio" name="mode" checked={r.mode?.mode === m.mode} onChange={() => change({ mode: m.mode })} />
                  {m.label}
                </label>
              ))}
            </div>
            {r.mode.mode !== "add" && r.mode.match_columns.length > 0 && (
              <label className="flex items-center gap-2">
                Match rows on
                <select aria-label="Match rows on" className={select} value={r.mode.match_column ?? ""} onChange={(e) => change({ match_column: Number(e.target.value) })}>
                  {r.mode.match_column === undefined && (
                    <option value="" disabled>
                      Choose a column…
                    </option>
                  )}
                  {r.mode.match_columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </CardContent>
        </Card>
      )}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {r.columns.map((c) =>
          existing ? (
            <ExistingColumnCard key={c.position} column={c} review={r} types={r.types} changeColumn={(p) => changeColumn(c.position, p)} />
          ) : (
            <ColumnCard key={c.position} column={c} types={r.types} targets={r.link_targets} changeColumn={(p) => changeColumn(c.position, p)} makeDisplay={() => change({ display_column: c.position })} />
          ),
        )}
      </div>
      <Blocking messages={r.blocking} />
      <Nav onBack={onBack} onNext={onNext} nextLabel="Preview import" nextDisabled={!review.settled} />
    </div>
  );
}
