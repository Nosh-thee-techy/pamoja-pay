import { createHmac, timingSafeEqual } from "node:crypto";

// Session lifetime. Short on purpose: a stolen cookie should die quickly.
export const SESSION_SECONDS = 15 * 60;

export type SessionClaims = {
  sub: string;
  address: string;
  exp: number;
};

function encode(value: object | string): string {
  const json = typeof value === "string" ? value : JSON.stringify(value);
  return Buffer.from(json).toString("base64url");
}

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function issueJwt(claims: Omit<SessionClaims, "exp">, secret: string, now: Date): string {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({ ...claims, exp: Math.floor(now.getTime() / 1000) + SESSION_SECONDS });
  const data = `${header}.${body}`;
  return `${data}.${sign(data, secret)}`;
}

export function readJwt(token: string, secret: string, now: Date): SessionClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  if (!header || !body || !signature) return null;
  const expected = sign(`${header}.${body}`, secret);
  const given = Buffer.from(signature);
  const want = Buffer.from(expected);
  // Different lengths throw in timingSafeEqual. A forged token must just fail.
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionClaims;
    if (typeof parsed.sub !== "string" || typeof parsed.address !== "string") return null;
    if (typeof parsed.exp !== "number" || parsed.exp * 1000 <= now.getTime()) return null;
    return parsed;
  } catch {
    return null;
  }
}
