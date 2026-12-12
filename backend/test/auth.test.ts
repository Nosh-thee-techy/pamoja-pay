import { afterAll, beforeAll, expect, test } from "vitest";
import { buildApp } from "../src/app.js";
import { migrate } from "../src/db/migrate.js";
import { createTestDb } from "./db.js";

const db = await createTestDb();
const now = new Date("2026-06-15T12:00:00.000Z");
const app = buildApp({
  db,
  logger: false,
  runtime: { now: () => now, authRateMax: 100 },
});

beforeAll(async () => {
  await migrate(db);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await db.close();
});

async function wallet() {
  const { MeshWallet } = await import("@meshsdk/core");
  const words = MeshWallet.brew() as string[];
  const signer = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words } });
  await signer.init();
  const address = await signer.getChangeAddress();
  return { signer, address };
}

async function nonceFor(address: string) {
  const response = await app.inject({ method: "POST", url: "/auth/nonce", payload: { address } });
  expect(response.statusCode).toBe(200);
  return response.json().message as string;
}

function cookieOf(response: { headers: { "set-cookie"?: string | string[] } }) {
  const raw = response.headers["set-cookie"];
  const line = Array.isArray(raw) ? raw[0] : raw;
  return (line ?? "").split(";")[0] ?? "";
}

test("a signed challenge creates a session cookie and GET /me", async () => {
  const { signer, address } = await wallet();
  const message = await nonceFor(address);
  const signed = await signer.signData(message, address);
  const response = await app.inject({
    method: "POST",
    url: "/auth/verify",
    payload: { address, signature: signed.signature, key: signed.key, display_name: "Amina", role: "earner" },
  });
  expect(response.statusCode).toBe(200);
  const cookie = cookieOf(response);
  expect(cookie.startsWith("mshahara_session=")).toBe(true);
  expect(String(response.headers["set-cookie"])).toContain("HttpOnly");
  expect(String(response.headers["set-cookie"])).toContain("Secure");
  const me = await app.inject({ method: "GET", url: "/me", headers: { cookie } });
  expect(me.statusCode).toBe(200);
  expect(me.json()).toMatchObject({ address, display_name: "Amina", role: "earner" });
  const loggedOut = await app.inject({ method: "POST", url: "/auth/logout" });
  expect(String(loggedOut.headers["set-cookie"])).toContain("mshahara_session=;");
});

test("a signature from another key is rejected", async () => {
  const first = await wallet();
  const other = await wallet();
  const message = await nonceFor(first.address);
  const signed = await other.signer.signData(message, other.address);
  const response = await app.inject({
    method: "POST",
    url: "/auth/verify",
    payload: { address: first.address, signature: signed.signature, key: signed.key },
  });
  expect(response.statusCode).toBe(401);
  expect(response.json().error.message).toBe("Signature rejected");
});

test("a valid signature posted for a different address is rejected", async () => {
  const owner = await wallet();
  const other = await wallet();
  const message = await nonceFor(owner.address);
  const signed = await owner.signer.signData(message, owner.address);
  const response = await app.inject({
    method: "POST",
    url: "/auth/verify",
    payload: { address: other.address, signature: signed.signature, key: signed.key },
  });
  expect(response.statusCode).toBe(401);
});

test("an expired nonce cannot be used", async () => {
  const { address } = await wallet();
  const message = await nonceFor(address);
  const nonce = message.split("\n")[2];
  await db.query("UPDATE auth_nonces SET expires_at = $2 WHERE address = $1 AND nonce = $3", [
    address,
    "2020-01-01T00:00:00.000Z",
    nonce,
  ]);
  const response = await app.inject({
    method: "POST",
    url: "/auth/verify",
    payload: { address, signature: "00", key: "00" },
  });
  expect(response.statusCode).toBe(401);
  expect(response.json().error.message).toBe("Nonce expired");
});

test("a nonce cannot be used twice", async () => {
  const { signer, address } = await wallet();
  const message = await nonceFor(address);
  const signed = await signer.signData(message, address);
  const payload = { address, signature: signed.signature, key: signed.key };
  const first = await app.inject({ method: "POST", url: "/auth/verify", payload });
  expect(first.statusCode).toBe(200);
  const second = await app.inject({ method: "POST", url: "/auth/verify", payload });
  expect(second.statusCode).toBe(401);
  expect(second.json().error.message).toBe("Nonce already used");
});

test("a recovery phrase in the body is rejected and not stored", async () => {
  const phrase = "legal winner thank year wave sausage worth useful legal winner thank yellow";
  const response = await app.inject({
    method: "POST",
    url: "/auth/verify",
    payload: { address: "addr_test1qqqq", signature: "00", key: "00", mnemonic: phrase },
  });
  expect(response.statusCode).toBe(400);
  const stored = await db.query("SELECT id FROM users WHERE address = $1", ["addr_test1qqqq"]);
  expect(stored.rows).toEqual([]);
  expect(response.body).not.toContain(phrase);
});
