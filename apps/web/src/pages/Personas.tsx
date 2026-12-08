import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { CHANNEL_LABELS, formatDate, type Persona, type PersonaPoint } from "@ami/shared";
import { useClient, useClientAi, useMe } from "../app/context";
import { JobStatus, useJob } from "../components/jobs";
import { Badge, Button, Card, Empty, ErrorNote, EvidenceTag, GeneratedBy, Modal, PageHeader, Skeleton } from "../components/ui";
import { api } from "../lib/api";

const SECTIONS = [
  { key: "characteristics", title: "Who they are" },
  { key: "painPoints", title: "Pain points" },
  { key: "interests", title: "Interests" },
  { key: "motivations", title: "Buying motivations" },
] as const;

function Points({ points }: { points: PersonaPoint[] }) {
  if (!points.length) return <p className="text-sm text-muted">Nothing suggested.</p>;
  return (
    <ul className="space-y-3">
      {points.map((point) => (
        <li key={point.text} className="text-sm">
          <p>{point.text}</p>
          <div className="mt-1 flex flex-wrap items-start gap-2">
            <EvidenceTag type={point.basis} />
          </div>
          {point.sources.map((s) => (
            <p key={s.statement} className="mt-1 text-xs text-muted">
              {s.statement} ({s.statedBy})
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}

function PersonaCard({ persona, onRemove }: { persona: Persona; onRemove?: () => void }) {
  const points = SECTIONS.flatMap((s) => persona[s.key]);
  const sourced = points.filter((p) => p.basis === "sourced").length;
  const initials = persona.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent">
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">{persona.name}</h2>
          <p className="mt-0.5 text-sm text-muted">{persona.summary}</p>
          <p className="mt-2 flex flex-wrap gap-2">
            <GeneratedBy by={persona.generatedBy} />
            <Badge>Age {persona.ageRange === "Unknown" ? "unknown" : `${persona.ageRange} (assumed)`}</Badge>
            <Badge tone={sourced ? "accent" : "hypo"}>
              {sourced} of {points.length} points sourced
            </Badge>
          </p>
        </div>
        {onRemove && (
          <Button variant="ghost" onClick={onRemove} aria-label={`Delete ${persona.name}`}>
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>

      <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {SECTIONS.map((s) => (
          <section key={s.key}>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{s.title}</h3>
            <Points points={persona[s.key]} />
          </section>
        ))}
      </div>

      <div className="mt-5 grid gap-5 border-t border-line pt-4 md:grid-cols-3">
        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Where to reach them</h3>
          <ul className="space-y-3 text-sm">
            {persona.channels.map((c) => (
              <li key={c.channel}>
                <p className="font-medium">{CHANNEL_LABELS[c.channel]}</p>
                <p className="text-muted">{c.reason}</p>
                {c.measured && (
                  <div className="mt-1">
                    <EvidenceTag type="measured" />
                    <p className="mt-1 text-xs text-muted">{c.measured}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Message angles to test</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {persona.messageAngles.map((angle) => (
              <li key={angle}>{angle}</li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">How to check this persona</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {persona.validationSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </section>
      </div>
    </Card>
  );
}

export function Personas() {
  const client = useClient();
  const { readOnly } = useMe();
  const ai = useClientAi();
  const queryClient = useQueryClient();
  const base = `/clients/${client.id}/personas`;
  const job = useJob(client.id, "personas", ["personas"]);
  const [confirm, setConfirm] = useState<{ title: string; body: string; action: string; run: () => void } | null>(null);

  const personas = useQuery({ queryKey: ["personas", client.id], queryFn: () => api.get<Persona[]>(base) });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`${base}/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["personas", client.id] }),
  });

  const generate = () =>
    personas.data?.length
      ? setConfirm({
          title: "Replace these personas?",
          body: "A new set replaces the current one. The current set is kept if generation fails.",
          action: "Replace",
          run: () => job.start(),
        })
      : job.start();

  const button = !readOnly && (
    <Button busy={job.running} onClick={generate}>
      <Sparkles className="size-4" aria-hidden />
      {job.running ? "Drafting" : personas.data?.length ? "Regenerate" : "Generate personas"}
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Customer personas"
        description={
          ai.name
            ? "Drafts from the business profile, recorded statements and channel performance."
            : `${ai.why}, so only a basic outline can be generated.`
        }
        actions={button}
      />
      <div className="mb-4 rounded-lg border border-line bg-surface px-4 py-3 text-sm">
        <p>
          <strong>Campaign data does not say who your customers are.</strong>{" "}
          <span className="text-muted">
            A point is <em>Sourced</em> only when someone actually said it; otherwise it is a <em>Hypothesis</em> to test. Add what buyers tell you under{" "}
            <Link to="../settings" className="text-accent underline">
              Profile &amp; sources
            </Link>{" "}
            and regenerate.
          </span>
        </p>
      </div>
      <JobStatus job={job} working={ai.name ? `${ai.name} is drafting personas. This can take a minute or two.` : "Building an outline."}>
        {(result) => (
          <p>
            {result.created} persona{result.created === 1 ? "" : "s"} created.
          </p>
        )}
      </JobStatus>
      <ErrorNote error={personas.error ?? remove.error} />
      {personas.isPending && <Skeleton className="h-80" />}
      {personas.data?.length === 0 && !job.running && (
        <Empty title="No personas yet" action={button}>
          <Users className="mx-auto mb-2 size-6" aria-hidden />
          Describe the offer and locations in the profile, then generate drafts to discuss with the client.
        </Empty>
      )}
      <ul className="space-y-4">
        {personas.data?.map((persona) => (
          <li key={persona.id}>
            <PersonaCard
              persona={persona}
              onRemove={
                readOnly
                  ? undefined
                  : () =>
                      setConfirm({
                        title: "Delete this persona?",
                        body: persona.name,
                        action: "Delete",
                        run: () => remove.mutate(persona.id),
                      })
              }
            />
          </li>
        ))}
      </ul>
      {personas.data?.[0] && <p className="mt-3 text-xs text-muted">Created {formatDate(personas.data[0].createdAt.slice(0, 10))}</p>}

      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <p className="text-sm text-muted">{confirm.body}</p>
          <div className="mt-4 flex gap-2">
            <Button
              onClick={() => {
                confirm.run();
                setConfirm(null);
              }}
            >
              {confirm.action}
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
