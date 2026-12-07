import type { FormEvent } from "react";
import type { ClientInput } from "@ami/shared";
import { Button, ErrorNote, Field } from "./ui";

export function ClientForm({
  initial,
  submitLabel,
  busy,
  error,
  disabled,
  onSubmit,
}: {
  initial?: ClientInput;
  submitLabel: string;
  busy?: boolean;
  error?: unknown;
  disabled?: boolean;
  onSubmit: (input: ClientInput) => void;
}) {
  const profile = initial?.profile;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "").trim();
    onSubmit({
      name: text("name"),
      spendIncludesTax: data.get("spendIncludesTax") === "on",
      profile: {
        industry: text("industry"),
        offer: text("offer"),
        locations: text("locations"),
        website: text("website"),
        goals: text("goals"),
        monthlyBudgetMinor: text("budget") ? Math.round(Number(text("budget")) * 100) : null,
        primaryMetric: text("primaryMetric") as ClientInput["profile"]["primaryMetric"],
      },
    });
  };

  return (
    <form onSubmit={submit}>
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
        <Field label="Client name">
          <input className="field" name="name" defaultValue={initial?.name} required minLength={2} maxLength={80} />
        </Field>
        <Field label="Judge success by" hint="Drives problem detection and advice">
          <select className="field" name="primaryMetric" defaultValue={profile?.primaryMetric ?? "cpl"}>
            <option value="cpl">Cost per lead (lead generation)</option>
            <option value="cac">Acquisition cost per customer</option>
            <option value="roas">ROAS (online sales)</option>
          </select>
        </Field>
        <Field label="Industry">
          <input className="field" name="industry" defaultValue={profile?.industry} maxLength={80} />
        </Field>
        <Field label="Locations served">
          <input className="field" name="locations" defaultValue={profile?.locations} maxLength={200} />
        </Field>
        <Field label="What they sell">
          <textarea className="field" name="offer" rows={2} defaultValue={profile?.offer} maxLength={500} />
        </Field>
        <Field label="Goals">
          <textarea className="field" name="goals" rows={2} defaultValue={profile?.goals} maxLength={500} />
        </Field>
        <Field label="Website">
          <input className="field" name="website" defaultValue={profile?.website} maxLength={200} />
        </Field>
        <Field label="Monthly ad budget (₹)">
          <input
            className="field"
            name="budget"
            type="number"
            min={0}
            defaultValue={profile?.monthlyBudgetMinor != null ? profile.monthlyBudgetMinor / 100 : ""}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="spendIncludesTax" defaultChecked={initial?.spendIncludesTax} />
          Imported spend figures include GST
        </label>
        <div className="space-y-3 sm:col-span-2">
          <ErrorNote error={error} />
          {!disabled && (
            <Button type="submit" busy={busy}>
              {submitLabel}
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
