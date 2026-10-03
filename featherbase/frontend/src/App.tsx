import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { get } from "@/api/client";
import type { MeView } from "@/bindings/MeView";
import type { ModuleView } from "@/bindings/ModuleView";
import { clearToken, getToken } from "./auth/token";

function Sidebar() {
  const modules = useQuery({ queryKey: ["modules"], queryFn: () => get<ModuleView[]>("/api/modules") });
  return (
    <aside className="w-60 shrink-0 border-r bg-muted/30 p-4 text-sm">
      {modules.data?.map((m) => (
        <div key={m.id} className="mb-5">
          <div className="mb-1 font-semibold text-muted-foreground uppercase tracking-wide text-xs">{m.name}</div>
          <ul className="space-y-0.5">
            {m.tables.map((t) => (
              <li key={t.id}>
                <NavLink
                  to={`/tables/${t.id}`}
                  className={({ isActive }) =>
                    `block rounded px-2 py-1 hover:bg-muted ${isActive ? "bg-muted font-medium" : ""}`
                  }
                >
                  {t.name}
                </NavLink>
              </li>
            ))}
          </ul>
          {m.can_create_tables && (
            <Link to={`/import?module=${m.id}`} className="mt-1 block px-2 py-1 text-primary hover:underline">
              Import a file…
            </Link>
          )}
        </div>
      ))}
    </aside>
  );
}

export function App() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Re-read the token on every navigation (signing in or out changes it).
  useLocation();
  const signedIn = getToken() !== null;
  const me = useQuery({ queryKey: ["me"], queryFn: () => get<MeView>("/api/me"), enabled: signedIn });

  return (
    <TooltipProvider>
      <div className="flex min-h-screen flex-col bg-background text-foreground">
        <header className="flex items-center gap-4 border-b px-6 py-3">
          <Link to="/" className="text-lg font-semibold">
            Featherbase
          </Link>
          <div className="flex-1" />
          {signedIn && me.data && (
            <>
              {me.data.is_admin && (
                <Link to="/imports" className="text-sm text-muted-foreground hover:underline">
                  Imports
                </Link>
              )}
              <Link to="/trash" className="text-sm text-muted-foreground hover:underline">
                Trash
              </Link>
              <Link to="/profile" className="text-sm text-muted-foreground hover:underline">
                {me.data.name}
              </Link>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  clearToken();
                  queryClient.clear();
                  navigate("/login");
                }}
              >
                Sign out
              </Button>
            </>
          )}
        </header>
        <div className="flex flex-1">
          {signedIn && <Sidebar />}
          <main className="flex-1 p-6">
            <Outlet />
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
