import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { formatDate, formatMetric, METRICS, type ClientSummary, type ComparedMetric, type Range } from "@ami/shared";
import { addDays } from "../lib/api";

const PRESETS = [
  { id: "30", label: "Last 30 days" },
  { id: "7", label: "Last 7 days" },
  { id: "90", label: "Last 90 days" },
  { id: "fy", label: "This financial year" },
];

/** Date presets count back from the newest imported data, not from today. */
export function useRange(client: ClientSummary) {
  const [params, setParams] = useSearchParams();
  const preset = params.get("range") ?? "30";
  const to = client.latestDataDate;
  let query = "";
  if (to) {
    const year = Number(to.slice(0, 4)) - (Number(to.slice(5, 7)) < 4 ? 1 : 0);
    const days = Number(preset) || 30;
    const from = preset === "fy" ? `${year}-04-01` : addDays(to, -(days - 1));
    query = `from=${from}&to=${to}`;
  }
  const select = (
    <select
      aria-label="Date range"
      className="field w-auto"
      value={preset}
      onChange={(e) => setParams({ range: e.target.value }, { replace: true })}
    >
      {PRESETS.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </select>
  );
  return { query, select };
}

export const rangeText = (range?: Range) => (range ? `${formatDate(range.from)} to ${formatDate(range.to)}` : "");

export function KpiTile({ metric }: { metric: ComparedMetric }) {
  const { label, better, help } = METRICS[metric.key];
  const change = metric.changePct;
  const rose = (change ?? 0) > 0;
  const tone = better === "neutral" || !change ? "text-muted" : rose === (better === "up") ? "text-good" : "text-bad";
  const Arrow = rose ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-xs" title={help}>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{formatMetric(metric.key, metric.value)}</p>
      <p className={`mt-1 flex items-center gap-1 text-xs ${tone}`}>
        {change === null ? (
          <span className="text-muted">{metric.value === null ? "Not tracked or no results" : "No earlier data"}</span>
        ) : (
          <>
            <Arrow className="size-3.5" aria-hidden />
            {rose ? "+" : ""}
            {change.toFixed(1)}% <span className="text-muted">vs previous period</span>
          </>
        )}
      </p>
    </div>
  );
}
