import type { ZodType } from "zod";

// Thrown by routes. The app error handler turns this into the one error shape.
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new HttpError(400, issue?.message ?? "Invalid input");
  }
  return parsed.data;
}

// JSON numbers cannot hold every BIGINT. Money leaves the API as decimal strings.
export function money(amount: bigint): string {
  return amount.toString();
}

export function asBigint(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  throw new HttpError(500, "Bad amount from the database");
}

export function asDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") return new Date(value);
  throw new HttpError(500, "Bad timestamp from the database");
}
