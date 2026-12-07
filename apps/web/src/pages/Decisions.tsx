import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { CONFOUNDERS, formatDate, formatMetric, METRIC_KEYS, METRICS, type Decision, type MetricKey } from "@ami/shared";
import { useClient, useMe } from "../app/context";
import { DateFields, defaultDates, TargetField, toStored } from "../components/decision-fields";
import { Badge, Button, Card, Empty, ErrorNote, Field, Loading, Modal, PageHeader, VERDICTS } from "../components/ui";
import { api } from "../lib/api";

function useSave(path: string, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: unknown) => api.post(path, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onDone();
    },
  });
}

function ReviewDialog({ decision, clientId, onClose }: { decision: Decision; clientId: string; onClose: () => void }) {
  const save = useSave(`/clients/${clientId}/decisions/${decision.id}/review`, onClose);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    save.mutate({ confounders: data.getAll("confounders"), notes: data.get("notes") });
  };
  return (
    <Modal title="Review outcome" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-muted">The result is calculated from your data. Add the context only you know.</p>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What else may have affected it?</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {CONFOUNDERS.map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="confounders" value={c} />
                {c}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Notes">
          <textarea className="field" name="notes" rows={3} maxLength={1000} />
        </Field>
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Calculate outcome
        </Button>
      </form>
    </Modal>
  );
}

function ManualDialog({ clientId, primary, onClose }: { clientId: string; primary: MetricKey; onClose: () => void }) {
  const save = useSave(`/clients/${clientId}/decisions`, onClose);
  const [metric, setMetric] = useState<MetricKey>(primary);
  const [target, setTarget] = useState("");
  const [dates, setDates] = useState(defaultDates);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    save.mutate({
      title: data.get("title"),
      hypothesis: data.get("hypothesis"),
      direction: data.get("direction"),
      metricKey: metric,
      targetValue: toStored(metric, target),
      ...dates,
    });
  };
  return (
    <Modal title="Record a decision" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="What are you changing?">
          <input className="field" name="title" required minLength={3} maxLength={160} />
        </Field>
        <Field label="Why do you expect it to work?">
          <textarea className="field" name="hypothesis" rows={2} required minLength={3} maxLength={600} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Metric (whole account)">
            <select
              className="field"
              value={metric}
              onChange={(e) => {
                setMetric(e.target.value as MetricKey);
                setTarget("");
              }}
            >
              {METRIC_KEYS.map((k) => (
                <option key={k} value={k}>
                  {METRICS[k].label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Expected direction">
            <select className="field" name="direction" key={metric} defaultValue={METRICS[metric].better === "down" ? "decrease" : "increase"}>
              <option value="increase">Increase</option>
              <option value="decrease">Decrease</option>
            </select>
          </Field>
        </div>
        <TargetField metric={metric} value={target} onChange={setTarget} />
        <DateFields value={dates} onChange={setDates} />
        <ErrorNote error={save.error} />
        <Button type="submit" busy={save.isPending}>
          Save decision
        </Button>
      </form>
    </Modal>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg bg-subtle p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-0.5 font-semibold">{value}</p>
      {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
    </div>
  );
}

export function Decisions() {
  const client = useClient();
  const { readOnly } = useMe();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [reviewing, setReviewing] = useState<Decision | null>(null);
  const base = `/clients/${client.id}/decisions`;
  const decisions = useQuery({ queryKey: ["decisions", client.id], queryFn: () => api.get<Decision[]>(base) });
  const abandon = useMutation({
    mutationFn: (id: string) => api.post(`${base}/${id}/abandon`),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const period = (p: { from: string; to: string }) => `${formatDate(p.from)} to ${formatDate(p.to)}`;

  return (
    <>
      <PageHeader
        title="Decision journal"
        description="What was decided, what was expected, and what happened. A before-and-after change does not prove the decision caused it."
        actions={
          !readOnly && (
            <Button variant="secondary" disabled={!client.latestDataDate} onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              Record a decision
            </Button>
          )
        }
      />
      <ErrorNote error={decisions.error ?? abandon.error} />
      {decisions.isPending && <Loading />}
      {decisions.data?.length === 0 && (
        <Empty title="No decisions yet">Accept a recommendation, or record a change you made yourself.</Empty>
      )}
      <ol className="space-y-4">
        {decisions.data?.map((d) => (
          <li key={d.id}>
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                {d.outcome ? (
                  <Badge tone={VERDICTS[d.outcome.verdict].tone}>{VERDICTS[d.outcome.verdict].label}</Badge>
                ) : d.status === "abandoned" ? (
                  <Badge>Abandoned</Badge>
                ) : (
                  <Badge tone={d.due ? "warn" : "accent"}>{d.due ? "Review due" : "In progress"}</Badge>
                )}
                <span className="text-xs text-muted">
                  Started {formatDate(d.startDate)} · review {formatDate(d.reviewDate)} ·{" "}
                  {d.scope.level === "campaign" ? d.scope.campaignName : "Whole account"}
                </span>
              </div>
              <h2 className="mt-3 font-semibold">{d.title}</h2>
              <p className="mt-1 text-sm text-muted">{d.hypothesis}</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <Stat label={`Baseline ${METRICS[d.metricKey].label}`} value={formatMetric(d.metricKey, d.baseline.value)} note={period(d.baseline)} />
                <Stat label="Target" value={formatMetric(d.metricKey, d.targetValue)} note={d.direction === "increase" ? "Increase to at least" : "Decrease to at most"} />
                <Stat
                  label="Observed"
                  value={d.outcome ? formatMetric(d.metricKey, d.outcome.value) : "Not reviewed"}
                  note={
                    d.outcome?.changePct != null
                      ? `${d.outcome.changePct > 0 ? "+" : ""}${d.outcome.changePct.toFixed(1)}% from baseline`
                      : undefined
                  }
                />
              </div>
              {d.outcome && (
                <div className="mt-3 text-sm text-muted">
                  {d.outcome.inconclusiveReason && <p>{d.outcome.inconclusiveReason}.</p>}
                  {d.outcome.confounders.length > 0 && <p>Possible other influences: {d.outcome.confounders.join(", ")}.</p>}
                  {d.outcome.notes && <p>{d.outcome.notes}</p>}
                </div>
              )}
              {d.status === "active" && !readOnly && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button disabled={!d.due} onClick={() => setReviewing(d)}>
                    Review outcome
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      if (window.confirm("Abandon this decision? It stays in the journal.")) abandon.mutate(d.id);
                    }}
                  >
                    Abandon
                  </Button>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ol>
      {adding && <ManualDialog clientId={client.id} primary={client.profile.primaryMetric} onClose={() => setAdding(false)} />}
      {reviewing && <ReviewDialog decision={reviewing} clientId={client.id} onClose={() => setReviewing(null)} />}
    </>
  );
}
