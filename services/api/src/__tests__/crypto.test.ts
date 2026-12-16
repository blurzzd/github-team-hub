import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  generateSecureToken,
  sha256Base64Url,
  signJwt,
  toHex,
  verifyGitHubWebhookSignature,
  verifyJwt,
  verifyPkceS256,
} from "../lib/crypto.js";

describe("Worker Web Crypto utilities", () => {
  it("verifies valid PKCE S256 verifier and rejects tampered verifier", async () => {
    const verifier = generateSecureToken(32);
    const challenge = await sha256Base64Url(verifier);
    expect(await verifyPkceS256(verifier, challenge)).toBe(true);
    expect(await verifyPkceS256(`${verifier}x`, challenge)).toBe(false);
    expect(await verifyPkceS256("too-short", challenge)).toBe(false);
  });

  it("encrypts and decrypts GitHub access tokens with AES-256-GCM", async () => {
    const key = "super-secret-32-byte-encryption-key-material";
    const token = "gho_1234567890abcdef_secret_token";
    const encrypted = await encryptSecret(token, key);
    expect(encrypted.ciphertext).not.toContain("gho_");
    const decrypted = await decryptSecret(encrypted.ciphertext, encrypted.iv, key);
    expect(decrypted).toBe(token);
  });

  it("signs and verifies HS256 JWTs and rejects wrong secret or expired token", async () => {
    const secret = "test-jwt-secret-value";
    const token = await signJwt({ sub: "user-uuid-1", type: "session" }, secret, 3600);
    const payload = await verifyJwt(token, secret);
    expect(payload?.sub).toBe("user-uuid-1");
    expect(await verifyJwt(token, "wrong-secret")).toBeNull();

    const expired = await signJwt({ sub: "user-uuid-1", type: "session" }, secret, -10);
    expect(await verifyJwt(expired, secret)).toBeNull();
  });

  it("verifies GitHub X-Hub-Signature-256 webhook signatures", async () => {
    const secret = "whsec_test_secret";
    const body = JSON.stringify({ action: "opened", repository: { id: 42 } });
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
    const signature = `sha256=${toHex(new Uint8Array(mac))}`;

    expect(await verifyGitHubWebhookSignature(body, signature, secret)).toBe(true);
    expect(await verifyGitHubWebhookSignature(body, "sha256=deadbeef", secret)).toBe(false);
    expect(await verifyGitHubWebhookSignature(body, undefined, secret)).toBe(false);
  });
});
