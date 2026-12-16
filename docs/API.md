# Cloudflare Workers API Reference

All protected endpoints require `Authorization: Bearer <session_jwt>`.

## Health & Authentication

- `GET /api/health` — Service health check.
- `POST /api/auth/github/start` — Validates PKCE S256 challenge & desktop redirect URI; returns GitHub authorize URL and state.
- `GET /api/auth/github/callback` — GitHub OAuth callback; validates state and redirects to desktop loopback/deep-link URI.
- `POST /api/auth/github/exchange` — Verifies PKCE verifier & one-time state, exchanges code with GitHub, upserts profile & encrypted token, kicks off repo sync, returns session + Supabase JWTs.
- `GET /api/auth/me` — Returns current profile and connected GitHub accounts.
- `PATCH /api/auth/profile` — Updates profile details and notification/theme preferences.
- `DELETE /api/auth/github/accounts/:accountId` — Disconnects a linked GitHub account.
- `POST /api/auth/logout` — Records logout audit event.

## GitHub Integration & Webhooks

- `GET /api/github/repositories?q=...` — Lists synced repositories accessible to the user.
- `POST /api/github/sync` — Paginates GitHub API to synchronize public and authorized private repositories.
- `GET /api/github/repositories/:owner/:repo/details?workspace_id=...` — Fetches commits, contributors, pull requests, and open issues (annotated with `linked_task_id`).
- `POST /api/webhooks/github` — Verifies `X-Hub-Signature-256`, updates repository cache, syncs linked issue tasks on close/reopen, and emits workspace activity events.

## Workspaces, Members & Invitations

- `GET /api/workspaces` / `POST /api/workspaces`
- `PATCH /api/workspaces/:id` / `DELETE /api/workspaces/:id`
- `GET /api/workspaces/:id/members` / `PATCH /api/workspaces/:id/members/:userId` / `DELETE /api/workspaces/:id/members/:userId`
- `GET /api/workspaces/:id/invitations` / `POST /api/workspaces/:id/invitations`
- `POST /api/workspaces/invitations/accept`
- `GET /api/workspaces/:id/repositories` / `POST /api/workspaces/:id/repositories` / `DELETE /api/workspaces/:id/repositories/:repoId`
- `GET /api/workspaces/:id/activity`

## Projects, Tasks & Notifications

- `GET /api/projects?workspace_id=...` / `POST /api/projects` / `PATCH /api/projects/:id` / `DELETE /api/projects/:id`
- `GET /api/tasks?workspace_id=...` / `POST /api/tasks` / `PATCH /api/tasks/:id` / `DELETE /api/tasks/:id`
- `GET /api/tasks/:id/comments` / `POST /api/tasks/:id/comments`
- `GET /api/tasks/labels/list?workspace_id=...` / `POST /api/tasks/labels?workspace_id=...`
- `GET /api/notifications` / `PATCH /api/notifications/:id/read` / `POST /api/notifications/read-all`
