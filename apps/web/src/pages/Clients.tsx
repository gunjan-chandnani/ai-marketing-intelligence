import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { formatDate, formatInr, formatMetric, METRICS, type ClientInput, type ClientSummary } from "@ami/shared";
import { useMe } from "../app/context";
import { ClientForm } from "../components/ClientForm";
import { Badge, Button, Empty, ErrorNote, Modal, PageHeader, Skeleton } from "../components/ui";
import { api } from "../lib/api";

function Change({ client }: { client: ClientSummary }) {
  const change = client.snapshot?.primaryChangePct;
  if (change === null || change === undefined || change === 0) return null;
  const good = change > 0 === (METRICS[client.profile.primaryMetric].better === "up");
  const Arrow = change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${good ? "text-good" : "text-bad"}`}>
      <Arrow className="size-3.5" aria-hidden />
      {Math.abs(change).toFixed(1)}%<span className="sr-only">{change > 0 ? " higher" : " lower"} than the previous period</span>
    </span>
  );
}

export function Clients() {
  const { readOnly } = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const clients = useQuery({ queryKey: ["clients"], queryFn: () => api.get<ClientSummary[]>("/clients") });

  const open = async ({ id }: { id: string }, page = "") => {
    await queryClient.invalidateQueries({ queryKey: ["clients"] });
    navigate(`/clients/${id}${page}`);
  };
  const create = useMutation({
    mutationFn: (input: ClientInput) => api.post<{ id: string }>("/clients", input),
    onSuccess: (result) => open(result, "/data"),
  });
  const sample = useMutation({
    mutationFn: () => api.post<{ id: string }>("/clients/sample"),
    onSuccess: (result) => open(result),
  });

  const actions = !readOnly && (
    <>
      <Button variant="secondary" busy={sample.isPending} onClick={() => sample.mutate()}>
        Load sample client
      </Button>
      <Button onClick={() => setAdding(true)}>
        <Plus className="size-4" aria-hidden />
        Add client
      </Button>
    </>
  );

  const list = clients.data ?? [];
  const totals = [
    { label: "Clients", value: list.length },
    { label: "Ad spend, latest 30 days of each", value: formatInr(list.reduce((sum, c) => sum + (c.snapshot?.spend ?? 0), 0)) },
    { label: "Recommendations to review", value: list.reduce((sum, c) => sum + c.openRecommendations, 0) },
    { label: "Outcomes due", value: list.reduce((sum, c) => sum + c.reviewsDue, 0) },
  ];

  return (
    <>
      <PageHeader title="Agency portfolio" description="Every client at a glance. Open one for its performance, advice, personas and reports." actions={actions} />
      <ErrorNote error={clients.error ?? sample.error} />
      {clients.isPending && <Skeleton className="h-40" />}
      {clients.data?.length === 0 && (
        <Empty title="No clients yet" action={actions}>
          Add your first client, or load sample data to explore the whole workflow.
        </Empty>
      )}

      {list.length > 0 && (
        <dl className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {totals.map((t) => (
            <div key={t.label} className="rounded-xl border border-line bg-surface p-4 shadow-xs">
              <dt className="text-xs text-muted">{t.label}</dt>
              <dd className="mt-1 text-2xl font-semibold tracking-tight">{t.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((c) => (
          <li key={c.id}>
            <Link to={`/clients/${c.id}`} className="flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-xs transition hover:border-accent hover:shadow-md">
              <p className="font-semibold">{c.name}</p>
              <p className="mt-1 text-sm text-muted">{[c.profile.industry, c.profile.locations].filter(Boolean).join(" · ") || "Profile not filled in"}</p>
              {c.snapshot && (
                <dl className="mt-4 grid grid-cols-2 gap-3 border-y border-line py-3">
                  <div>
                    <dt className="text-xs text-muted">Spend</dt>
                    <dd className="font-semibold">{formatMetric("spend", c.snapshot.spend)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{METRICS[c.profile.primaryMetric].label}</dt>
                    <dd className="flex flex-wrap items-center gap-2 font-semibold">
                      {formatMetric(c.profile.primaryMetric, c.snapshot.primary)}
                      <Change client={c} />
                    </dd>
                  </div>
                </dl>
              )}
              <p className="mt-3 text-xs text-muted">{c.latestDataDate ? `Data up to ${formatDate(c.latestDataDate)}` : "No data imported"}</p>
              <p className="mt-auto flex flex-wrap gap-2 pt-3">
                {c.openRecommendations > 0 && <Badge tone="accent">{c.openRecommendations} to review</Badge>}
                {c.reviewsDue > 0 && <Badge tone="warn">{c.reviewsDue} outcome due</Badge>}
                {c.isDemo && <Badge>Sample data</Badge>}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      {adding && (
        <Modal title="Add client" onClose={() => setAdding(false)}>
          <ClientForm submitLabel="Create client" busy={create.isPending} error={create.error} onSubmit={create.mutate} />
        </Modal>
      )}
    </>
  );
}
