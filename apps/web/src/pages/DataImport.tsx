import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import {
  CHANNEL_LABELS,
  CHANNELS,
  DATE_FORMATS,
  formatDate,
  formatMetric,
  IMPORT_FIELDS,
  MAX_CSV_BYTES,
  METRICS,
  type ImportField,
  type ImportMapping,
  type MetricValue,
} from "@ami/shared";
import { useClient, useMe } from "../app/context";
import { Button, Card, Empty, ErrorNote, Field, PageHeader } from "../components/ui";
import { api } from "../lib/api";

const FIELD_LABELS: Record<ImportField, string> = {
  date: "Date (required)",
  campaign: "Campaign name (required)",
  channel: "Channel",
  campaignId: "Campaign ID",
  impressions: "Impressions",
  clicks: "Clicks",
  spend: "Spend (₹)",
  conversions: "Conversions",
  leads: "Leads",
  qualifiedLeads: "Qualified leads",
  customers: "Customers",
  revenue: "Revenue (₹)",
};

const TEMPLATE = `Date,Channel,Campaign,Spend,Impressions,Clicks,Leads,Customers,Revenue
2026-11-01,Meta,Example campaign,1500,12000,180,9,1,45000
2026-11-02,Google Search,Another campaign,2200,5200,240,18,2,90000
`;

interface Upload {
  id: string;
  headers: string[];
  sampleRows: string[][];
  rowCount: number;
  suggestedMapping: ImportMapping["mapping"];
}
interface Preview {
  warnings: string[];
  savedDays: number;
  campaigns: number;
  from: string | null;
  to: string | null;
  totals: MetricValue[];
  errors: { row: number; message: string }[];
  errorCount: number;
}

function guessDateFormat(upload: Upload): ImportMapping["dateFormat"] {
  const column = upload.headers.indexOf(upload.suggestedMapping.date ?? "");
  const sample = upload.sampleRows[0]?.[column] ?? "";
  if (sample.includes("/")) return "DD/MM/YYYY";
  return /^\d{4}-/.test(sample) || !sample ? "YYYY-MM-DD" : "DD-MM-YYYY";
}

