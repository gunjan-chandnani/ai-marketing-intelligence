import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  CHANNEL_LABELS,
  formatDate,
  formatMetric,
  METRICS,
  type Evidence,
  type MetricKey,
  type Report,
  type ReportBlock,
} from "@ami/shared";
import { useClient, useMe } from "../app/context";
import { KpiTile } from "../components/analytics-shared";
import { ShareChart, TrendChart } from "../components/charts";
import { Button, Card, ErrorNote, EvidenceList, EvidenceTag, GeneratedBy, Modal, PageHeader, Skeleton, VERDICTS, Badge } from "../components/ui";
import { api } from "../lib/api";

const RESULTS = { cpl: "leads", cac: "customers", roas: "revenue" } as const;

function EvidenceDetails({ items }: { items: Evidence[] }) {
  const types = [...new Set(items.map((e) => e.type))];
  return (
    <details className="mt-2">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-xs text-muted">
        Evidence ({items.length})
        {types.map((type) => (
          <EvidenceTag key={type} type={type} />
        ))}
      </summary>
      <div className="mt-2 rounded-lg bg-subtle p-3">
        <EvidenceList items={items} />
      </div>
    </details>
  );
}

function Blocks({ blocks }: { blocks: ReportBlock[] }) {
  return (
    <div className="space-y-4">
      {blocks.map((block) => (
        <div key={block.title}>
          <h3 className="text-sm font-semibold">{block.title}</h3>
          <p className="mt-1 text-sm">{block.text}</p>
          <EvidenceDetails items={block.evidence} />
        </div>
      ))}
    </div>
  );
}

export function ReportView() {
  const client = useClient();
  const { readOnly } = useMe();
  const { reportId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const base = `/clients/${client.id}/reports/${reportId}`;
  const report = useQuery({ queryKey: ["report", reportId], queryFn: () => api.get<Report>(base) });
  const remove = useMutation({
    mutationFn: () => api.delete(base),
    onSuccess: async () => {
      navigate("..", { relative: "path" });
      await queryClient.invalidateQueries({ queryKey: ["reports", client.id] });
    },
  });

  if (report.error) return <ErrorNote error={report.error} />;
  if (!report.data) return <Skeleton className="h-96" />;
  const r = report.data;
  const result: MetricKey = RESULTS[r.primaryMetric];
  const columns: MetricKey[] = [...new Set<MetricKey>(["spend", result, r.primaryMetric, "ctr", "cvr"])];
  const { commentary } = r;

  return (
    <>
      <Link to=".." relative="path" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden />
        All reports
      </Link>
      <PageHeader
        title={r.title}
        description={
          <>
            {r.client.name} · created {formatDate(r.createdAt.slice(0, 10))}. A fixed snapshot: later imports don't change it.{" "}
            <GeneratedBy by={r.generatedBy} />
          </>
        }
        actions={
          <>
            <a href={`/api/v1${base}/pdf`} download className="inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-accent-ink hover:brightness-110">
              <Download className="size-4" aria-hidden />
              Download PDF
            </a>
            {!readOnly && (
              <Button variant="danger" onClick={() => setDeleting(true)} aria-label="Delete report">
                <Trash2 className="size-4" />
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
        {r.kpis.slice(0, 6).map((kpi) => (
          <KpiTile key={kpi.key} metric={kpi} />
        ))}
      </div>

      <div className="mt-4 space-y-4">
        <Card title="Summary">
          <Blocks blocks={commentary.summary} />
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={`${METRICS[r.primaryMetric].label} over the period`}>
            <TrendChart metric={r.primaryMetric} grain={r.trend[1] && Date.parse(r.trend[1].date) - Date.parse(r.trend[0]!.date) > 86_400_000 ? "week" : "day"} points={r.trend} />
          </Card>
          <Card title="Budget share against result share">
            <ShareChart data={r.channels} resultLabel={METRICS[result].label} />
          </Card>
        </div>

        {commentary.channelAnalysis.length > 0 && (
          <Card title="Channel performance">
            <Blocks blocks={commentary.channelAnalysis} />
          </Card>
        )}

        <Card title="Campaign analysis">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm tabular-nums">
              <thead className="text-muted">
                <tr>
                  <th className="py-2 pr-3 text-left font-medium">Campaign</th>
                  {columns.map((k) => (
                    <th key={k} className="px-2 py-2 text-right font-medium">
                      {METRICS[k].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.campaigns.map((c) => (
                  <tr key={c.id} className="border-t border-line">
                    <th className="py-2 pr-3 text-left font-medium">
                      {c.name}
                      <span className="block text-xs font-normal text-muted">{CHANNEL_LABELS[c.channel]}</span>
                    </th>
                    {columns.map((k) => (
                      <td key={k} className="whitespace-nowrap px-2 py-2 text-right">
                        {formatMetric(k, c.metrics[k].value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {commentary.campaignAnalysis.length > 0 && (
            <div className="mt-4 border-t border-line pt-4">
              <Blocks blocks={commentary.campaignAnalysis} />
            </div>
          )}
        </Card>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card title="Growth opportunities">
            {commentary.opportunities.length ? <Blocks blocks={commentary.opportunities} /> : <p className="text-sm text-muted">None had enough evidence behind it.</p>}
          </Card>
          <Card title="Next steps">
            {commentary.nextSteps.length ? <Blocks blocks={commentary.nextSteps} /> : <p className="text-sm text-muted">No action stood out.</p>}
          </Card>
        </div>

        {r.decisions.length > 0 && (
          <Card title="Decision journal at the time">
            <ul className="divide-y divide-line">
              {r.decisions.map((d) => (
                <li key={d.title + d.reviewDate} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0">
                  <span>{d.title}</span>
                  {d.verdict ? <Badge tone={VERDICTS[d.verdict].tone}>{VERDICTS[d.verdict].label}</Badge> : <span className="text-muted">Review {formatDate(d.reviewDate)}</span>}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card title="Limits of this report">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            {r.dataGaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
            <li>Revenue and conversions are as the ad platforms report them. A change between periods does not show what caused it.</li>
          </ul>
        </Card>
      </div>

      {deleting && (
        <Modal title="Delete this report?" onClose={() => setDeleting(false)}>
          <p className="text-sm text-muted">The snapshot cannot be recovered. A new report would use the current data.</p>
          <ErrorNote error={remove.error} />
          <div className="mt-4 flex gap-2">
            <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
              Delete report
            </Button>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
