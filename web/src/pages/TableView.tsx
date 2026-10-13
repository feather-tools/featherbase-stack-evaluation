import { $api } from "@/api/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { tableRoute } from "@/router";

/** The read-only table view: its records, as each column shows them. */
export function TableView() {
  const { tableId } = tableRoute.useParams();
  const page = $api.useQuery("get", "/api/tables/{table_id}/rows", {
    params: { path: { table_id: Number(tableId) }, query: { page: 1, page_size: 100 } },
  });
  if (page.isPending) return <p className="text-muted-foreground">Loading…</p>;
  if (page.error) return <p role="alert">{"message" in page.error ? String(page.error.message) : "Couldn't load the table."}</p>;
  const p = page.data;
  return (
    <div className="grid gap-4">
      <div className="flex items-baseline gap-3">
        <h1 className="text-2xl font-semibold">{p.table.name}</h1>
        <span className="text-muted-foreground">
          {p.total.toLocaleString("en-IN")} {p.total === 1 ? "record" : "records"}
        </span>
      </div>
      <div className="rounded-md border bg-background">
        <Table aria-label="Records">
          <TableHeader>
            <TableRow>
              {p.columns.map((c) => (
                <TableHead key={c.id}>{c.name}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {p.rows.map((r) => (
              <TableRow key={r.id}>
                {r.cells.map((cell, i) => (
                  <TableCell key={i} className={p.columns[i].type.match(/number|currency|percent/) ? "text-right tabular-nums" : ""}>
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
