import { randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "../db/index.js";
import { HttpError } from "../http.js";
import type { UserRole } from "../types/rows.js";
import { readJwt, issueJwt, SESSION_SECONDS } from "./jwt.js";
import { paymentKeyHash } from "./signature.js";
import type { Runtime } from "../services/runtime.js";

export const SESSION_COOKIE = "mshahara_session";

export type SessionUser = {
  id: string;
  address: string;
  role: UserRole;
  displayName: string | null;
  phone: string | null;
};

declare module "fastify" {
  interface FastifyRequest {
    user?: SessionUser;
  }
}

export function loginMessage(address: string, nonce: string): string {
  return `Sign in to Mshahara\n${address}\n${nonce}`;
}

export function newNonce(): string {
  return randomBytes(32).toString("hex");
}

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

export async function loadUser(db: Db, id: string): Promise<SessionUser | null> {
  const result = await db.query<{
    id: string;
    address: string;
    role: UserRole;
    display_name: string | null;
    phone: string | null;
  }>("SELECT id, address, role, display_name, phone FROM users WHERE id = $1", [id]);
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    address: row.address,
    role: row.role,
    displayName: row.display_name,
    phone: row.phone,
  };
}

// Cookie missing, expired, or pointed at a deleted user: the route stops here.
export function requireUser(db: Db, runtime: Runtime) {
  return async (request: FastifyRequest) => {
    const token = request.cookies?.[SESSION_COOKIE];
    if (!token) throw new HttpError(401, "Sign in required");
    const claims = readJwt(token, runtime.jwtSecret, runtime.now());
    if (!claims) throw new HttpError(401, "Sign in required");
    const user = await loadUser(db, claims.sub);
    if (!user || user.address !== claims.address) throw new HttpError(401, "Sign in required");
    request.user = user;
  };
}

export function requireBusiness(db: Db, runtime: Runtime) {
  const signedIn = requireUser(db, runtime);
  return async (request: FastifyRequest) => {
    await signedIn(request);
    if (request.user?.role !== "business") {
      throw new HttpError(403, "Only a business account can do that");
    }
  };
}

export async function issueSession(
  reply: FastifyReply,
  runtime: Runtime,
  user: SessionUser,
): Promise<void> {
  const token = issueJwt({ sub: user.id, address: user.address }, runtime.jwtSecret, runtime.now());
  setSessionCookie(reply, token);
}

export async function keyHashFor(address: string): Promise<string> {
  try {
    return await paymentKeyHash(address);
  } catch {
    throw new HttpError(400, "Address is not a payment address");
  }
}
