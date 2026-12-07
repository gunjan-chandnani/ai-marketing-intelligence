import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDate, formatMetric, METRICS, type MetricKey } from "@ami/shared";

/** Short axis labels using the Indian scale (K, L, Cr). */
function axisLabel(key: MetricKey, value: number): string {
  const { unit } = METRICS[key];
  if (unit === "ratio") return `${+(value * 100).toFixed(2)}%`;
  if (unit === "multiple") return `${+value.toFixed(1)}×`;
  const n = unit === "paise" ? value / 100 : value;
  const short =
    n >= 1e7 ? `${+(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${+(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : `${+n.toFixed(0)}`;
  return unit === "paise" ? `₹${short}` : short;
}

const tick = { fill: "var(--muted)", fontSize: 12 };
const tooltipStyle = {
  contentStyle: { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 13 },
  labelStyle: { color: "var(--muted)" },
  itemStyle: { color: "var(--ink)" },
};

export function TrendChart({ metric, grain, points }: { metric: MetricKey; grain: string; points: { date: string; value: number | null }[] }) {
  const [asTable, setAsTable] = useState(false);
  const label = METRICS[metric].label;
  return (
    <div>
      <div className="mb-2 flex justify-between gap-2 text-xs text-muted">
        <span>
          {label} by {grain}. Gaps mean it could not be calculated.
        </span>
        <button type="button" className="cursor-pointer underline" onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {asTable ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-medium">{grain === "week" ? "Week starting" : "Date"}</th>
                <th className="py-1 text-right font-medium">{label}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.date} className="border-t border-line">
                  <td className="py-1">{formatDate(p.date)}</td>
                  <td className="py-1 text-right">{formatMetric(metric, p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-64" role="img" aria-label={`${label} over time. Use "Show table" for the values.`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="date" tick={tick} tickLine={false} stroke="var(--line)" minTickGap={32} tickFormatter={(d: string) => formatDate(d).replace(/ \d{4}$/, "")} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => axisLabel(metric, v)} />
              <Tooltip {...tooltipStyle} labelFormatter={(d) => formatDate(String(d))} formatter={(v) => [formatMetric(metric, Number(v)), label]} />
              <Area dataKey="value" stroke="var(--series)" strokeWidth={2} fill="var(--series)" fillOpacity={0.1} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export function ComparisonBars({ metric, data }: { metric: MetricKey; data: { name: string; value: number | null }[] }) {
  const rows = data.filter((d) => d.value !== null);
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">This metric is not tracked for these channels.</p>;
  const missing = data.filter((d) => d.value === null).map((d) => d.name);
  return (
    <>
    <div style={{ height: rows.length * 40 + 12 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 72, bottom: 0, left: 0 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" tick={tick} tickLine={false} stroke="var(--line)" width={104} />
          <Tooltip {...tooltipStyle} cursor={{ fill: "var(--subtle)" }} formatter={(v) => [formatMetric(metric, Number(v)), METRICS[metric].label]} />
          <Bar dataKey="value" fill="var(--series)" barSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="value" position="right" fill="var(--ink)" fontSize={12} formatter={(v) => formatMetric(metric, Number(v))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
    {missing.length > 0 && <p className="mt-2 text-xs text-muted">Can't be calculated for: {missing.join(", ")}.</p>}
    </>
  );
}
