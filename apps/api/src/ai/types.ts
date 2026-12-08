/**
 * The contract between the product and any AI vendor. Nothing outside `ai/providers`
 * may know which vendor is in use.
 */
import type { z } from "zod";

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

/**
 * The only error a provider may throw. The message is shown to users, so it must never
 * carry keys or raw vendor responses. `usage` is set when the vendor processed the request.
 */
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
  /** Returns output already validated against the schema. */
  generate<T>(request: GenerateRequest<T>): Promise<{ output: T; usage: Usage }>;
}

export interface Provider extends Generator {
  /** Product name shown in the interface, e.g. "Gemini". */
  name: string;
  model: string;
}

/** The user message every provider sends: data is fenced off from instructions. */
export function userMessage({ data, feedback }: Pick<GenerateRequest<unknown>, "data" | "feedback">): string {
  const retry = feedback?.length
    ? `\n\nA previous attempt was rejected for these reasons. Correct them:\n- ${feedback.join("\n- ")}`
    : "";
  return `<data>\n${JSON.stringify(data)}\n</data>${retry}`;
}
