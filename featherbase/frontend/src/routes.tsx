import { createBrowserRouter } from "react-router";
import { App } from "./App";
import { Login } from "./auth/Login";
import { RequireAuth } from "./auth/RequireAuth";
import { Home } from "./pages/Home";
import { ImportWizard } from "./pages/import/ImportWizard";
import { Profile } from "./pages/Profile";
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
          { path: "import", element: <ImportWizard /> },
          { path: "tables/:id", element: <TablePage /> },
          { path: "profile", element: <Profile /> },
        ],
      },
    ],
  },
]);
