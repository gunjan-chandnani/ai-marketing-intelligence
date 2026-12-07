import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHANNEL_LABELS, formatDate, formatMetric, METRICS, type ChannelPerformance, type MetricKey } from "@ami/shared";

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

type Point = { date: string; value: number | null; previous?: number | null };

const Legend = ({ items }: { items: { label: string; colour: string; dashed?: boolean }[] }) => (
  <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
    {items.map((item) => (
      <li key={item.label} className="flex items-center gap-1.5">
        <span
          aria-hidden
          className={item.dashed ? "w-4 border-t-2 border-dashed" : "size-2.5 rounded-xs"}
          style={item.dashed ? { borderColor: item.colour } : { background: item.colour }}
        />
        {item.label}
      </li>
    ))}
  </ul>
);

export function TrendChart({ metric, grain, points }: { metric: MetricKey; grain: string; points: Point[] }) {
  const [asTable, setAsTable] = useState(false);
  const label = METRICS[metric].label;
  const compare = points.some((p) => p.previous !== null && p.previous !== undefined);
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
                {compare && <th className="py-1 text-right font-medium">Previous period</th>}
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.date} className="border-t border-line">
                  <td className="py-1">{formatDate(p.date)}</td>
                  <td className="py-1 text-right">{formatMetric(metric, p.value)}</td>
                  {compare && <td className="py-1 text-right text-muted">{formatMetric(metric, p.previous ?? null)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
        {compare && (
          <Legend items={[{ label: "This period", colour: "var(--series)" }, { label: "Previous period", colour: "var(--muted)", dashed: true }]} />
        )}
        <div className="h-64" role="img" aria-label={`${label} over time. Use "Show table" for the values.`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="date" tick={tick} tickLine={false} stroke="var(--line)" minTickGap={32} tickFormatter={(d: string) => formatDate(d).replace(/ \d{4}$/, "")} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => axisLabel(metric, v)} />
              <Tooltip {...tooltipStyle} labelFormatter={(d) => formatDate(String(d))} formatter={(v, name) => [formatMetric(metric, Number(v)), name]} />
              {compare && (
                <Area dataKey="previous" name="Previous period" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 4" fill="none" isAnimationActive={false} />
              )}
              <Area name={compare ? "This period" : label} dataKey="value" stroke="var(--series)" strokeWidth={2} fill="var(--series)" fillOpacity={0.1} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        </>
      )}
    </div>
  );
}

const percent = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);

/** Where the money goes against where the results come from, per channel. */
export function ShareChart({ data, resultLabel }: { data: ChannelPerformance[]; resultLabel: string }) {
  const [asTable, setAsTable] = useState(false);
  const rows = data.map((d) => ({ name: CHANNEL_LABELS[d.channel], spend: d.spendShare, result: d.resultShare }));
  const results = `Share of ${resultLabel.toLowerCase()}`;
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <Legend items={[{ label: "Share of spend", colour: "var(--series)" }, { label: results, colour: "var(--series-2)" }]} />
        <button type="button" className="cursor-pointer text-xs text-muted underline" onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {asTable ? (
        <table className="w-full text-sm tabular-nums">
          <thead className="text-muted">
            <tr>
              <th className="py-1 text-left font-medium">Channel</th>
              <th className="py-1 text-right font-medium">Spend</th>
              <th className="py-1 text-right font-medium">{results}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-t border-line">
                <td className="py-1">{r.name}</td>
                <td className="py-1 text-right">{percent(r.spend)}</td>
                <td className="py-1 text-right">{percent(r.result)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div style={{ height: rows.length * 56 + 12 }} role="img" aria-label={`Share of spend and ${results.toLowerCase()} by channel`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" barGap={2} margin={{ top: 0, right: 40, bottom: 0, left: 0 }}>
              <XAxis type="number" domain={[0, 1]} hide />
              <YAxis type="category" dataKey="name" tick={tick} tickLine={false} stroke="var(--line)" width={104} />
              <Tooltip {...tooltipStyle} cursor={{ fill: "var(--subtle)" }} formatter={(v, name) => [percent(Number(v)), name]} />
              {[
                { key: "spend", name: "Share of spend", fill: "var(--series)" },
                { key: "result", name: results, fill: "var(--series-2)" },
              ].map((bar) => (
                <Bar key={bar.key} dataKey={bar.key} name={bar.name} fill={bar.fill} barSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  <LabelList dataKey={bar.key} position="right" fill="var(--ink)" fontSize={12} formatter={(v) => percent(Number(v))} />
                </Bar>
              ))}
            </BarChart>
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
