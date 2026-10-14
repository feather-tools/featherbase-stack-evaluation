import { useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, Outlet, useNavigate } from "@tanstack/react-router";
import { $api } from "@/api/client";
import { Button } from "@/components/ui/button";

export function Layout() {
  const me = $api.useQuery("get", "/api/auth/me");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const signOut = $api.useMutation("post", "/api/auth/sign-out", {
    onSuccess: async () => {
      queryClient.clear();
      await navigate({ to: "/sign-in" });
    },
  });
  if (me.isPending) return <p className="p-6 text-muted-foreground">Loading…</p>;
  if (me.error) return <Navigate to="/sign-in" />;
  return (
    <div className="min-h-screen bg-muted/30">
      <header className="flex items-center gap-6 border-b bg-background px-6 py-3">
        <Link to="/" className="font-semibold">
          Featherbase
        </Link>
        <nav className="flex gap-4 text-sm">
          <Link to="/" className="[&.active]:font-medium">
            Tables
          </Link>
          {me.data.is_admin && (
            <Link to="/imports" className="[&.active]:font-medium">
              Imports
            </Link>
          )}
          <Link to="/trash" className="[&.active]:font-medium">
            Trash
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span>{me.data.name}</span>
          <Button variant="outline" size="sm" onClick={() => signOut.mutate({})}>
            Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-6">
        <Outlet />
      </main>
    </div>
  );
}
