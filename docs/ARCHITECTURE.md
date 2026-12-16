# Architecture Overview

GitHub Team Hub follows a strict three-tier security and modularity boundary:

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Desktop App (Tauri 2 + Rust + React/TS)                              │
│  - Rust: OS Keychain session storage, PKCE S256 + Loopback OAuth,    │
│          Native OS notifications, local settings persistence         │
│  - React: Kanban UI, Optimistic updates + rollback, Realtime hooks   │
│  - NEVER holds GitHub client secrets or Supabase service-role keys   │
└──────────────────────────┬───────────────────────────┬───────────────┘
                           │ HTTPS + Signed Session JWT│ WSS + Scoped Supabase JWT
                           ▼                           ▼
┌─────────────────────────────────────────┐   ┌────────────────────────┐
│ Cloudflare Workers API (Hono + Zod)     │   │ Supabase               │
│  - GitHub OAuth PKCE exchange           │   │  - PostgreSQL + RLS    │
│  - AES-256-GCM token encryption at rest │◄─►│  - Realtime CDC        │
│  - GitHub REST & GraphQL client         │   │  - Assignee DB trigger │
│  - HMAC-SHA256 Webhook receiver         │   │  - Audit Logs          │
│  - RBAC enforcement & Deadline Cron     │   └────────────────────────┘
└─────────────────────────────────────────┘
```

## Security Guarantees

1. **Zero Client Secrets**: `GITHUB_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_ENCRYPTION_KEY`, and `GITHUB_WEBHOOK_SECRET` exist exclusively as Cloudflare Worker secrets.
2. **OAuth PKCE S256 + One-Time State**: Rust generates a cryptographically random `code_verifier` and S256 `code_challenge`. The Worker persists a single-use `state` token in `oauth_states` and verifies the `code_verifier` in constant time before exchanging the GitHub code.
3. **Defense-in-Depth Authorization**: Every API route verifies the signed session JWT and queries `workspace_members` in Postgres. Supabase RLS policies independently enforce the exact same workspace & role boundaries on Realtime subscriptions and direct database access.
4. **Database Integrity Constraints**: A PostgreSQL `BEFORE INSERT OR UPDATE` trigger on `tasks` rejects any `assignee_id` who is not a member of the task's `workspace_id`, and a partial unique index prevents duplicate tasks linked to the same GitHub issue.
