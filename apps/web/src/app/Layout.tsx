import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Building2,
  Database,
  FileText,
  LayoutDashboard,
  LineChart,
  LogOut,
  Menu,
  Moon,
  NotebookPen,
  Settings2,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet, useMatch, useNavigate } from "react-router-dom";
import type { ClientSummary } from "@ami/shared";
import { Badge, Button, ErrorNote, Loading } from "../components/ui";
import { api } from "../lib/api";
import { useMe } from "./context";

/** Grouped the way the work flows: see what happened, decide what to do, then follow through. */
const NAV = [
  {
    group: "Performance",
    items: [
      { to: "", label: "Overview", icon: LayoutDashboard },
      { to: "analytics", label: "Analytics", icon: BarChart3 },
      { to: "reports", label: "Reports", icon: FileText },
    ],
  },
  {
    group: "Intelligence",
    items: [
      { to: "advisor", label: "Growth advisor", icon: Sparkles },
      { to: "personas", label: "Customer personas", icon: Users },
    ],
  },
  { group: "Execution", items: [{ to: "decisions", label: "Decision journal", icon: NotebookPen }] },
  {
    group: "Setup",
    items: [
      { to: "data", label: "Data import", icon: Database },
      { to: "settings", label: "Profile & sources", icon: Settings2 },
    ],
  },
];

function ThemeToggle() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  const toggle = () => {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // Storage may be blocked; the choice then lasts for this visit only.
    }
    setDark(!dark);
  };
  return (
    <Button variant="ghost" onClick={toggle} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}

export function Layout() {
  const me = useMe();
  const clientId = useMatch("/clients/:clientId/*")?.params.clientId;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const clients = useQuery({ queryKey: ["clients"], queryFn: () => api.get<ClientSummary[]>("/clients") });

  const signOut = async () => {
    await api.post("/auth/logout");
    navigate("/login");
    await queryClient.resetQueries();
  };

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
      isActive ? "bg-accent-soft text-accent" : "text-muted hover:bg-subtle hover:text-ink"
    }`;

  return (
    <div className="min-h-dvh lg:pl-64">
      {open && <div className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r border-line bg-surface p-4 transition-transform lg:visible lg:translate-x-0 ${
          open ? "" : "invisible -translate-x-full"
        }`}
      >
        <Link to="/" className="mb-6 flex items-center gap-2 px-2" onClick={() => setOpen(false)}>
          <span className="grid size-8 place-items-center rounded-lg bg-accent text-accent-ink">
            <LineChart className="size-4" aria-hidden />
          </span>
          <span className="text-sm font-semibold leading-tight">
            Marketing
            <br />
            Intelligence
          </span>
        </Link>
        <nav className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1" onClick={() => setOpen(false)}>
          <NavLink to="/" end className={linkClass}>
            <Building2 className="size-4" aria-hidden />
            All clients
          </NavLink>
          {clientId && (
            <>
              {NAV.map(({ group, items }) => (
                <div key={group} role="group" aria-label={group} className="mt-3 flex flex-col gap-0.5">
                  <p aria-hidden className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
                    {group}
                  </p>
                  {items.map(({ to, label, icon: Icon }) => (
                    <NavLink key={label} to={`/clients/${clientId}${to ? `/${to}` : ""}`} end={!to} className={linkClass}>
                      <Icon className="size-4" aria-hidden />
                      {label}
                    </NavLink>
                  ))}
                </div>
              ))}
            </>
          )}
        </nav>
        <div className="mt-3 border-t border-line pt-3 text-sm">
          <p className="truncate px-2 font-medium">{me.organization.name}</p>
          <p className="truncate px-2 text-xs text-muted">{me.readOnly ? "Read-only demo" : me.user.email}</p>
          <Button variant="ghost" className="mt-2 w-full !justify-start" onClick={signOut}>
            <LogOut className="size-4" aria-hidden />
            {me.readOnly ? "Leave demo" : "Sign out"}
          </Button>
        </div>
      </aside>

      <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-6">
        <Button variant="ghost" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="size-5" />
        </Button>
        {clientId && (
          <select
            aria-label="Switch client"
            className="field max-w-64"
            value={clientId}
            onChange={(e) => navigate(`/clients/${e.target.value}`)}
          >
            {clients.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden sm:block" title={me.ai ? (me.ai.sampleOnly ? "Used for sample clients only" : "Used for all clients") : "Text comes from fixed rules"}>
            <Badge tone={me.ai ? "accent" : "neutral"}>
              {me.ai ? `${me.ai.name} ${me.ai.sampleOnly ? "· sample data only" : "connected"}` : "Rule-based mode"}
            </Badge>
          </span>
          <ThemeToggle />
        </div>
      </header>

      {me.readOnly && (
        <div className="bg-warn-soft px-4 py-2 text-center text-sm text-warn">
          You're viewing synthetic sample data in a read-only demo.{" "}
          <button type="button" className="cursor-pointer font-medium underline" onClick={signOut}>
            Create an account
          </button>{" "}
          to try the full workflow.
        </div>
      )}

      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  );
}

export function ClientLayout() {
  const clientId = useMatch("/clients/:clientId/*")?.params.clientId;
  const client = useQuery({
    queryKey: ["client", clientId],
    queryFn: () => api.get<ClientSummary>(`/clients/${clientId}`),
  });
  if (client.isPending) return <Loading />;
  if (client.error) return <ErrorNote error={client.error} />;
  // Keyed so that form state never carries over between clients.
  return <Outlet key={client.data.id} context={client.data} />;
}
