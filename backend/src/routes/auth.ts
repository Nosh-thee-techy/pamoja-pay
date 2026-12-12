import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  clearSessionCookie,
  issueSession,
  keyHashFor,
  loginMessage,
  newNonce,
  requireUser,
} from "../auth/session.js";
import type { Db } from "../db/index.js";
import { HttpError, parseBody } from "../http.js";
import type { Runtime } from "../services/runtime.js";
import type { UserRole } from "../types/rows.js";

const FIVE_MINUTES = 5 * 60 * 1000;

const nonceBody = z
  .object({
    address: z.string().min(1).max(200),
  })
  .strict();

const verifyBody = z
  .object({
    address: z.string().min(1).max(200),
    signature: z.string().min(1).max(4000),
    key: z.string().min(1).max(4000),
    display_name: z.string().min(1).max(80).optional(),
    role: z.enum(["earner", "business"]).optional(),
  })
  .strict();

type NonceRow = {
  nonce: string;
  expires_at: Date | string;
  used_at: Date | string | null;
};

export function registerAuth(app: FastifyInstance, db: Db, runtime: Runtime) {
  const limit = {
    config: { rateLimit: { max: runtime.authRateMax, timeWindow: "1 minute" } },
  };

  app.post("/auth/nonce", limit, async (request) => {
    const body = parseBody(nonceBody, request.body);
    // A payment address is required before we store a challenge for it.
    await keyHashFor(body.address);
    const nonce = newNonce();
    const expires = new Date(runtime.now().getTime() + FIVE_MINUTES);
    await db.query(
      "INSERT INTO auth_nonces (address, nonce, expires_at) VALUES ($1, $2, $3)",
      [body.address, nonce, expires.toISOString()],
    );
    return { message: loginMessage(body.address, nonce) };
  });

  app.post("/auth/verify", limit, async (request, reply) => {
    const body = parseBody(verifyBody, request.body);
    const found = await db.query<NonceRow>(
      `SELECT nonce, expires_at, used_at FROM auth_nonces
       WHERE address = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [body.address],
    );
    const row = found.rows[0];
    if (!row) throw new HttpError(401, "No sign-in challenge for that address");
    if (row.used_at) throw new HttpError(401, "Nonce already used");
    if (new Date(row.expires_at).getTime() <= runtime.now().getTime()) {
      throw new HttpError(401, "Nonce expired");
    }
    const message = loginMessage(body.address, row.nonce);
    // Wrong key and address mismatch both fail here. Mesh checks the key
    // against the address, so a signature from another wallet cannot sign in.
    const ok = await runtime.checkSignature(message, { key: body.key, signature: body.signature }, body.address);
    if (!ok) throw new HttpError(401, "Signature rejected");

    // Single use. A second request loses the race and gets no row back.
    const spent = await db.query(
      `UPDATE auth_nonces SET used_at = $3
       WHERE address = $1 AND nonce = $2 AND used_at IS NULL
       RETURNING nonce`,
      [body.address, row.nonce, runtime.now().toISOString()],
    );
    if (spent.rows.length === 0) throw new HttpError(401, "Nonce already used");

    const user = await upsertUser(db, body.address, body.display_name ?? null, body.role ?? "earner");
    await issueSession(reply, runtime, user);
    return publicUser(user);
  });

  app.get("/me", { preHandler: requireUser(db, runtime) }, async (request) => {
    return publicUser(request.user!);
  });

  app.post("/auth/logout", async (_request, reply) => {
    clearSessionCookie(reply);
    return { status: "ok" };
  });
}

function publicUser(user: {
  id: string;
  address: string;
  role: UserRole;
  displayName: string | null;
  phone: string | null;
}) {
  return {
    id: user.id,
    address: user.address,
    role: user.role,
    display_name: user.displayName,
    phone: user.phone,
  };
}

async function upsertUser(
  db: Db,
  address: string,
  displayName: string | null,
  role: UserRole,
) {
  const hash = await keyHashFor(address);
  const id = randomUUID();
  // First login creates the account. A later login must not change role or
  // replace the key hash: the body is not allowed to escalate the account.
  await db.query(
    `INSERT INTO users (id, address, key_hash, display_name, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (address) DO NOTHING`,
    [id, address, hash, displayName, role],
  );
  const result = await db.query<{
    id: string;
    address: string;
    role: UserRole;
    display_name: string | null;
    phone: string | null;
  }>("SELECT id, address, role, display_name, phone FROM users WHERE address = $1", [address]);
  const row = result.rows[0];
  if (!row) throw new HttpError(500, "Could not store the user");
  if (displayName && row.display_name === null) {
    await db.query("UPDATE users SET display_name = $2 WHERE id = $1 AND display_name IS NULL", [
      row.id,
      displayName,
    ]);
    row.display_name = displayName;
  }
  return {
    id: row.id,
    address: row.address,
    role: row.role,
    displayName: row.display_name,
    phone: row.phone,
  };
}
