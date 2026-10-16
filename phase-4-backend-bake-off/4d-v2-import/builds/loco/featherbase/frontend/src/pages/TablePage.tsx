import { useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { del } from "@/api/client";
import type { ImportLineView } from "@/bindings/ImportLineView";
import { ImportLines } from "@/components/imports/ImportLines";
import { RowsToFixTab } from "./table/RowsToFixTab";
import { useQuery } from "@tanstack/react-query";
import { get } from "@/api/client";
import type { TableView } from "@/bindings/TableView";
import { browserTimeZone } from "@/lib/browser";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const PAGE = 50;

export function TablePage() {
  const { id } = useParams();
  const [search, setSearch] = useSearchParams();
  const [page, setPage] = useState(1);
  const tab = search.get("tab") ?? "rows";
  const fromImport = search.get("import") ? Number(search.get("import")) : undefined;
  const table = useQuery({
    queryKey: ["table", id, page],
    queryFn: () =>
      get<TableView>(`/api/tables/${id}?page=${page}&page_size=${PAGE}&tz=${encodeURIComponent(browserTimeZone())}`),
  });
  const imports = useQuery({
    queryKey: ["table-imports", id],
    queryFn: () => get<ImportLineView[]>(`/api/tables/${id}/imports?tz=${encodeURIComponent(browserTimeZone())}`),
    enabled: tab === "imports",
    refetchInterval: (q) => (q.state.data?.some((l) => !l.finished) ? 1000 : false),
  });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => del(`/api/tables/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries();
      navigate("/trash");
    },
  });
  if (table.isError) return <p className="text-destructive">{(table.error as Error).message}</p>;
  if (!table.data) return <p className="text-muted-foreground">Loading…</p>;
  const t = table.data;
  const pages = Math.max(1, Math.ceil(t.total / PAGE));
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-4">
        <div className="flex-1">
          <div className="text-sm text-muted-foreground">{t.module}</div>
          <h1 className="text-2xl font-semibold">{t.name}</h1>
        </div>
        {t.can_remove && (
          <Button variant="outline" size="sm" onClick={() => window.confirm(`Remove ${t.name}? It goes to the trash.`) && remove.mutate()}>
            Remove table
          </Button>
        )}
      </div>
      {remove.isError && <p className="text-sm text-destructive">{(remove.error as Error).message}</p>}
      <Tabs value={tab} onValueChange={(v) => setSearch({ tab: v })}>
        <TabsList>
          <TabsTrigger value="rows">Rows ({t.total.toLocaleString("en")})</TabsTrigger>
          <TabsTrigger value="fix">Rows to fix ({t.rows_to_fix_open.toLocaleString("en")})</TabsTrigger>
          <TabsTrigger value="imports">Imports</TabsTrigger>
        </TabsList>
        <TabsContent value="imports">{imports.data ? <ImportLines lines={imports.data} /> : <p className="text-muted-foreground">Loading…</p>}</TabsContent>
        <TabsContent value="fix">
          <RowsToFixTab table={t.id} initialImport={fromImport} />
        </TabsContent>
        <TabsContent value="rows">
          <div className="rounded border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">#</TableHead>
                  {t.columns.map((c) => (
                    <TableHead key={c.id}>
                      {c.name}
                      {c.key && <Badge variant="secondary" className="ml-2">key</Badge>}
                      <div className="text-xs font-normal text-muted-foreground">{c.col_type}</div>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {t.records.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-muted-foreground">{r.id}</TableCell>
                    {r.cells.map((cell, i) => (
                      <TableCell key={i} className="whitespace-pre-wrap">
                        {cell}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {pages > 1 && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span>
                Page {page} of {pages}
              </span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
