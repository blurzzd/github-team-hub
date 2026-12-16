import {
  ExchangeOAuthRequestSchema,
  StartOAuthRequestSchema,
  UpdateProfileSchema,
} from "@gth/types";
import { Hono } from "hono";
import type { AppBindings } from "../env.js";
import {
  encryptSecret,
  generateSecureToken,
  signJwt,
  verifyPkceS256,
} from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { exchangeGitHubOAuthCode, GitHubClient } from "../lib/github.js";
import { getSupabaseAdmin, recordAuditLog } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { syncUserRepositories } from "./github.js";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MINIMAL_GITHUB_SCOPES = "read:user user:email repo";

export const authRoutes = new Hono<AppBindings>();

function isAllowedDesktopRedirect(redirectUri: string, allowlistRaw?: string): boolean {
  const allowlist = (
    allowlistRaw ?? "http://127.0.0.1,http://localhost,github-team-hub://"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return allowlist.some((prefix) => redirectUri.startsWith(prefix));
}

/**
 * POST /api/auth/github/start
 * Creates a cryptographically random OAuth state bound to the client's PKCE challenge.
 */
authRoutes.post(
  "/github/start",
  rateLimit({ keyPrefix: "oauth-start", maxRequests: 20, windowSeconds: 60 }),
  async (c) => {
    const body = StartOAuthRequestSchema.parse(await c.req.json());

    if (!isAllowedDesktopRedirect(body.redirect_uri, c.env.DESKTOP_REDIRECT_ALLOWLIST)) {
      throw new ApiError(400, "INVALID_REDIRECT_URI", "Redirect URI is not in the allowlist");
    }

    const state = generateSecureToken(24);
    const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS).toISOString();
    const supabase = getSupabaseAdmin(c.env);

    const { error } = await supabase.from("oauth_states").insert({
      state,
      code_challenge: body.code_challenge,
      code_challenge_method: body.code_challenge_method,
      redirect_uri: body.redirect_uri,
      expires_at: expiresAt,
    });

    if (error) {
      throw new ApiError(500, "OAUTH_STATE_ERROR", "Failed to persist OAuth state");
    }

    const authorizeUrl = new URL("https://github.com/login/oauth/authorize");
    authorizeUrl.searchParams.set("client_id", c.env.GITHUB_CLIENT_ID);
    authorizeUrl.searchParams.set("redirect_uri", c.env.GITHUB_OAUTH_REDIRECT_URI);
    authorizeUrl.searchParams.set("scope", MINIMAL_GITHUB_SCOPES);
    authorizeUrl.searchParams.set("state", state);

    return c.json({
      authorize_url: authorizeUrl.toString(),
      state,
      expires_at: expiresAt,
    });
  }
);

/**
 * GET /api/auth/github/callback
 * GitHub redirects here; validates state exists and forwards code+state to the desktop loopback/deep-link URI.
 */
authRoutes.get("/github/callback", async (c) => {
  const code = c.req.query("code");
  const state = c.req.query("state");
  const oauthError = c.req.query("error");

  if (!state) {
    throw new ApiError(400, "MISSING_STATE", "Missing OAuth state parameter");
  }

  const supabase = getSupabaseAdmin(c.env);
  const { data: stateRow } = await supabase
    .from("oauth_states")
    .select("*")
    .eq("state", state)
    .is("consumed_at", null)
    .maybeSingle();

  if (!stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) {
    throw new ApiError(400, "INVALID_STATE", "OAuth state is invalid or expired");
  }

  const target = new URL(stateRow.redirect_uri);
  if (oauthError) {
    target.searchParams.set("error", oauthError);
  } else if (code) {
    target.searchParams.set("code", code);
    target.searchParams.set("state", state);
  } else {
    target.searchParams.set("error", "missing_code");
  }

  return c.redirect(target.toString(), 302);
});

/**
 * POST /api/auth/github/exchange
 * Verifies PKCE S256 verifier & one-time state, exchanges GitHub code server-side,
 * upserts profile & encrypted GitHub token, imports repositories, and returns signed session JWTs.
 */
