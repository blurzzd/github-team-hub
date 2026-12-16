import type { Profile } from "@gth/types";

export interface Env {
  // Secrets (configured via `wrangler secret put` or `.dev.vars`)
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  GITHUB_WEBHOOK_SECRET: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_JWT_SECRET: string;
  SESSION_JWT_SECRET: string;
  TOKEN_ENCRYPTION_KEY: string;

  // Vars
  GITHUB_OAUTH_REDIRECT_URI: string;
  ALLOWED_ORIGINS?: string;
  DESKTOP_REDIRECT_ALLOWLIST?: string;

  // Optional KV namespace for distributed rate limiting & ETag caching
  RATE_LIMIT_KV?: KVNamespace;
}

export interface AppVariables {
  userId: string;
  userProfile?: Profile;
  requestId: string;
}

export interface AppBindings {
  Bindings: Env;
  Variables: AppVariables;
}
