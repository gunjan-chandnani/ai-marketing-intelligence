import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { formatDate, formatInr, formatMetric, METRICS, type PeriodValue, type Recommendation } from "@ami/shared";
import { useClient, useClientAi, useMe } from "../app/context";
import { DateFields, defaultDates, TargetField, toStored, toTyped } from "../components/decision-fields";
import { JobStatus, useJob } from "../components/jobs";
import { Badge, Button, Card, Empty, ErrorNote, EvidenceList, Field, GeneratedBy, Loading, Modal, PageHeader, StrengthBadge, Tabs } from "../components/ui";
import { api } from "../lib/api";

function AcceptDialog({ rec, clientId, onClose }: { rec: Recommendation; clientId: string; onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [scopeLevel, setScope] = useState(rec.scope.level);
  const [dates, setDates] = useState(defaultDates);
  const [target, setTarget] = useState("");
  const base = `/clients/${clientId}/recommendations/${rec.id}`;
  const params = new URLSearchParams({ scopeLevel, ...dates }).toString();

  const options = useQuery({
    queryKey: ["target-options", rec.id, params],
    queryFn: () => api.get<{ baseline: PeriodValue; options: { label: string; value: number }[] }>(`${base}/target-options?${params}`),
    enabled: Boolean(dates.startDate && dates.reviewDate),
  });
  const accept = useMutation({
    mutationFn: () => api.post(`${base}/accept`, { scopeLevel, ...dates, targetValue: toStored(rec.metricKey, target) }),
    onSuccess: async () => {
      // The target options belong to a recommendation that is now closed, so don't refetch them.
      await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "target-options" });
      navigate("../decisions");
    },
  });
  const baseline = options.data?.baseline;

  return (
    <Modal title="Record this decision" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          accept.mutate();
        }}
      >
        <p className="text-sm text-muted">{rec.title}</p>
        {rec.scope.campaignId && (
          <Field label="Measure the result on" hint="Choose the whole account if you plan to pause the campaign.">
            <select className="field" value={scopeLevel} onChange={(e) => setScope(e.target.value as typeof scopeLevel)}>
              <option value="campaign">{rec.scope.campaignName} only</option>
              <option value="client">The whole account</option>
            </select>
          </Field>
        )}
        <DateFields value={dates} onChange={setDates} />
        <ErrorNote error={options.error} />
        {baseline && (
          <div className="rounded-lg bg-subtle p-3 text-sm">
            <p>
              Baseline {METRICS[rec.metricKey].label}: <strong>{formatMetric(rec.metricKey, baseline.value)}</strong>{" "}
              <span className="text-muted">
                ({formatDate(baseline.from)} to {formatDate(baseline.to)})
              </span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {options.data!.options.map((o) => (
                <Button key={o.label} variant="secondary" className="!py-1 !text-xs" onClick={() => setTarget(toTyped(rec.metricKey, o.value))}>
                  {o.label}: {formatMetric(rec.metricKey, o.value)}
                </Button>
              ))}
            </div>
          </div>
        )}
        <TargetField metric={rec.metricKey} value={target} onChange={setTarget} />
        <ErrorNote error={accept.error} />
        <Button type="submit" busy={accept.isPending}>
          Add to decision journal
        </Button>
      </form>
    </Modal>
  );
}

