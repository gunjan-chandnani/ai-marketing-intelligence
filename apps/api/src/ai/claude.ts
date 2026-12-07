/** The only code that talks to the Claude API. */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { config } from "../config.ts";

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

/** Token counts are kept even when a call produces nothing usable, because it is still billed. */
export class AiError extends Error {
  constructor(
    message: string,
    public usage?: Usage,
  ) {
    super(message);
  }
}

export interface GenerateRequest<T> {
  system: string;
  data: unknown;
  schema: z.ZodType<T>;
  /** Why a previous attempt was rejected, for the single retry. */
  feedback?: string[];
}

export interface Generator {
  generate<T>(request: GenerateRequest<T>): Promise<{ output: T; usage: Usage }>;
}

/** USD per million tokens, used for the budget cap. Unknown models are priced high on purpose. */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.5, output: 2.5 },
};

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICES[model] ?? { input: 8, output: 40 };
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

export function claudeGenerator(client = new Anthropic({ timeout: 180_000 })): Generator {
  return {
    async generate({ system, data, schema, feedback }) {
      const started = Date.now();
      const retry = feedback?.length
        ? `\n\nA previous attempt was rejected for these reasons. Correct them:\n- ${feedback.join("\n- ")}`
        : "";
      // Streaming avoids HTTP timeouts on long answers.
      const stream = client.beta.messages.stream({
        model: config.CLAUDE_MODEL,
        max_tokens: 32_000,
        system,
        messages: [{ role: "user", content: `<data>\n${JSON.stringify(data)}\n</data>${retry}` }],
        output_config: { effort: config.CLAUDE_EFFORT, format: betaZodOutputFormat(schema) },
        // If safety checks decline a request, the API retries it on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      const usageOf = (message: Anthropic.Beta.BetaMessage): Usage => ({
        model: message.model,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        latencyMs: Date.now() - started,
      });
      const failure = (message: Anthropic.Beta.BetaMessage) =>
        message.stop_reason === "refusal"
          ? "Claude declined this request"
          : message.stop_reason === "max_tokens"
            ? "Claude's answer was cut off"
            : null;

      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await stream.finalMessage();
      } catch (error) {
        if (error instanceof Anthropic.APIError) throw error;
        // The SDK also parses the answer, and throws if it is cut off or malformed.
        const partial = stream.currentMessage;
        throw new AiError(
          (partial && failure(partial)) ?? "Claude returned an unreadable answer",
          partial && usageOf(partial),
        );
      }

      const usage = usageOf(response);
      const failed = failure(response);
      if (failed) throw new AiError(failed, usage);

      const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new AiError("Claude returned an unreadable answer", usage);
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) throw new AiError("Claude returned an unexpected format", usage);
      return { output: parsed.data, usage };
    },
  };
}
