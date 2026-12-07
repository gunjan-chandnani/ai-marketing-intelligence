import "@fontsource-variable/inter";
import { QueryCache, QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import type { Me } from "@ami/shared";
import { MeContext } from "./app/context";
import { ClientLayout, Layout } from "./app/Layout";
import { ErrorNote, Loading } from "./components/ui";
import { api, RequestError } from "./lib/api";
import { Advisor } from "./pages/Advisor";
import { Auth } from "./pages/Auth";
import { Clients } from "./pages/Clients";
import { DataImport } from "./pages/DataImport";
import { Decisions } from "./pages/Decisions";
import { Personas } from "./pages/Personas";
import { Settings } from "./pages/Settings";
import "./styles/index.css";

// Charts are large, so pages that draw them load on demand.
const Overview = lazy(() => import("./pages/Overview").then((m) => ({ default: m.Overview })));
const Analytics = lazy(() => import("./pages/Analytics").then((m) => ({ default: m.Analytics })));
const Reports = lazy(() => import("./pages/Reports").then((m) => ({ default: m.Reports })));
const ReportView = lazy(() => import("./pages/ReportView").then((m) => ({ default: m.ReportView })));

let saved: string | null = null;
try {
  saved = localStorage.getItem("theme");
} catch {
  // Storage may be blocked.
}
document.documentElement.dataset.theme =
  saved ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    // An expired session on any request sends the user back to sign-in.
    onError: (error, query) => {
      if (error instanceof RequestError && error.status === 401 && query.queryKey[0] !== "me") {
        void queryClient.resetQueries();
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, error) => count < 2 && !(error instanceof RequestError && error.status >= 400 && error.status < 500),
    },
  },
});

function App() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/auth/me") });

  if (me.isPending) return <Loading />;
  if (me.error && !(me.error instanceof RequestError && me.error.status === 401)) {
    return (
      <div className="mx-auto mt-20 max-w-md px-4">
        <ErrorNote error={me.error} />
      </div>
    );
  }
  if (!me.data || me.error) {
    return (
      <Routes>
        <Route path="/login" element={<Auth />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return (
    <MeContext.Provider value={me.data}>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Clients />} />
            <Route path="clients/:clientId" element={<ClientLayout />}>
              <Route index element={<Overview />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="advisor" element={<Advisor />} />
              <Route path="personas" element={<Personas />} />
              <Route path="reports" element={<Reports />} />
              <Route path="reports/:reportId" element={<ReportView />} />
              <Route path="decisions" element={<Decisions />} />
              <Route path="data" element={<DataImport />} />
              <Route path="settings" element={<Settings />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </MeContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
