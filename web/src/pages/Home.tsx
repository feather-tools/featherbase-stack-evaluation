import { Link } from "@tanstack/react-router";
import { $api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function HomePage() {
  const modules = $api.useQuery("get", "/api/modules");
  if (modules.isPending) return <p className="text-muted-foreground">Loading…</p>;
  if (modules.error) return <p role="alert">Couldn't load the modules.</p>;
  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Modules</h1>
      {modules.data.map((m) => (
        <Card key={m.id} role="region" aria-labelledby={`module-${m.id}`}>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>
              <h2 id={`module-${m.id}`}>{m.name}</h2>
            </CardTitle>
            {m.can_create_tables && (
              // Until imports into existing tables (slice 5), importing means creating a table.
              <Button asChild variant="outline" size="sm">
                <Link to="/import" search={{ module: m.id }}>
                  Import from Excel or CSV
                </Link>
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {m.tables.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tables yet.</p>
            ) : (
              <ul className="grid gap-1">
                {m.tables.map((t) => (
                  <li key={t.id}>
                    <Link className="underline-offset-4 hover:underline" to="/tables/$tableId" params={{ tableId: String(t.id) }}>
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
