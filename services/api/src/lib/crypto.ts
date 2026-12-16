/**
 * Cryptographic utilities built strictly on Web Crypto API (Cloudflare Workers compatible).
 * - Constant-time signature & hash comparisons
 * - PKCE S256 verification
 * - AES-256-GCM token encryption at rest
 * - HMAC-SHA256 JWT signing & verification (session + Supabase Realtime tokens)
 * - GitHub Webhook `X-Hub-Signature-256` verification
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(value));
  return toBase64Url(new Uint8Array(digest));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(value));
  return toHex(new Uint8Array(digest));
}

/**
 * Constant-time comparison of two equal-or-different-length strings using SHA-256 digests.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder.encode(a)),
    crypto.subtle.digest("SHA-256", textEncoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0 && a.length === b.length;
}

/**
 * Verifies a PKCE S256 code_verifier against a stored code_challenge.
 */
export async function verifyPkceS256(codeVerifier: string, expectedChallenge: string): Promise<boolean> {
  if (codeVerifier.length < 43 || codeVerifier.length > 128) return false;
  const computed = await sha256Base64Url(codeVerifier);
  return timingSafeEqualStrings(computed, expectedChallenge);
}

/**
 * Derives an AES-256-GCM CryptoKey from an env secret string.
 */
async function importAesKey(secret: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest("SHA-256", textEncoder.encode(secret));
  return crypto.subtle.importKey("raw", keyMaterial, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptSecret(
  plaintext: string,
  encryptionKey: string
): Promise<{ ciphertext: string; iv: string }> {
  const key = await importAesKey(encryptionKey);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    textEncoder.encode(plaintext)
  );
  return {
    ciphertext: toBase64Url(new Uint8Array(encrypted)),
    iv: toBase64Url(iv),
  };
}

export async function decryptSecret(
  ciphertext: string,
  iv: string,
  encryptionKey: string
): Promise<string> {
  const key = await importAesKey(encryptionKey);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(iv) },
    key,
    fromBase64Url(ciphertext)
  );
  return textDecoder.decode(decrypted);
}

/**
 * Signs an HS256 JWT token.
 */
export async function signJwt(
  payload: Record<string, unknown>,
  secret: string,
  expiresInSeconds: number
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(textEncoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = toBase64Url(
    textEncoder.encode(JSON.stringify({ ...payload, iat: now, exp: now + expiresInSeconds }))
  );
  const signingInput = `${header}.${body}`;

  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, textEncoder.encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

export interface VerifiedJwtPayload {
  sub: string;
  iat: number;
  exp: number;
  [key: string]: unknown;
}

/**
 * Verifies an HS256 JWT token and checks expiration.
 */
export async function verifyJwt(token: string, secret: string): Promise<VerifiedJwtPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts as [string, string, string];
  const signingInput = `${header}.${body}`;

  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expectedSigBytes = await crypto.subtle.sign("HMAC", key, textEncoder.encode(signingInput));
  const expectedSig = toBase64Url(new Uint8Array(expectedSigBytes));

  const valid = await timingSafeEqualStrings(sig, expectedSig);
  if (!valid) return null;

  try {
    const parsed = JSON.parse(textDecoder.decode(fromBase64Url(body))) as VerifiedJwtPayload;
    if (typeof parsed.sub !== "string" || typeof parsed.exp !== "number") return null;
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Verifies GitHub Webhook `X-Hub-Signature-256` header against raw request body.
 */
export async function verifyGitHubWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string
): Promise<boolean> {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, textEncoder.encode(rawBody));
  const expected = `sha256=${toHex(new Uint8Array(mac))}`;
  return timingSafeEqualStrings(signatureHeader, expected);
}
