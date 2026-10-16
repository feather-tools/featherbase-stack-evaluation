import { createBrowserRouter } from "react-router";
import { App } from "./App";
import { Login } from "./auth/Login";
import { RequireAuth } from "./auth/RequireAuth";
import { Home } from "./pages/Home";
import { useLocation } from "react-router";
import { ImportWizard } from "./pages/import/ImportWizard";

/** Each visit to "Import a file…" starts a fresh import, even from a finished one. */
function FreshImport() {
  const location = useLocation();
  return <ImportWizard key={location.key} />;
}
import { Profile } from "./pages/Profile";
import { ImportsPage } from "./pages/ImportsPage";
import { TrashPage } from "./pages/TrashPage";
import { TablePage } from "./pages/TablePage";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <App />,
    children: [
      { path: "login", element: <Login /> },
      {
        element: <RequireAuth />,
        children: [
          { index: true, element: <Home /> },
          { path: "import", element: <FreshImport /> },
          { path: "tables/:id", element: <TablePage /> },
          { path: "profile", element: <Profile /> },
          { path: "imports", element: <ImportsPage /> },
          { path: "trash", element: <TrashPage /> },
        ],
      },
    ],
  },
]);