function DismissDialog({ rec, clientId, onClose }: { rec: Recommendation; clientId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const dismiss = useMutation({
    mutationFn: (reason: string) => api.post(`/clients/${clientId}/recommendations/${rec.id}/dismiss`, { reason }),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    dismiss.mutate(String(new FormData(e.currentTarget).get("reason")));
  };
  return (
    <Modal title="Dismiss recommendation" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Why?" hint="Recorded so the reasoning isn't lost.">
          <textarea className="field" name="reason" rows={3} required minLength={3} maxLength={300} />
        </Field>
        <ErrorNote error={dismiss.error} />
        <Button type="submit" busy={dismiss.isPending}>
          Dismiss
        </Button>
      </form>
    </Modal>
  );
}

const TABS = [
  { id: "new", label: "To review" },
  { id: "accepted", label: "Accepted" },
  { id: "dismissed", label: "Dismissed" },
] as const;

export function Advisor() {
  const client = useClient();
  const { readOnly } = useMe();
  const ai = useClientAi();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("new");
  const [accepting, setAccepting] = useState<Recommendation | null>(null);
  const [dismissing, setDismissing] = useState<Recommendation | null>(null);
  const base = `/clients/${client.id}`;
  const job = useJob(client.id, "advisor", ["recommendations"]);

  const recs = useQuery({
    queryKey: ["recommendations", client.id, tab],
    queryFn: () => api.get<Recommendation[]>(`${base}/recommendations?status=${tab}`),
  });

  return (
    <>
      <PageHeader
        title="Growth advisor"
        description={
          ai.name
            ? `Backend rules measure the latest 30 days; ${ai.name} turns that and what you know about the business into specific actions.`
            : `${ai.why}, so advice comes from fixed rules and is labelled that way.`
        }
        actions={
          !readOnly && (
            <Button
              busy={job.running}
              disabled={!client.latestDataDate}
              onClick={() => {
                setTab("new");
                job.start();
              }}
            >
              <Sparkles className="size-4" aria-hidden />
              {job.running ? "Analysing" : "Analyse latest data"}
            </Button>
          )
        }
      />
      <JobStatus job={job} working={ai.name ? `${ai.name} is reviewing the evidence. This can take a minute or two.` : "Checking campaigns."}>
        {(result) => (
          <p>
            {result.created} recommendation{result.created === 1 ? "" : "s"} created.
            {result.rejected > 0 && ` ${result.rejected} rejected for lacking proper evidence.`}
          </p>
        )}
      </JobStatus>
      <ErrorNote error={recs.error} />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      {recs.isPending && <Loading />}
      {recs.data?.length === 0 && (
        <Empty title={tab === "new" ? "Nothing to review" : "Nothing here yet"}>
          {tab === "new" &&
            (client.latestDataDate ? (
              "Run an analysis. If no problem has enough data behind it, the advisor will say so rather than guess."
            ) : (
              <>
                <Link to="../data" className="text-accent underline">
                  Import campaign data
                </Link>{" "}
                first.
              </>
            ))}
        </Empty>
      )}

      <ul className="space-y-4">
        {recs.data?.map((rec) => (
          <li key={rec.id}>
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={rec.kind === "experiment" ? "hypo" : "accent"}>{rec.kind === "experiment" ? "Experiment" : "Optimisation"}</Badge>
                <StrengthBadge strength={rec.strength} />
                <Badge>Effort (estimate): {rec.effort}</Badge>
                <GeneratedBy by={rec.generatedBy} />
              </div>
              <h2 className="mt-3 text-base font-semibold">{rec.title}</h2>
              <div className="mt-2 grid gap-4 lg:grid-cols-2">
                <div className="text-sm">
                  <p>{rec.action}</p>
                  {rec.steps?.length > 0 && (
                    <ol className="mt-3 list-decimal space-y-1 pl-5">
                      {rec.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  )}
                  <p className="mt-2 text-muted">{rec.reasoning}</p>
                  {rec.spendAtStakeMinor > 0 && (
                    <p className="mt-3 text-muted">
                      Estimated gap used for ranking: <strong className="text-ink">{formatInr(rec.spendAtStakeMinor)}</strong>
                    </p>
                  )}
                  {rec.dismissReason && <p className="mt-3 text-muted">Dismissed because: {rec.dismissReason}</p>}
                </div>
                <div className="rounded-lg bg-subtle p-3">
                  <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Why</p>
                  <EvidenceList items={rec.evidence} />
                </div>
              </div>
              {tab === "new" && !readOnly && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button onClick={() => setAccepting(rec)}>Accept and set target</Button>
                  <Button variant="secondary" onClick={() => setDismissing(rec)}>
                    Dismiss
                  </Button>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>

      {accepting && <AcceptDialog rec={accepting} clientId={client.id} onClose={() => setAccepting(null)} />}
      {dismissing && <DismissDialog rec={dismissing} clientId={client.id} onClose={() => setDismissing(null)} />}
    </>
  );
}
