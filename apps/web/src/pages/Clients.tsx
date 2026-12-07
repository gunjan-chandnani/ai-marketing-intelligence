import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { formatDate, type ClientInput, type ClientSummary } from "@ami/shared";
import { useMe } from "../app/context";
import { ClientForm } from "../components/ClientForm";
import { Badge, Button, Empty, ErrorNote, Loading, Modal, PageHeader } from "../components/ui";
import { api } from "../lib/api";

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

  return (
    <>
      <PageHeader title="Clients" description="Pick a client to see performance, advice and past decisions." actions={actions} />
      <ErrorNote error={clients.error ?? sample.error} />
      {clients.isPending && <Loading />}
      {clients.data?.length === 0 && (
        <Empty title="No clients yet" action={actions}>
          Add your first client, or load sample data to explore the whole workflow.
        </Empty>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {clients.data?.map((c) => (
          <li key={c.id}>
            <Link to={`/clients/${c.id}`} className="block h-full rounded-xl border border-line bg-surface p-5 shadow-xs transition hover:border-accent">
              <p className="font-semibold">{c.name}</p>
              <p className="mt-1 text-sm text-muted">{[c.profile.industry, c.profile.locations].filter(Boolean).join(" · ") || "Profile not filled in"}</p>
              <p className="mt-3 text-xs text-muted">{c.latestDataDate ? `Data up to ${formatDate(c.latestDataDate)}` : "No data imported"}</p>
              <p className="mt-3 flex flex-wrap gap-2">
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
