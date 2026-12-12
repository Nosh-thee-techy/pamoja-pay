// The recovery words and the PIN never leave this browser. The server only
// receives a signature over a one-time message.

const DB_NAME = "mshahara";
const STORE = "vault";

type Vault = {
  id: "primary";
  salt: string;
  iv: string;
  ciphertext: string;
  recoveryConfirmed: boolean;
};

function bytesToB64(bytes: Uint8Array): string {
  let text = "";
  bytes.forEach((byte) => {
    text += String.fromCharCode(byte);
  });
  return btoa(text);
}

function b64ToBytes(value: string): Uint8Array {
  const text = atob(value);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes;
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readVault(): Promise<Vault | null> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE).objectStore(STORE).get("primary");
    request.onsuccess = () => resolve((request.result as Vault | undefined) ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function writeVault(vault: Vault): Promise<void> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE, "readwrite").objectStore(STORE).put(vault);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function keyFromPin(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 150_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function hasVault(): Promise<boolean> {
  return (await readVault()) !== null;
}

export async function recoveryDone(): Promise<boolean> {
  return (await readVault())?.recoveryConfirmed === true;
}

export async function createVault(pin: string): Promise<{ words: string[]; address: string }> {
  if (pin.length < 6) throw new Error("Use at least 6 characters.");
  const { MeshWallet } = await import("@meshsdk/core");
  const words = MeshWallet.brew() as string[];
  const signer = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words } });
  await signer.init();
  const address = await signer.getChangeAddress();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFromPin(pin, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify({ words })),
  );
  await writeVault({
    id: "primary",
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(new Uint8Array(ciphertext)),
    recoveryConfirmed: false,
  });
  return { words, address };
}

export async function openVault(pin: string): Promise<{ words: string[]; address: string }> {
  const vault = await readVault();
  if (!vault) throw new Error("There is no wallet on this browser yet.");
  try {
    const key = await keyFromPin(pin, b64ToBytes(vault.salt));
    const clear = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64ToBytes(vault.iv) as BufferSource },
      key,
      b64ToBytes(vault.ciphertext) as BufferSource,
    );
    const parsed = JSON.parse(new TextDecoder().decode(clear)) as { words: string[] };
    const { MeshWallet } = await import("@meshsdk/core");
    const signer = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: parsed.words } });
    await signer.init();
    return { words: parsed.words, address: await signer.getChangeAddress() };
  } catch {
    throw new Error("That PIN did not open the wallet.");
  }
}

export async function signWithWords(
  words: string[],
  nonceMessage: string,
): Promise<{ address: string; signature: string; key: string }> {
  const { MeshWallet } = await import("@meshsdk/core");
  const signer = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words } });
  await signer.init();
  const address = await signer.getChangeAddress();
  const signed = await signer.signData(nonceMessage, address);
  return { address, signature: signed.signature, key: signed.key };
}

export async function signInWithPin(
  pin: string,
  nonceMessage: string,
): Promise<{ address: string; signature: string; key: string }> {
  const vault = await readVault();
  if (!vault) throw new Error("There is no wallet on this browser yet.");
  const key = await keyFromPin(pin, b64ToBytes(vault.salt));
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64ToBytes(vault.iv) as BufferSource },
    key,
    b64ToBytes(vault.ciphertext) as BufferSource,
  );
  const parsed = JSON.parse(new TextDecoder().decode(clear)) as { words: string[] };
  const { MeshWallet } = await import("@meshsdk/core");
  const signer = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: parsed.words } });
  await signer.init();
  const address = await signer.getChangeAddress();
  const signed = await signer.signData(nonceMessage, address);
  return { address, signature: signed.signature, key: signed.key };
}

export async function markRecovery(): Promise<void> {
  const vault = await readVault();
  if (!vault) return;
  await writeVault({ ...vault, recoveryConfirmed: true });
}
