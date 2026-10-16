import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { $api, fetchClient, messageOf } from "@/api/client";
import { ImportsTab } from "@/history/ImportHistory";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RowsToFix } from "@/rows-to-fix/RowsToFix";
import { tableRoute } from "@/router";

const PAGE = 100;

/** The read-only table view: its records, as each column shows them. */
export function TableView() {
  const { tableId } = tableRoute.useParams();
  const { tab, source } = tableRoute.useSearch();
  const navigate = tableRoute.useNavigate();
  const counts = $api.useQuery("get", "/api/tables/{table_id}/rows", {
    params: { path: { table_id: Number(tableId) }, query: { page: 1, page_size: 1 } },
  });
  const name = counts.data?.table.name;
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        {name && <h1 className="text-2xl font-semibold">{name}</h1>}
        {counts.data?.can_remove && name && <RemoveTable tableId={Number(tableId)} name={name} />}
      </div>
      <Tabs
        value={tab ?? "rows"}
        onValueChange={(v) => navigate({ search: { tab: v === "fix" || v === "imports" ? v : undefined, source } })}
      >
        <TabsList>
          <TabsTrigger value="rows">Rows</TabsTrigger>
          <TabsTrigger value="fix">Rows to fix ({counts.data?.rows_to_fix ?? 0})</TabsTrigger>
          <TabsTrigger value="imports">Imports</TabsTrigger>
        </TabsList>
        <TabsContent value="imports">
          <ImportsTab tableId={Number(tableId)} />
        </TabsContent>
        <TabsContent value="rows">
          {counts.data?.can_change_columns && <AddColumn tableId={Number(tableId)} />}
          <Records tableId={Number(tableId)} />
        </TabsContent>
        <TabsContent value="fix">
          <RowsToFix tableId={Number(tableId)} source={source} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function AddColumn({ tableId }: { tableId: number }) {
  const [name, setName] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const add = async () => {
    const { data, error } = await fetchClient.POST("/api/tables/{table_id}/columns", {
      params: { path: { table_id: tableId } },
      body: { name, type: "text" },
    });
    if (error) {
      setSaid(messageOf(error));
      return;
    }
    setSaid(`${data.name} added.`);
    setName("");
    await queryClient.invalidateQueries();
  };
  return (
    <div className="mb-3 flex items-center gap-2">
      <Input aria-label="New column name" placeholder="New text column" className="h-8 w-56" value={name} onChange={(e) => setName(e.target.value)} />
      <Button size="sm" variant="outline" disabled={!name.trim()} onClick={add}>
        Add column
      </Button>
      {said && <span role="status">{said}</span>}
    </div>
  );
}

function RemoveTable({ tableId, name }: { tableId: number; name: string }) {
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const go = useNavigate();
  const remove = async () => {
    const { error } = await fetchClient.POST("/api/tables/{table_id}/trash", { params: { path: { table_id: tableId } } });
    if (error) {
      setRefused(messageOf(error));
      return;
    }
    await go({ to: "/trash" });
    await queryClient.invalidateQueries();
  };
  return (
    <div className="ml-auto flex items-center gap-2">
      {refused && <span role="alert">{refused}</span>}
      {asking ? (
        <>
          <span className="text-sm">Send {name} to the trash?</span>
          <Button size="sm" variant="destructive" onClick={remove}>
            Remove {name}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
            Keep it
          </Button>
        </>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
          Remove table
        </Button>
      )}
    </div>
  );
}

function Records({ tableId }: { tableId: number }) {
  const [pageNo, setPageNo] = useState(1);
  const page = $api.useQuery("get", "/api/tables/{table_id}/rows", {
    params: { path: { table_id: tableId }, query: { page: pageNo, page_size: PAGE } },
  });
  if (page.isPending) return <p className="text-muted-foreground">Loading…</p>;
  if (page.error) return <p role="alert">{"message" in page.error ? String(page.error.message) : "Couldn't load the table."}</p>;
  const p = page.data;
  return (
    <div className="grid gap-4">
      <div className="flex items-baseline gap-3">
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
