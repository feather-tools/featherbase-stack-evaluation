import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post } from "@/api/client";
import type { TableRefView } from "@/bindings/TableRefView";
import { Button } from "@/components/ui/button";

/** Tables in the trash I may restore. */
export function TrashPage() {
  const qc = useQueryClient();
  const tables = useQuery({ queryKey: ["trash"], queryFn: () => get<TableRefView[]>("/api/tables/trash") });
  const restore = useMutation({ mutationFn: (id: number) => post(`/api/tables/${id}/restore`, {}), onSuccess: () => void qc.invalidateQueries() });
  if (!tables.data) return <p className="text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Trash</h1>
      {tables.data.length === 0 && <p className="text-sm text-muted-foreground">The trash is empty.</p>}
      <ul className="space-y-2">
        {tables.data.map((t) => (
          <li key={t.id} className="flex items-center gap-3">
            <span className="font-medium">{t.name}</span>
            <span className="text-sm text-muted-foreground">{t.module}</span>
            <Button size="sm" variant="outline" onClick={() => restore.mutate(t.id)}>
              Restore
            </Button>
          </li>
        ))}
      </ul>
      {restore.isError && <p className="text-sm text-destructive">{(restore.error as Error).message}</p>}
    </div>
  );
}
