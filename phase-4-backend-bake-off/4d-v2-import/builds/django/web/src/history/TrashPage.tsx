import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { $api, fetchClient, messageOf } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** Tables in the trash I can restore. */
export function TrashPage() {
  const queryClient = useQueryClient();
  const trash = $api.useQuery("get", "/api/trash");
  const [said, setSaid] = useState<{ text: string; tableId?: number } | null>(null);
  const restore = async (id: number) => {
    const { data, error } = await fetchClient.POST("/api/tables/{table_id}/restore", {
      params: { path: { table_id: id } },
    });
    if (error) {
      setSaid({ text: messageOf(error) });
      return;
    }
    setSaid({ text: data.note ?? `${data.name} is back.`, tableId: data.id });
    await queryClient.invalidateQueries();
  };
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">Trash</h1>
      {said && (
        <p role="status">
          {said.text}{" "}
          {said.tableId && (
            <Link to="/tables/$tableId" params={{ tableId: String(said.tableId) }} search={{}} className="underline">
              Open it
            </Link>
          )}
        </p>
      )}
      {trash.isPending ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : trash.error ? (
        <p role="alert">{messageOf(trash.error)}</p>
      ) : trash.data.length === 0 ? (
        <p className="text-muted-foreground">The trash is empty.</p>
      ) : (
        <div className="rounded-md border bg-background">
          <Table aria-label="Tables in the trash">
            <TableHeader>
              <TableRow>
                <TableHead>Table</TableHead>
                <TableHead>Module</TableHead>
                <TableHead>Removed</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {trash.data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>{t.name}</TableCell>
                  <TableCell>{t.module}</TableCell>
                  <TableCell>
                    {t.removed} by {t.removed_by}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => restore(t.id)}>
                      Restore {t.name}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
