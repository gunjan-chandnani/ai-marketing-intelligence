import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import {
  CHANNEL_LABELS,
  formatMetric,
  METRICS,
  type Breakdown,
  type ChannelPerformance,
  type FunnelStage,
  type MetricKey,
  type Range,
} from "@ami/shared";
import { useClient } from "../app/context";
import { rangeText, useRange } from "../components/analytics-shared";
import { ComparisonBars, ShareChart, TrendChart } from "../components/charts";
import { Card, Empty, ErrorNote, Loading, PageHeader } from "../components/ui";
import { api } from "../lib/api";

const RESULTS = { cpl: "leads", cac: "customers", roas: "revenue" } as const;
const CHOICES: MetricKey[] = ["spend", "leads", "customers", "revenue", "ctr", "cpc", "cvr", "cpl", "cac", "roas"];
const COLUMNS: MetricKey[] = ["spend", "clicks", "ctr", "cpc", "leads", "cpl", "customers", "cac", "roas"];

export function Analytics() {
  const client = useClient();
  const { query, select } = useRange(client);
  const [metric, setMetric] = useState<MetricKey>(client.profile.primaryMetric);
  const [sort, setSort] = useState<{ key: MetricKey; down: boolean }>({ key: "spend", down: true });
  const base = `/clients/${client.id}/analytics`;
  const keep = { placeholderData: keepPreviousData, enabled: Boolean(client.latestDataDate) };

  const trend = useQuery({
    queryKey: ["trend", client.id, query, metric],
    queryFn: () => api.get<{ range: Range; grain: string; metric: MetricKey; points: { date: string; value: number | null; previous: number | null }[] }>(`${base}/trend?metric=${metric}&${query}`),
    ...keep,
  });
  const channels = useQuery({
    queryKey: ["channels", client.id, query],
    queryFn: () => api.get<{ channels: Breakdown[]; performance: ChannelPerformance[] }>(`${base}/channels?${query}`),
    ...keep,
  });
  const campaigns = useQuery({
    queryKey: ["campaigns", client.id, query],
    queryFn: () => api.get<{ campaigns: Breakdown[] }>(`${base}/campaigns?${query}`),
    ...keep,
  });
  const funnel = useQuery({
    queryKey: ["funnel", client.id, query],
    queryFn: () => api.get<{ stages: FunnelStage[] }>(`${base}/funnel?${query}`),
    ...keep,
  });

  if (!client.latestDataDate) {
    return (
      <>
        <PageHeader title="Analytics" />
        <Empty title="No campaign data yet">Import a CSV on the Data import page.</Empty>
      </>
    );
  }

  const rows = [...(campaigns.data?.campaigns ?? [])].sort((a, b) => {
    const [x, y] = [a.metrics[sort.key].value, b.metrics[sort.key].value];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // unknown values go last
    return sort.down ? y - x : x - y;
  });

  return (
    <>
      <PageHeader
        title="Analytics"
        description={rangeText(trend.data?.range)}
        actions={
          <>
            <select aria-label="Metric" className="field w-auto" value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)}>
              {CHOICES.map((key) => (
                <option key={key} value={key}>
                  {METRICS[key].label}
                </option>
              ))}
            </select>
            {select}
          </>
        }
      />
      <ErrorNote error={trend.error ?? channels.error ?? campaigns.error ?? funnel.error} />

      <Card title={`${METRICS[metric].label} trend`}>
        {trend.data ? <TrendChart metric={trend.data.metric} grain={trend.data.grain} points={trend.data.points} /> : <Loading />}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={`${METRICS[metric].label} by channel`}>
          {channels.data ? (
            <ComparisonBars
              metric={metric}
              data={channels.data.channels.map((c) => ({ name: CHANNEL_LABELS[c.channel], value: c.metrics[metric].value }))}
            />
          ) : (
            <Loading />
          )}
          <p className="mt-3 text-xs text-muted">
            Each platform credits sales its own way, so revenue and customers across channels may count a sale twice.
          </p>
        </Card>

        <Card title="Funnel">
          {funnel.data ? (
            <ol className="space-y-3">
              {funnel.data.stages.map((s) => (
                <li key={s.key}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span>{METRICS[s.key].label}</span>
                    <span className="font-semibold tabular-nums">{formatMetric(s.key, s.value)}</span>
                  </div>
                  {s.rateFromPrevious !== null && (
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-accent-soft">
                        <div className="h-full rounded-full bg-[var(--series)]" style={{ width: `${Math.min(s.rateFromPrevious, 1) * 100}%` }} />
                      </div>
                      <span className="w-40 text-right text-xs text-muted">{formatMetric("ctr", s.rateFromPrevious)} of previous stage</span>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <Loading />
          )}
        </Card>
      </div>

      <Card title="Budget share against result share" className="mt-4">
        {channels.data ? (
          <ShareChart data={channels.data.performance} resultLabel={METRICS[RESULTS[client.profile.primaryMetric]].label} />
        ) : (
          <Loading />
        )}
        <p className="mt-2 text-xs text-muted">A channel that takes more of the budget than it returns in results is worth a closer look.</p>
      </Card>

      <Card title="Campaigns" className="mt-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm tabular-nums">
            <thead>
              <tr className="text-muted">
                <th className="sticky left-0 bg-surface py-2 pr-3 text-left font-medium">Campaign</th>
                {COLUMNS.map((key) => (
                  <th key={key} className="px-2 py-2 text-right font-medium" aria-sort={sort.key === key ? (sort.down ? "descending" : "ascending") : "none"}>
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-0.5 hover:text-ink"
                      title={METRICS[key].help}
                      onClick={() => setSort({ key, down: sort.key === key ? !sort.down : true })}
                    >
                      {METRICS[key].label}
                      {sort.key === key && (sort.down ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-t border-line">
                  <th className="sticky left-0 bg-surface py-2 pr-3 text-left font-medium">
                    {c.name}
                    <span className="block text-xs font-normal text-muted">{CHANNEL_LABELS[c.channel]}</span>
                  </th>
                  {COLUMNS.map((key) => (
                    <td key={key} className="whitespace-nowrap px-2 py-2 text-right">
                      {formatMetric(key, c.metrics[key].value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {campaigns.isPending && <Loading />}
      </Card>
    </>
  );
}
