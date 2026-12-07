import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CircleAlert, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import {
  formatDate,
  formatInr,
  formatMetric,
  METRICS,
  type BudgetPacing,
  type ChannelPerformance,
  type ComparedMetric,
  type Decision,
  type Finding,
  type MetricKey,
  type Range,
  type Recommendation,
} from "@ami/shared";
import { useClient } from "../app/context";
import { KpiTile, rangeText, useRange } from "../components/analytics-shared";
import { ShareChart, TrendChart } from "../components/charts";
import { Badge, Card, Empty, ErrorNote, GeneratedBy, PageHeader, Skeleton, StrengthBadge } from "../components/ui";
import { api } from "../lib/api";

const RESULTS = { cpl: "leads", cac: "customers", roas: "revenue" } as const;

const CardLink = ({ to, children }: { to: string; children: string }) => (
  <Link to={to} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
    {children}
    <ArrowRight className="size-3.5" aria-hidden />
  </Link>
);

/** The one number this client is judged on, given the most room. */
function Headline({ metric }: { metric: ComparedMetric }) {
  const { label, better, help } = METRICS[metric.key];
  const change = metric.changePct;
  const good = change !== null && change !== 0 && change > 0 === (better === "up");
  const Arrow = (change ?? 0) > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="flex h-full flex-col justify-center rounded-xl border border-line bg-surface p-5 shadow-xs">
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">Main success metric</p>
      <p className="mt-2 text-sm font-medium" title={help}>
        {label}
      </p>
      <p className="mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{formatMetric(metric.key, metric.value)}</p>
      <p className="mt-3 text-sm">
        {change === null ? (
          <span className="text-muted">No comparable earlier period</span>
        ) : (
          <>
            <Badge tone={change === 0 ? "neutral" : good ? "good" : "bad"}>
              <Arrow className="size-3" aria-hidden />
              {Math.abs(change).toFixed(1)}% {change > 0 ? "higher" : "lower"}
            </Badge>{" "}
            <span className="text-muted">than {formatMetric(metric.key, metric.previous)} before</span>
          </>
        )}
      </p>
    </div>
  );
}

function Pacing({ budget }: { budget: BudgetPacing }) {
  const used = Math.min(budget.spentMinor / budget.budgetMinor, 1);
  const planned = budget.daysElapsed / budget.daysInMonth;
  const state = budget.pace > 1.1 ? { label: "Ahead of plan", tone: "warn" as const } : budget.pace < 0.9 ? { label: "Behind plan", tone: "warn" as const } : { label: "On plan", tone: "good" as const };
  return (
    <>
      <p className="text-2xl font-semibold tracking-tight">{formatInr(budget.spentMinor)}</p>
      <p className="text-sm text-muted">
        of {formatInr(budget.budgetMinor)} · day {budget.daysElapsed} of {budget.daysInMonth}
      </p>
      <div
        className="relative mt-3 h-2 rounded-full bg-accent-soft"
        role="meter"
        aria-label="Monthly budget used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(used * 100)}
      >
        <div className="h-full rounded-full bg-[var(--series)]" style={{ width: `${used * 100}%` }} />
        <span aria-hidden className="absolute -top-1 h-4 w-0.5 bg-ink" style={{ left: `${planned * 100}%` }} />
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge tone={state.tone}>{state.label}</Badge>
        {Math.round(budget.pace * 100)}% of planned pace. The marker shows today's plan.
      </p>
    </>
  );
}

