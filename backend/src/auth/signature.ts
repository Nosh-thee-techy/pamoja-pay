// CIP-8 check. Mesh confirms the signature and, when the address is passed,
// that the key belongs to that address. A mismatch is a failed login, not a
// new account.

export async function meshCheckSignature(
  message: string,
  signature: { key: string; signature: string },
  address: string,
): Promise<boolean> {
  const { checkSignature } = await import("@meshsdk/core");
  return checkSignature(message, signature, address);
}

export async function paymentKeyHash(address: string): Promise<string> {
  const { resolvePaymentKeyHash } = await import("@meshsdk/core");
  return resolvePaymentKeyHash(address);
}
