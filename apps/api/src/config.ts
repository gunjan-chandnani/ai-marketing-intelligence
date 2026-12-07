import { z } from "zod";

const env = z
  .object({
    NODE_ENV: z.string().default("development"),
    PORT: z.coerce.number().default(4000),
    MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/ami_dev"),
    SESSION_SECRET: z.string().default("dev-only-secret-change-me-in-production"),
    APP_ORIGIN: z.string().default("http://localhost:5173"),
    /** Proxies in front of the API, so rate limits see the visitor's address (Vercel + Render = 2). */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
    ANTHROPIC_API_KEY: z.string().optional(),
    CLAUDE_MODEL: z.string().default("claude-opus-5-5"),
    CLAUDE_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
    AI_MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(5),
  })
  .parse(process.env);

const production = env.NODE_ENV === "production";
if (production && (env.SESSION_SECRET.startsWith("dev-only") || env.SESSION_SECRET.length < 32)) {
  throw new Error("Set SESSION_SECRET to a random string of at least 32 characters");
}

export const config = { ...env, production, test: env.NODE_ENV === "test" };
