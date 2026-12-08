/** Google Gemini over its REST API (`generateContent`). */
import { z } from "zod";
import { AiError, userMessage, type Provider, type Usage } from "../types.ts";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 180_000;
/** Pauses before retrying a rate limit or server error. */
const RETRY_DELAYS_MS = [5_000, 20_000];

interface GeminiResponse {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  modelVersion?: string;
}

export interface GeminiOptions {
  apiKey: string;
  model: string;
  effort: "low" | "medium" | "high";
  fetch?: typeof globalThis.fetch;
  retryDelaysMs?: number[];
  timeoutMs?: number;
}

const timedOut = (error: unknown) => error instanceof Error && error.name === "TimeoutError";
const TIMEOUT_MESSAGE = "Gemini took too long to answer, so the request timed out. Try again later";

async function failureMessage(response: Response): Promise<string> {
  const body = await response.text().catch(() => "");
  if (response.status === 401 || body.includes("API_KEY_INVALID") || body.includes("API key not valid")) {
    return "The Gemini API key was rejected";
  }
  if (response.status === 403) return "The Gemini API key is not allowed to use this model";
  if (response.status === 404) return "The Gemini model was not found. Check AI_MODEL";
  if (response.status === 429) return "Gemini's usage limit was reached. Try again later";
  if (response.status === 503) return "Gemini is temporarily unavailable or overloaded. Try again in a few minutes";
  return "The Gemini API request failed. Try again shortly";
}

export function geminiProvider(options: GeminiOptions): Provider {
  const send = options.fetch ?? globalThis.fetch;
  const delays = options.retryDelaysMs ?? RETRY_DELAYS_MS;

  async function post(body: unknown): Promise<GeminiResponse> {
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await send(`${ENDPOINT}/${encodeURIComponent(options.model)}:generateContent`, {
          method: "POST",
          // The key goes in a header so it never appears in a URL or a log of URLs.
          headers: { "Content-Type": "application/json", "x-goog-api-key": options.apiKey },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
        });
      } catch (error) {
        // The underlying error is deliberately dropped: only fixed text reaches users and logs.
        throw new AiError(timedOut(error) ? TIMEOUT_MESSAGE : "Could not reach the Gemini API. Check the connection and try again");
      }
      if (response.ok) {
        // The time limit also covers reading the answer, which can run out after the headers arrive.
        return (await response.json().catch((error: unknown) => {
          throw new AiError(timedOut(error) ? TIMEOUT_MESSAGE : "Gemini returned an unreadable answer");
        })) as GeminiResponse;
      }
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= delays.length) throw new AiError(await failureMessage(response));
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }

  return {
    name: "Gemini",
    model: options.model,

    async generate({ system, data, schema, feedback }) {
      const started = Date.now();
      const jsonSchema: Record<string, unknown> = { ...z.toJSONSchema(schema) };
      delete jsonSchema.$schema; // not among the keywords Gemini accepts

      const response = await post({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: userMessage({ data, feedback }) }] }],
        generationConfig: {
          responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: jsonSchema } },
          thinkingConfig: { thinkingLevel: options.effort.toUpperCase() },
          maxOutputTokens: 32_000,
        },
        // Ask Google not to keep this request in the project's logs.
        store: false,
      });

      const meta = response.usageMetadata ?? {};
      const usage: Usage = {
        model: response.modelVersion ?? options.model,
        inputTokens: meta.promptTokenCount ?? 0,
        outputTokens: (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0),
        latencyMs: Date.now() - started,
      };
      const candidate = response.candidates?.[0];
      if (response.promptFeedback?.blockReason || !candidate) throw new AiError("Gemini declined this request", usage);
      if (candidate.finishReason === "MAX_TOKENS") throw new AiError("Gemini's answer was cut off", usage);
      if (candidate.finishReason && candidate.finishReason !== "STOP") throw new AiError("Gemini declined this request", usage);

      const text = (candidate.content?.parts ?? []).map((p) => (p.thought ? "" : (p.text ?? ""))).join("");
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new AiError("Gemini returned an unreadable answer", usage);
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) throw new AiError("Gemini returned an unexpected format", usage);
      return { output: parsed.data, usage };
    },
  };
}
