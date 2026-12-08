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
    /** Which AI vendor writes advice, personas and reports. "none" turns AI off. */
    AI_PROVIDER: z.enum(["gemini", "none"]).default("gemini"),
    GEMINI_API_KEY: z.string().optional(),
    AI_MODEL: z.string().default("gemini-3.5-flash-lite"),
    AI_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
    /**
     * "sample": only sample clients' data is sent to the vendor. "all": real clients too.
     * Free tiers may use submitted data for training, so "sample" is the default.
     */
    AI_CLIENT_DATA: z.enum(["sample", "all"]).default("sample"),
    /** Requests per agency per month, retries included. */
    AI_MONTHLY_REQUEST_LIMIT: z.coerce.number().int().min(0).default(200),
  })
  .parse(process.env);

const production = env.NODE_ENV === "production";
if (production && (env.SESSION_SECRET.startsWith("dev-only") || env.SESSION_SECRET.length < 32)) {
  throw new Error("Set SESSION_SECRET to a random string of at least 32 characters");
}

export const config = { ...env, production, test: env.NODE_ENV === "test" };
