import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Job, JobType } from "@ami/shared";
import { api } from "../lib/api";
import { ErrorNote } from "./ui";

const PATHS: Record<JobType, string> = { advisor: "advisor", personas: "personas", report: "reports" };
const isOpen = (job?: Job | null) => job?.status === "queued" || job?.status === "running";

/**
 * Starts a background AI job and follows it. A job still running from before a page reload
 * is picked up again. `refresh` lists the query keys to reload when it succeeds.
 */
export function useJob(clientId: string, type: JobType, refresh: string[]) {
  const queryClient = useQueryClient();
  const [jobId, setJobId] = useState<string | null>(null);
  const base = `/clients/${clientId}`;

  const latest = useQuery({
    queryKey: ["latest-job", clientId, type],
    queryFn: () => api.get<Job | null>(`${base}/jobs?type=${type}`),
    staleTime: 0,
    gcTime: 0,
  });
  if (!jobId && isOpen(latest.data)) setJobId(latest.data!.id);

  const start = useMutation({
    mutationFn: (body: object = {}) => api.post<{ jobId: string }>(`${base}/${PATHS[type]}/runs`, body),
    onSuccess: (result) => setJobId(result.jobId),
  });
  const job = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => api.get<Job>(`${base}/jobs/${jobId}`),
    enabled: Boolean(jobId),
    refetchInterval: (q) => (q.state.data && !isOpen(q.state.data) ? false : 1500),
  });
  const status = job.data?.status;

  useEffect(() => {
    if (status !== "succeeded") return;
    for (const key of [...refresh, "client", "clients"]) void queryClient.invalidateQueries({ queryKey: [key] });
    // `refresh` is a new array on every render; only a status change should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, queryClient]);

  return {
    start: (body?: object) => start.mutate(body ?? {}),
    running: start.isPending || (Boolean(jobId) && !job.error && status !== "succeeded" && status !== "failed"),
    result: job.data?.result,
    error: start.error ?? job.error ?? (status === "failed" ? job.data?.error : null),
  };
}

/** Progress, failure and outcome of a job, shown the same way on every page. */
export function JobStatus({
  job,
  working,
  children,
}: {
  job: ReturnType<typeof useJob>;
  working: string;
  children?: (result: NonNullable<Job["result"]>) => ReactNode;
}) {
  return (
    <div className="space-y-3 empty:hidden [&:not(:empty)]:mb-4">
      <ErrorNote error={job.error} />
      {job.running && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2.5 text-sm">
          <Loader2 className="size-4 shrink-0 animate-spin text-accent" aria-hidden />
          {working}
        </p>
      )}
      {!job.running && job.result && (
        <div role="status" className="flex gap-2 rounded-lg bg-good-soft px-3 py-2.5 text-sm">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
          <div>
            {children?.(job.result)}
            {job.result.dataGaps.map((gap) => (
              <p key={gap} className="text-muted">
                {gap}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
