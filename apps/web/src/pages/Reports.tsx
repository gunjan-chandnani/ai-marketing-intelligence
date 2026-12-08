import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Download, FileText, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { formatDate, type ReportSummary } from "@ami/shared";
import { useClient, useClientAi, useMe } from "../app/context";
import { useRange } from "../components/analytics-shared";
import { JobStatus, useJob } from "../components/jobs";
import { Button, Empty, ErrorNote, GeneratedBy, PageHeader, Skeleton } from "../components/ui";
import { api } from "../lib/api";

export function Reports() {
  const client = useClient();
  const { readOnly } = useMe();
  const ai = useClientAi();
  const { query, select } = useRange(client);
  const base = `/clients/${client.id}/reports`;
  const job = useJob(client.id, "report", ["reports"]);
  const reports = useQuery({ queryKey: ["reports", client.id], queryFn: () => api.get<ReportSummary[]>(base) });

  const button = !readOnly && (
    <Button busy={job.running} disabled={!client.latestDataDate} onClick={() => job.start(Object.fromEntries(new URLSearchParams(query)))}>
      <Sparkles className="size-4" aria-hidden />
      {job.running ? "Writing" : "Generate report"}
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Business intelligence reports"
        description={
          ai.name
            ? `Figures are calculated by the platform; ${ai.name} writes the commentary, and every paragraph cites its evidence.`
            : `${ai.why}, so the commentary comes from fixed rules.`
        }
        actions={
          !readOnly && (
            <>
              {select}
              {button}
            </>
          )
        }
      />
      <JobStatus job={job} working={ai.name ? `${ai.name} is writing the report. This can take a few minutes.` : "Building the report."}>
        {(result) => (
          <p>
            Report ready.{" "}
            <Link to={result.reportId!} className="font-medium text-accent underline">
              Open it
            </Link>
            {result.rejected > 0 && `. ${result.rejected} paragraph(s) were removed for lacking proper evidence.`}
          </p>
        )}
      </JobStatus>
      <ErrorNote error={reports.error} />
      {reports.isPending && <Skeleton className="h-24" />}
      {reports.data?.length === 0 && !job.running && (
        <Empty title="No reports yet" action={button}>
          <FileText className="mx-auto mb-2 size-6" aria-hidden />
          {client.latestDataDate ? "Choose a period and generate a report you can share as a PDF." : "Import campaign data first."}
        </Empty>
      )}
      <ul className="space-y-3">
        {reports.data?.map((report) => (
          <li key={report.id} className="flex items-center gap-2 rounded-xl border border-line bg-surface p-2 shadow-xs">
            <Link to={report.id} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 hover:bg-subtle">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                <FileText className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{report.title}</span>
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  Created {formatDate(report.createdAt.slice(0, 10))}
                  <GeneratedBy by={report.generatedBy} />
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
            </Link>
            <a
              href={`/api/v1${base}/${report.id}/pdf`}
              download
              className="rounded-lg p-2 text-muted hover:bg-subtle hover:text-ink"
              aria-label={`Download PDF: ${report.title}`}
            >
              <Download className="size-5" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
