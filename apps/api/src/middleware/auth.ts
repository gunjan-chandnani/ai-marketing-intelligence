import type { RequestHandler } from "express";
import { Client, type ClientDoc } from "../db/models.ts";
import { ApiError, notFound, objectId } from "../lib/http.ts";

declare module "express-session" {
  interface SessionData {
    userId: string;
    orgId: string;
    readOnly: boolean;
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      auth: { userId: string; orgId: string; readOnly: boolean };
      client: ClientDoc;
    }
  }
}

export const requireAuth: RequestHandler = (req, res, next) => {
  const { userId, orgId, readOnly } = req.session;
  if (!userId || !orgId) throw new ApiError(401, "NOT_SIGNED_IN", "Please sign in");
  if (readOnly && req.method !== "GET") {
    throw new ApiError(403, "DEMO_READ_ONLY", "The demo is read-only. Create a free account to make changes.");
  }
  res.locals.auth = { userId, orgId, readOnly: Boolean(readOnly) };
  next();
};

/** The single tenancy gate: a client is visible only to the organisation that owns it. */
export const requireClient: RequestHandler = async (req, res, next) => {
  const client = await Client.findOne({
    _id: objectId(req.params.clientId),
    orgId: res.locals.auth.orgId,
    status: "active",
  }).lean();
  if (!client) throw notFound();
  res.locals.client = client as unknown as ClientDoc;
  next();
};
