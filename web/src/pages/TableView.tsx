import { useState } from "react";
import { $api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { tableRoute } from "@/router";

const PAGE = 100;

/** The read-only table view: its records, as each column shows them. */
export function TableView() {
  const { tableId } = tableRoute.useParams();
  const [pageNo, setPageNo] = useState(1);
  const page = $api.useQuery("get", "/api/tables/{table_id}/rows", {
    params: { path: { table_id: Number(tableId) }, query: { page: pageNo, page_size: PAGE } },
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
      {p.total > PAGE && (
        <nav className="flex items-center gap-3" aria-label="Pages">
          <Button variant="outline" size="sm" disabled={pageNo === 1} onClick={() => setPageNo(pageNo - 1)}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Rows {((pageNo - 1) * PAGE + 1).toLocaleString("en-IN")}–{Math.min(pageNo * PAGE, p.total).toLocaleString("en-IN")} of{" "}
            {p.total.toLocaleString("en-IN")}
          </span>
          <Button variant="outline" size="sm" disabled={pageNo * PAGE >= p.total} onClick={() => setPageNo(pageNo + 1)}>
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
