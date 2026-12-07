import { isValidObjectId } from "mongoose";
import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown[] = [],
  ) {
    super(message);
  }
}

export const notFound = () => new ApiError(404, "NOT_FOUND", "Not found");

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    const first = details[0];
    throw new ApiError(
      400,
      "VALIDATION_FAILED",
      first ? `${first.path ? `${first.path}: ` : ""}${first.message}` : "Invalid input",
      details,
    );
  }
  return result.data;
}

export function objectId(value: unknown): string {
  if (typeof value !== "string" || !isValidObjectId(value)) throw notFound();
  return value;
}
