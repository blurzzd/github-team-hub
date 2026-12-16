import { describe, expect, it } from "vitest";
import type { Env } from "../env.js";
import { createApp } from "../index.js";

const mockEnv: Env = {
  GITHUB_CLIENT_ID: "gh_client_test",
  GITHUB_CLIENT_SECRET: "gh_secret_test",
  GITHUB_WEBHOOK_SECRET: "whsec_test",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service_role_test",
  SUPABASE_JWT_SECRET: "sb_jwt_secret_test",
  SESSION_JWT_SECRET: "session_jwt_secret_test",
  TOKEN_ENCRYPTION_KEY: "token_enc_key_test",
  GITHUB_OAUTH_REDIRECT_URI: "http://127.0.0.1:8787/api/auth/github/callback",
  ALLOWED_ORIGINS: "http://localhost:1420,tauri://localhost",
  DESKTOP_REDIRECT_ALLOWLIST: "http://127.0.0.1,github-team-hub://",
};

describe("Cloudflare Worker API endpoints", () => {
  const app = createApp();

  it("GET /api/health returns 200 with security headers and CORS", async () => {
    const res = await app.request(
      "/api/health",
      { headers: { Origin: "http://localhost:1420" } },
      mockEnv
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; service: string };
    expect(json.status).toBe("ok");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:1420");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("rejects unauthenticated requests to protected routes with 401", async () => {
    const res = await app.request("/api/workspaces", {}, mockEnv);
    expect(res.status).toBe(401);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects OAuth start with disallowed redirect URI", async () => {
    const res = await app.request(
      "/api/auth/github/start",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code_challenge: "a".repeat(43),
          code_challenge_method: "S256",
          redirect_uri: "https://evil.example.com/steal",
        }),
      },
      mockEnv
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("INVALID_REDIRECT_URI");
  });

  it("rejects GitHub webhooks with invalid HMAC signature", async () => {
    const res = await app.request(
      "/api/webhooks/github",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-GitHub-Event": "push",
          "X-Hub-Signature-256": "sha256=invalid",
        },
        body: JSON.stringify({ ref: "refs/heads/main" }),
      },
      mockEnv
    );
    expect(res.status).toBe(401);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("INVALID_WEBHOOK_SIGNATURE");
  });
});
