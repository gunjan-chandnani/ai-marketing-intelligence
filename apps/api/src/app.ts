import MongoStore from "connect-mongo";
import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import session from "express-session";
import helmet from "helmet";
import mongoose from "mongoose";
import { config } from "./config.ts";
import { ApiError, notFound } from "./lib/http.ts";
import { requireAuth, requireClient } from "./middleware/auth.ts";
import { monthlyAiRequests } from "./modules/ai-task.ts";
import { analyticsRouter } from "./modules/analytics.ts";
import { authRouter } from "./modules/auth.ts";
import { clientRouter, clientsRouter } from "./modules/clients.ts";
import { advisorRouter } from "./modules/decisions.ts";
import { importsRouter } from "./modules/imports.ts";
import { jobsRouter } from "./modules/jobs.ts";
import { personasRouter } from "./modules/personas.ts";
import { reportsRouter } from "./modules/reports.ts";

export function createApp({ aiName }: { aiName: string | null }) {
  const app = express();
  if (config.production) app.set("trust proxy", config.TRUST_PROXY_HOPS);
  app.use(helmet());

  const api = express.Router();
  api.get("/health", (_req, res) => {
    res.json({ ok: mongoose.connection.readyState === 1 });
  });

  // Everything below is private to a session, so no browser or proxy may keep a copy.
  api.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Writes must be same-origin JSON. A cross-site form can send neither.
  api.use((req, _res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (origin && origin !== config.APP_ORIGIN) throw new ApiError(403, "BAD_ORIGIN", "Request origin not allowed");
    if (req.get("content-length") !== "0" && req.get("content-type") && !req.is("application/json")) {
      throw new ApiError(415, "JSON_ONLY", "Send JSON");
    }
    next();
  });
  api.use(express.json({ limit: "3mb" }));
  api.use(
    session({
      name: "ami.sid",
      secret: config.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      store: MongoStore.create({ client: mongoose.connection.getClient(), collectionName: "sessions" }),
      cookie: { httpOnly: true, sameSite: "lax", secure: config.production, maxAge: 7 * 86_400_000 },
    }),
  );

  api.use("/auth", authRouter(aiName));
  api.use(requireAuth);
  api.use(rateLimit({ windowMs: 60_000, limit: 300, skip: () => config.test }));
  api.get("/usage/ai", async (_req, res) => {
    res.json({ requests: await monthlyAiRequests(res.locals.auth.orgId), limit: config.AI_MONTHLY_REQUEST_LIMIT });
  });
  api.use("/clients", clientsRouter);

  const client = express.Router({ mergeParams: true });
  client.use(requireClient);
  client.use("/", clientRouter);
  client.use("/imports", importsRouter);
  client.use("/analytics", analyticsRouter);
  client.use("/", jobsRouter);
  client.use("/", advisorRouter);
  client.use("/personas", personasRouter);
  client.use("/reports", reportsRouter);
  api.use("/clients/:clientId", client);

  api.use(() => {
    throw notFound();
  });
  app.use("/api/v1", api);

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
      return;
    }
    if ((error as { code?: number }).code === 11000) {
      res.status(409).json({ error: { code: "CONFLICT", message: "That record already exists", details: [] } });
      return;
    }
    // Body parser errors carry their own 4xx status.
    const status = (error as { status?: number }).status;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: { code: "BAD_REQUEST", message: "The request could not be read", details: [] } });
      return;
    }
    console.error(error);
    res.status(500).json({ error: { code: "SERVER_ERROR", message: "Something went wrong", details: [] } });
  };
  app.use(onError);
  return app;
}