authRoutes.post(
  "/github/exchange",
  rateLimit({ keyPrefix: "oauth-exchange", maxRequests: 15, windowSeconds: 60 }),
  async (c) => {
    const body = ExchangeOAuthRequestSchema.parse(await c.req.json());
    const supabase = getSupabaseAdmin(c.env);

    const { data: stateRow } = await supabase
      .from("oauth_states")
      .select("*")
      .eq("state", body.state)
      .is("consumed_at", null)
      .maybeSingle();

    if (!stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) {
      throw new ApiError(400, "INVALID_STATE", "OAuth state is invalid, expired, or already used");
    }

    const pkceValid = await verifyPkceS256(body.code_verifier, stateRow.code_challenge);
    if (!pkceValid) {
      throw new ApiError(400, "PKCE_VERIFICATION_FAILED", "Invalid PKCE code_verifier");
    }

    // Mark state consumed immediately to prevent replay attacks
    await supabase
      .from("oauth_states")
      .update({ consumed_at: new Date().toISOString() })
      .eq("state", body.state);

    const tokenRes = await exchangeGitHubOAuthCode({
      clientId: c.env.GITHUB_CLIENT_ID,
      clientSecret: c.env.GITHUB_CLIENT_SECRET,
      code: body.code,
      redirectUri: c.env.GITHUB_OAUTH_REDIRECT_URI,
    });

    const gh = new GitHubClient(tokenRes.access_token);
    const ghUser = await gh.getAuthenticatedUser();

    // Upsert developer profile in Supabase
    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .upsert(
        {
          github_id: ghUser.id,
          username: ghUser.login,
          display_name: ghUser.name ?? ghUser.login,
          email: ghUser.email,
          avatar_url: ghUser.avatar_url,
          bio: ghUser.bio,
          location: ghUser.location,
          company: ghUser.company,
          last_active_at: new Date().toISOString(),
        },
        { onConflict: "github_id" }
      )
      .select("*")
      .single();

    if (profileErr || !profile) {
      throw new ApiError(500, "PROFILE_UPSERT_FAILED", "Failed to save developer profile");
    }

    // Encrypt GitHub access token with AES-256-GCM before persisting
    const encrypted = await encryptSecret(tokenRes.access_token, c.env.TOKEN_ENCRYPTION_KEY);
    const scopes = tokenRes.scope
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    await supabase.from("github_accounts").upsert(
      {
        user_id: profile.id,
        github_user_id: ghUser.id,
        username: ghUser.login,
        avatar_url: ghUser.avatar_url,
        encrypted_access_token: encrypted.ciphertext,
        token_iv: encrypted.iv,
        scopes,
        is_primary: true,
        last_synced_at: new Date().toISOString(),
      },
      { onConflict: "user_id,github_user_id" }
    );

    // Trigger initial repository import in background via waitUntil
    c.executionCtx.waitUntil(
      syncUserRepositories(supabase, profile.id, tokenRes.access_token).catch((err) => {
        console.error(
          JSON.stringify({
            level: "error",
            event: "initial_repo_sync_failed",
            userId: profile.id,
            message: err instanceof Error ? err.message : String(err),
          })
        );
      })
    );

    await recordAuditLog(supabase, {
      actorId: profile.id,
      action: "auth.github.signin",
      targetType: "profile",
      targetId: profile.id,
      ipAddress: c.req.header("CF-Connecting-IP") ?? null,
      userAgent: c.req.header("User-Agent") ?? null,
      metadata: { github_username: ghUser.login, scopes },
    });

    const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
    const accessToken = await signJwt(
      { sub: profile.id, type: "session", username: profile.username },
      c.env.SESSION_JWT_SECRET,
      SESSION_TTL_SECONDS
    );
    const supabaseAccessToken = await signJwt(
      { sub: profile.id, role: "authenticated", aud: "authenticated" },
      c.env.SUPABASE_JWT_SECRET,
      SESSION_TTL_SECONDS
    );

    return c.json({
      access_token: accessToken,
      supabase_access_token: supabaseAccessToken,
      expires_at: expiresAt,
      user: profile,
    });
  }
);

/**
 * GET /api/auth/me
 */
authRoutes.get("/me", requireAuth, async (c) => {
  const userId = c.get("userId");
  const supabase = getSupabaseAdmin(c.env);

  const [{ data: profile }, { data: accounts }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).single(),
    supabase
      .from("github_accounts")
      .select("id, user_id, github_user_id, username, avatar_url, scopes, is_primary, connected_at, last_synced_at")
      .eq("user_id", userId),
  ]);

  if (!profile) {
    throw new ApiError(404, "PROFILE_NOT_FOUND", "User profile not found");
  }

  return c.json({
    user: profile,
    github_accounts: accounts ?? [],
  });
});

/**
 * PATCH /api/auth/profile
 */
authRoutes.patch("/profile", requireAuth, async (c) => {
  const userId = c.get("userId");
  const body = UpdateProfileSchema.parse(await c.req.json());
  const supabase = getSupabaseAdmin(c.env);

  const { data: updated, error } = await supabase
    .from("profiles")
    .update(body)
    .eq("id", userId)
    .select("*")
    .single();

  if (error || !updated) {
    throw new ApiError(500, "PROFILE_UPDATE_FAILED", "Could not update profile");
  }

  return c.json({ user: updated });
});

/**
 * DELETE /api/auth/github/accounts/:accountId
 */
authRoutes.delete("/github/accounts/:accountId", requireAuth, async (c) => {
  const userId = c.get("userId");
  const accountId = c.req.param("accountId");
  const supabase = getSupabaseAdmin(c.env);

  const { error } = await supabase
    .from("github_accounts")
    .delete()
    .eq("id", accountId)
    .eq("user_id", userId);

  if (error) {
    throw new ApiError(500, "DISCONNECT_FAILED", "Could not disconnect GitHub account");
  }

  await recordAuditLog(supabase, {
    actorId: userId,
    action: "auth.github.disconnect",
    targetType: "github_account",
    targetId: accountId,
  });

  return c.json({ ok: true });
});

/**
 * POST /api/auth/logout
 */
authRoutes.post("/logout", requireAuth, async (c) => {
  const userId = c.get("userId");
  const supabase = getSupabaseAdmin(c.env);

  await recordAuditLog(supabase, {
    actorId: userId,
    action: "auth.logout",
    targetType: "profile",
    targetId: userId,
  });

  return c.json({ ok: true });
});
