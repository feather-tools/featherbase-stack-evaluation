import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { get } from "@/api/client";
import type { ModuleView } from "@/bindings/ModuleView";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function Home() {
  const modules = useQuery({ queryKey: ["modules"], queryFn: () => get<ModuleView[]>("/api/modules") });
  return (
    <div className="grid max-w-4xl gap-4 md:grid-cols-2">
      {modules.data?.map((m) => (
        <Card key={m.id}>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>{m.name}</CardTitle>
            {m.can_create_tables && (
              <Button asChild size="sm">
                <Link to={`/import?module=${m.id}`}>Import a file</Link>
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {m.tables.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tables yet.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {m.tables.map((t) => (
                  <li key={t.id}>
                    <Link className="hover:underline" to={`/tables/${t.id}`}>
                      {t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
