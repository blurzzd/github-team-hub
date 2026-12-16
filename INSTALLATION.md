# Installation & Deployment Guide

## Prerequisites

- **Node.js** >= 20 and **npm** >= 10
- **Rust** >= 1.77 (`rustup`, `cargo`)
- **Tauri 2 OS prerequisites**:
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Windows**: Microsoft Visual Studio C++ Build Tools + WebView2 Runtime
- **Supabase CLI** (`npm i -g supabase`) or a Supabase cloud project
- **Cloudflare Wrangler** (installed via workspace devDependencies)
- A **GitHub OAuth App** (Settings → Developer settings → OAuth Apps)

## 1. Install Dependencies

```bash
npm install
npm run build --workspace=@gth/types
npm run build --workspace=@gth/shared
```

## 2. Configure Supabase Database

Apply all versioned SQL migrations in `supabase/migrations/`:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Verify RLS & database triggers:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_permissions.sql
```

## 3. Configure GitHub OAuth App

1. Set **Authorization callback URL** to:
   - Local: `http://127.0.0.1:8787/api/auth/github/callback`
   - Production: `https://<your-worker-domain>/api/auth/github/callback`
2. Copy the **Client ID** and generate a **Client Secret**.

## 4. Configure Environment Variables

Copy `.env.example` to:
- `apps/desktop/.env` (only `VITE_*` public variables — never secrets!)
- `services/api/.dev.vars` (for local `wrangler dev`)

For production Cloudflare Workers, upload secrets using Wrangler:

```bash
cd services/api
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SUPABASE_JWT_SECRET
npx wrangler secret put SESSION_JWT_SECRET
npx wrangler secret put TOKEN_ENCRYPTION_KEY
```

## 5. Run Locally

Start the Cloudflare Workers API:

```bash
npm run dev:api
```

In a second terminal, launch the Tauri desktop app:

```bash
npm run dev:tauri
```

## 6. Production Builds & Releases

### Deploy Cloudflare Workers

```bash
npm run deploy --workspace=@gth/api
```

### Build Native macOS / Windows Installers

```bash
npm run tauri:build --workspace=@gth/desktop
```

Artifacts are generated under `apps/desktop/src-tauri/target/release/bundle/`.
