export function getPaystackSecret(): string {
  return (process.env.PAYSTACK_SECRET_KEY || "").trim();
}

export function getPaystackPublicKey(): string {
  return (process.env.PAYSTACK_PUBLIC_KEY || process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || "").trim();
}

export function validatePaystackEnvKeys(): { ok: boolean; error?: string } {
  const secret = getPaystackSecret();
  const publicKey = getPaystackPublicKey();

  if (!secret.startsWith("sk_test_") && !secret.startsWith("sk_live_")) {
    return { ok: false, error: "PAYSTACK_SECRET_KEY must start with sk_test_ or sk_live_" };
  }

  if (!publicKey.startsWith("pk_test_") && !publicKey.startsWith("pk_live_")) {
    return { ok: false, error: "PAYSTACK_PUBLIC_KEY (or NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY) must start with pk_test_ or pk_live_" };
  }

  const secretIsLive = secret.startsWith("sk_live_");
  const publicIsLive = publicKey.startsWith("pk_live_");
  if (secretIsLive !== publicIsLive) {
    return {
      ok: false,
      error: "Paystack key mode mismatch: secret key and public key must both be test keys or both be live keys",
    };
  }

  return { ok: true };
}
