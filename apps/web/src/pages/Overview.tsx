import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  formatDate,
  formatInr,
  type ComparedMetric,
  type Decision,
  type Finding,
  type MetricKey,
  type Range,
  type Recommendation,
} from "@ami/shared";
import { useClient } from "../app/context";
import { KpiTile, rangeText, useRange } from "../components/analytics-shared";
import { TrendChart } from "../components/charts";
import { Badge, Card, Empty, ErrorNote, Loading, PageHeader, StrengthBadge } from "../components/ui";
import { api } from "../lib/api";

export function Overview() {
  const client = useClient();
  const { query, select } = useRange(client);
  const base = `/clients/${client.id}`;
  const primary = client.profile.primaryMetric;

  const summary = useQuery({
    queryKey: ["summary", client.id, query],
    queryFn: () => api.get<{ range: Range; hasData: boolean; metrics: Record<MetricKey, ComparedMetric> }>(`${base}/analytics/summary?${query}`),
  });
  const trend = useQuery({
    queryKey: ["trend", client.id, query, primary],
    queryFn: () => api.get<{ grain: string; points: { date: string; value: number | null }[] }>(`${base}/analytics/trend?metric=${primary}&${query}`),
  });
  const findings = useQuery({
    queryKey: ["findings", client.id, query],
    queryFn: () => api.get<{ findings: Finding[] }>(`${base}/analytics/findings?${query}`),
  });
  const recs = useQuery({
    queryKey: ["recommendations", client.id, "new"],
    queryFn: () => api.get<Recommendation[]>(`${base}/recommendations?status=new`),
  });
  const decisions = useQuery({
    queryKey: ["decisions", client.id],
    queryFn: () => api.get<Decision[]>(`${base}/decisions`),
  });

  if (!client.latestDataDate) {
    return (
      <>
        <PageHeader title={client.name} />
        <Empty
          title="No campaign data yet"
          action={
            <Link to="data" className="rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-accent-ink">
              Import a CSV
            </Link>
          }
        >
          Import data to see performance and get recommendations.
        </Empty>
      </>
    );
  }

  const tiles: MetricKey[] = ["spend", primary, "leads", "customers", "ctr", primary === "roas" ? "cac" : "roas"];
  const top = recs.data?.[0];
  const openDecisions = decisions.data?.filter((d) => d.status === "active") ?? [];

  return (
    <>
      <PageHeader
        title="Overview"
        description={`${rangeText(summary.data?.range)}${client.spendIncludesTax ? " · spend includes GST" : " · spend excludes GST"}`}
        actions={select}
      />
      <ErrorNote error={summary.error ?? trend.error} />
      {summary.isPending && <Loading />}
      {summary.data && (
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
          {tiles.map((key) => (
            <KpiTile key={key} metric={summary.data.metrics[key]} />
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card title="Main success metric over time" className="lg:col-span-3">
          {trend.data ? <TrendChart metric={primary} grain={trend.data.grain} points={trend.data.points} /> : <Loading />}
        </Card>

        <Card
          title="Top recommendation"
          className="lg:col-span-2"
          actions={
            <Link to="advisor" className="text-sm font-medium text-accent">
              Open advisor
            </Link>
          }
        >
          {top ? (
            <>
              <p className="font-medium">{top.title}</p>
              <p className="mt-2 text-sm text-muted">{top.action}</p>
              <p className="mt-3 flex flex-wrap gap-2">
                <StrengthBadge strength={top.strength} />
                <Badge>{top.generatedBy === "ai" ? "Written by AI" : "Rule-based"}</Badge>
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">Nothing waiting. Run the advisor to analyse the latest data.</p>
          )}
        </Card>

        <Card title="Flagged by rules" className="lg:col-span-3">
          {findings.data?.findings.length ? (
            <ul className="divide-y divide-line">
              {findings.data.findings.map((f) => (
                <li key={f.ref} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-sm font-medium">{f.title}</p>
                    <Badge tone={f.rule === "opportunity" ? "good" : "warn"}>
                      {f.rule === "opportunity" ? "Opportunity" : "Needs attention"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {f.explanation} Estimated gap: {formatInr(f.spendAtStakeMinor)}.
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              {findings.isPending ? "Checking campaigns…" : "No campaign crossed a threshold with enough data to judge it."}
            </p>
          )}
        </Card>

        <Card
          title="Decisions in progress"
          className="lg:col-span-2"
          actions={
            <Link to="decisions" className="text-sm font-medium text-accent">
              Open journal
            </Link>
          }
        >
          {openDecisions.length ? (
            <ul className="space-y-3">
              {openDecisions.map((d) => (
                <li key={d.id} className="text-sm">
                  <p className="font-medium">{d.title}</p>
                  <p className="mt-1">
                    {d.due ? <Badge tone="warn">Review due</Badge> : <span className="text-muted">Review on {formatDate(d.reviewDate)}</span>}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No open decisions.</p>
          )}
        </Card>
      </div>
    </>
  );
}