export function DataImport() {
  const client = useClient();
  const { readOnly } = useMe();
  const queryClient = useQueryClient();
  const base = `/clients/${client.id}/imports`;
  const [upload, setUpload] = useState<Upload | null>(null);
  const [options, setOptions] = useState<ImportMapping>({ mapping: {}, dateFormat: "YYYY-MM-DD", defaultChannel: "other" });
  const [fileError, setFileError] = useState("");
  const [done, setDone] = useState("");

  const history = useQuery({
    queryKey: ["imports", client.id],
    queryFn: () => api.get<{ id: string; filename: string; savedDays: number; errorCount: number; createdAt: string }[]>(base),
  });
  const preview = useMutation({ mutationFn: () => api.post<Preview>(`${base}/${upload!.id}/preview`, options) });
  const send = useMutation({
    mutationFn: (file: { filename: string; csv: string }) => api.post<Upload>(base, file),
    onSuccess: (result) => {
      setUpload(result);
      setOptions({ mapping: result.suggestedMapping, dateFormat: guessDateFormat(result), defaultChannel: "other" });
    },
  });
  const commit = useMutation({
    mutationFn: () => api.post<{ savedDays: number; errorCount: number }>(`${base}/${upload!.id}/commit`, options),
    onSuccess: async (result) => {
      setUpload(null);
      setDone(
        `Imported ${result.savedDays} campaign-days.${result.errorCount ? ` ${result.errorCount} rows were skipped.` : ""}`,
      );
      await queryClient.invalidateQueries();
    },
  });

  const change = (next: ImportMapping) => {
    setOptions(next);
    preview.reset();
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFileError("");
    setDone("");
    setUpload(null);
    preview.reset();
    commit.reset();
    if (file.size > MAX_CSV_BYTES) return setFileError("File is larger than 2 MB. Export a shorter date range.");
    send.mutate({ filename: file.name, csv: await file.text() });
  };

  if (readOnly) {
    return (
      <>
        <PageHeader title="Data import" />
        <Empty title="Importing is turned off in the demo">Create an account to import your own CSV files.</Empty>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Data import"
        description="Upload a daily campaign export (CSV). Importing the same days again replaces them; nothing is counted twice."
        actions={
          <a
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`}
            download="campaign-template.csv"
          >
            <Download className="size-4" aria-hidden />
            Template
          </a>
        }
      />
      <div className="space-y-4">
        <Card title="1. Choose a file">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-line p-6 text-sm text-muted hover:bg-subtle">
            <Upload className="size-5" aria-hidden />
            {send.isPending ? "Reading file…" : "Select a CSV file (up to 2 MB)"}
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} />
          </label>
          <div className="mt-3 space-y-2">
            <ErrorNote error={fileError || send.error} />
            {done && (
              <p role="status" className="rounded-lg bg-good-soft px-3 py-2 text-sm text-good">
                {done}{" "}
                <Link to="../advisor" className="font-medium underline">
                  Analyse it in the advisor
                </Link>
              </p>
            )}
          </div>
        </Card>

        {upload && (
          <Card title={`2. Match your ${upload.headers.length} columns (${upload.rowCount} rows)`}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_FIELDS.map((field) => (
                <Field key={field} label={FIELD_LABELS[field]}>
                  <select
                    className="field"
                    value={options.mapping[field] ?? ""}
                    onChange={(e) => change({ ...options, mapping: { ...options.mapping, [field]: e.target.value || undefined } })}
                  >
                    <option value="">Not in file</option>
                    {upload.headers.map((h, i) => (
                      <option key={i} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
              <Field label="Date format" hint="Check this: 03/04 can mean two different days.">
                <select className="field" value={options.dateFormat} onChange={(e) => change({ ...options, dateFormat: e.target.value as ImportMapping["dateFormat"] })}>
                  {DATE_FORMATS.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </Field>
              <Field label="Channel if not in file">
                <select className="field" value={options.defaultChannel} onChange={(e) => change({ ...options, defaultChannel: e.target.value as ImportMapping["defaultChannel"] })}>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABELS[c]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Button className="mt-4" busy={preview.isPending} onClick={() => preview.mutate()}>
              Check the data
            </Button>
            <div className="mt-3">
              <ErrorNote error={preview.error} />
            </div>
          </Card>
        )}

        {upload && preview.data && (
          <Card title="3. Confirm">
            {preview.data.savedDays > 0 ? (
              <>
                <p className="text-sm">
                  {preview.data.campaigns} campaigns, {preview.data.savedDays} campaign-days, {formatDate(preview.data.from!)} to{" "}
                  {formatDate(preview.data.to!)}. Compare these totals with your ad platform:
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {preview.data.totals.map((t) => (
                    <div key={t.key} className="rounded-lg bg-subtle p-3">
                      <dt className="text-xs text-muted">{METRICS[t.key].label}</dt>
                      <dd className="font-semibold">{formatMetric(t.key, t.value)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <p className="text-sm text-bad">No rows can be imported with these settings.</p>
            )}
            {preview.data.warnings.map((warning) => (
              <p key={warning} role="status" className="mt-3 rounded-lg bg-warn-soft p-3 text-sm text-warn">
                {warning}
              </p>
            ))}
            {preview.data.errorCount > 0 && (
              <div className="mt-3 rounded-lg bg-warn-soft p-3 text-sm text-warn">
                <p className="font-medium">{preview.data.errorCount} problem(s). Affected rows will be skipped.</p>
                <ul className="mt-1 max-h-40 overflow-auto">
                  {preview.data.errors.map((e, i) => (
                    <li key={i}>
                      {e.row > 0 && `Row ${e.row}: `}
                      {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-4 space-y-3">
              <ErrorNote error={commit.error} />
              <Button disabled={!preview.data.savedDays} busy={commit.isPending} onClick={() => commit.mutate()}>
                Import
              </Button>
            </div>
          </Card>
        )}

        <Card title="Past imports">
          {history.data?.length ? (
            <ul className="divide-y divide-line text-sm">
              {history.data.map((i) => (
                <li key={i.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="font-medium">{i.filename}</span>
                  <span className="text-muted">
                    {i.savedDays} campaign-days · {i.errorCount} skipped · {new Date(i.createdAt).toLocaleDateString("en-IN")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No files imported yet.</p>
          )}
        </Card>
      </div>
    </>
  );
}
