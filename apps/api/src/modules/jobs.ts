/** Starting and watching background AI jobs. */
import { Router, type Response } from "express";
import { z } from "zod";
import { rangeSchema, type Job as JobDto, type JobType } from "@ami/shared";
import { Job } from "../db/models.ts";
import { ApiError, notFound, objectId, parse } from "../lib/http.ts";

export const jobsRouter = Router({ mergeParams: true });

async function queue(res: Response, type: JobType, payload: unknown) {
  try {
    const job = await Job.create({ orgId: res.locals.auth.orgId, clientId: res.locals.client._id, type, payload });
    res.status(202).json({ jobId: job.id });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ApiError(409, "ALREADY_RUNNING", "This is already running for this client");
    }
    throw error;
  }
}

jobsRouter.post("/advisor/runs", (req, res) => queue(res, "advisor", parse(rangeSchema, req.body ?? {})));
jobsRouter.post("/personas/runs", (_req, res) => queue(res, "personas", {}));
jobsRouter.post("/reports/runs", (req, res) => queue(res, "report", parse(rangeSchema, req.body ?? {})));

const toJob = (job: { _id: unknown; type: string; status: string; error?: string | null; result?: unknown }): JobDto => ({
  id: String(job._id),
  type: job.type as JobType,
  status: job.status as JobDto["status"],
  error: job.error ?? undefined,
  result: job.result as JobDto["result"],
});

/** The newest job of a type, so a page can pick up one that is still running after a reload. */
jobsRouter.get("/jobs", async (req, res) => {
  const { type } = parse(z.object({ type: z.enum(["advisor", "personas", "report"]) }), req.query);
  const job = await Job.findOne({ clientId: res.locals.client._id, type }).sort({ createdAt: -1 }).lean();
  res.json(job ? toJob(job) : null);
});

jobsRouter.get("/jobs/:id", async (req, res) => {
  const job = await Job.findOne({ _id: objectId(req.params.id), clientId: res.locals.client._id }).lean();
  if (!job) throw notFound();
  res.json(toJob(job));
});
