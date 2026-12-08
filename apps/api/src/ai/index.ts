/**
 * Chooses the AI provider from the environment. To add a vendor: write one file in
 * `providers/` that returns a `Provider`, add it here, and add its name to `AI_PROVIDER`.
 */
import { config } from "../config.ts";
import { geminiProvider } from "./providers/gemini.ts";
import type { Provider } from "./types.ts";

const PROVIDERS: Record<Exclude<typeof config.AI_PROVIDER, "none">, () => Provider | null> = {
  gemini: () =>
    config.GEMINI_API_KEY
      ? geminiProvider({ apiKey: config.GEMINI_API_KEY, model: config.AI_MODEL, effort: config.AI_EFFORT })
      : null,
};

/** null means no AI: the product then uses its rule-based text. */
export const createProvider = (): Provider | null =>
  config.AI_PROVIDER === "none" ? null : PROVIDERS[config.AI_PROVIDER]();