export function Overview() {
  const client = useClient();
  const { query, select } = useRange(client);
  const base = `/clients/${client.id}`;
  const primary = client.profile.primaryMetric;
  const enabled = Boolean(client.latestDataDate);

  const summary = useQuery({
    queryKey: ["summary", client.id, query],
    queryFn: () =>
      api.get<{ range: Range; metrics: Record<MetricKey, ComparedMetric>; budget: BudgetPacing | null }>(`${base}/analytics/summary?${query}`),
    enabled,
  });
  const trend = useQuery({
    queryKey: ["trend", client.id, query, primary],
    queryFn: () =>
      api.get<{ grain: string; points: { date: string; value: number | null; previous: number | null }[] }>(`${base}/analytics/trend?metric=${primary}&${query}`),
    enabled,
  });
  const channels = useQuery({
    queryKey: ["channels", client.id, query],
    queryFn: () => api.get<{ performance: ChannelPerformance[] }>(`${base}/analytics/channels?${query}`),
    enabled,
  });
  const findings = useQuery({
    queryKey: ["findings", client.id, query],
    queryFn: () => api.get<{ findings: Finding[] }>(`${base}/analytics/findings?${query}`),
    enabled,
  });
  const recs = useQuery({
    queryKey: ["recommendations", client.id, "new"],
    queryFn: () => api.get<Recommendation[]>(`${base}/recommendations?status=new`),
  });
  const decisions = useQuery({ queryKey: ["decisions", client.id], queryFn: () => api.get<Decision[]>(`${base}/decisions`) });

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
          Import data to see performance, get recommendations and create reports.
        </Empty>
      </>
    );
  }

  const tiles = (["spend", RESULTS[primary], "ctr", "cvr"] as MetricKey[]).filter((k) => k !== primary);
  const top = recs.data?.[0];
  const open = decisions.data?.filter((d) => d.status === "active") ?? [];
  const judged = decisions.data?.filter((d) => d.outcome && d.outcome.verdict !== "inconclusive") ?? [];
  const met = judged.filter((d) => d.outcome!.verdict === "met").length;

  return (
    <>
      <PageHeader
        title="Overview"
        description={`${rangeText(summary.data?.range)}${client.spendIncludesTax ? " · spend includes GST" : " · spend excludes GST"}`}
        actions={select}
      />
      <ErrorNote error={summary.error ?? trend.error ?? channels.error} />

      <div className="grid gap-4 lg:grid-cols-3">
        {summary.data ? <Headline metric={summary.data.metrics[primary]} /> : <Skeleton className="h-52" />}
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:col-span-2">
          {summary.data
            ? tiles.slice(0, 4).map((key) => <KpiTile key={key} metric={summary.data.metrics[key]} />)
            : [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}
        </div>
      </div>

      {top && (
        <section className="mt-4 rounded-xl border border-accent/40 bg-accent-soft p-5" aria-label="Next best action">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 max-w-3xl">
              <p className="text-xs font-semibold tracking-wide text-accent uppercase">Next best action</p>
              <p className="mt-1 text-lg font-semibold">{top.title}</p>
              <p className="mt-1 text-sm">{top.action}</p>
              <p className="mt-3 flex flex-wrap gap-2">
                <StrengthBadge strength={top.strength} />
                <GeneratedBy by={top.generatedBy} />
              </p>
            </div>
            <Link to="advisor" className="inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-accent-ink hover:brightness-110">
              See the evidence
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </section>
      )}

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
        <Card title={`${METRICS[primary].label} over time`} className="lg:col-span-2" actions={<CardLink to="analytics">Analytics</CardLink>}>
          {trend.data ? <TrendChart metric={primary} grain={trend.data.grain} points={trend.data.points} /> : <Skeleton className="h-64" />}
        </Card>

        <div className="space-y-4">
          <Card title="Budget this month">
            {!summary.data ? (
              <Skeleton className="h-24" />
            ) : summary.data.budget ? (
              <Pacing budget={summary.data.budget} />
            ) : (
              <p className="text-sm text-muted">
                Add a monthly budget in{" "}
                <Link to="settings" className="text-accent underline">
                  the profile
                </Link>{" "}
                and import this month's data to track pacing.
              </p>
            )}
          </Card>
          <Card title="Decision loop" actions={<CardLink to="decisions">Journal</CardLink>}>
            <dl className="grid grid-cols-3 gap-2 text-center">
              {[
                { label: "To review", value: recs.data?.length ?? "…" },
                { label: "In progress", value: open.length },
                { label: "Targets met", value: judged.length ? `${met}/${judged.length}` : "–" },
              ].map((stat) => (
                <div key={stat.label} className="rounded-lg bg-subtle px-2 py-3">
                  <dd className="text-xl font-semibold">{stat.value}</dd>
                  <dt className="text-xs text-muted">{stat.label}</dt>
                </div>
              ))}
            </dl>
            {open.length > 0 && (
              <ul className="mt-3 space-y-2">
                {open.slice(0, 3).map((d) => (
                  <li key={d.id} className="text-sm">
                    <p className="font-medium">{d.title}</p>
                    {d.due ? <Badge tone="warn">Review due</Badge> : <span className="text-xs text-muted">Review on {formatDate(d.reviewDate)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Flagged by rules" className="lg:col-span-2">
          {findings.data?.findings.length ? (
            <ul className="divide-y divide-line">
              {findings.data.findings.map((f) => {
                const good = f.rule === "opportunity";
                const Icon = good ? TrendingUp : CircleAlert;
                return (
                  <li key={f.ref} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg ${good ? "bg-good-soft text-good" : "bg-warn-soft text-warn"}`}>
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-medium">{f.title}</p>
                        <Badge tone={good ? "good" : "warn"}>{good ? "Opportunity" : "Needs attention"}</Badge>
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        {f.explanation} Estimated gap: {formatInr(f.spendAtStakeMinor)}.
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              {findings.isPending ? "Checking campaigns…" : "No campaign crossed a threshold with enough data to judge it."}
            </p>
          )}
        </Card>

        <Card title="Channel mix">
          {channels.data ? (
            <ShareChart data={channels.data.performance} resultLabel={METRICS[RESULTS[primary]].label} />
          ) : (
            <Skeleton className="h-40" />
          )}
        </Card>
      </div>
    </>
  );
}
