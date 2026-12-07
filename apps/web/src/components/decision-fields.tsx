import { METRICS, type MetricKey } from "@ami/shared";
import { addDays, today } from "../lib/api";
import { Field } from "./ui";

/** People type rupees and percentages; the API stores paise and fractions. */
const factor = (key: MetricKey) => (METRICS[key].unit === "paise" || METRICS[key].unit === "ratio" ? 100 : 1);

export function toStored(key: MetricKey, typed: string): number {
  const value = Number(typed);
  if (METRICS[key].unit === "paise") return Math.round(value * 100);
  return value / factor(key);
}

export function toTyped(key: MetricKey, stored: number): string {
  const value = METRICS[key].unit === "ratio" ? stored * factor(key) : stored / factor(key);
  return String(+value.toFixed(2));
}

export function TargetField({ metric, value, onChange }: { metric: MetricKey; value: string; onChange: (v: string) => void }) {
  const unit = METRICS[metric].unit;
  const suffix = unit === "paise" ? " (₹)" : unit === "ratio" ? " (%)" : "";
  return (
    <Field label={`Target ${METRICS[metric].label}${suffix}`} hint="Your target. The system never predicts a result.">
      <input className="field" type="number" min={0} step="any" required value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

export const defaultDates = () => ({ startDate: today(), reviewDate: addDays(today(), 14) });

export function DateFields({
  value,
  onChange,
}: {
  value: { startDate: string; reviewDate: string };
  onChange: (v: { startDate: string; reviewDate: string }) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Change goes live">
        <input className="field" type="date" required value={value.startDate} onChange={(e) => onChange({ ...value, startDate: e.target.value })} />
      </Field>
      <Field label="Review on" hint="7 to 90 days after">
        <input
          className="field"
          type="date"
          required
          value={value.reviewDate}
          min={value.startDate ? addDays(value.startDate, 7) : undefined}
          max={value.startDate ? addDays(value.startDate, 90) : undefined}
          onChange={(e) => onChange({ ...value, reviewDate: e.target.value })}
        />
      </Field>
    </div>
  );
}
