# GitHub Team Hub

A cross-platform desktop collaboration platform for engineering teams, built with **Tauri 2 (Rust)**, **React + TypeScript + Tailwind CSS**, **Cloudflare Workers (Hono)**, and **Supabase (PostgreSQL + RLS + Realtime)**.

## Key Capabilities

- **Secure GitHub OAuth (PKCE S256 + State Validation)**: Desktop loopback OAuth handled in Rust, code exchange & AES-256-GCM token encryption handled server-side in Cloudflare Workers, session storage in the OS keychain (macOS Keychain / Windows Credential Manager).
- **Multi-Workspace Teams & RBAC**: Create/join multiple workspaces with `Owner`, `Admin`, `Developer`, and `Viewer` roles enforced in both the Cloudflare Worker API and Supabase Row Level Security.
- **Deep GitHub Integration**: Automatic repository import (public & authorized private), repository inspector (commits, contributors, pull requests, issues), webhook receiver (`X-Hub-Signature-256` verified), and one-click GitHub Issue → Task conversion with duplicate prevention.
- **Kanban Task Management**: Drag-and-drop Kanban board (`Backlog`, `To Do`, `In Progress`, `In Review`, `Done`) with optimistic updates & rollback, list view, filtering/search, labels, comments, deadlines, and database-enforced workspace-member assignment.
- **Real-Time Collaboration**: Supabase Realtime streams synchronize tasks, comments, membership changes, activity events, and in-app + native OS notifications instantaneously.

## Repository Structure

```text
/apps
  /desktop          # Tauri 2 (Rust) + React + TypeScript + Tailwind desktop app
    /src            # Frontend views, Kanban board, Realtime & API clients
    /src-tauri      # Rust native commands (keyring, PKCE loopback OAuth, notifications)
/services
  /api              # Cloudflare Workers backend (Hono + Zod + Web Crypto)
/packages
  /types            # Shared strict TypeScript domain types & Zod schemas
  /shared           # Shared RBAC permission matrix, task helpers, retry logic
/supabase
  /migrations       # Versioned SQL migrations (schema, RLS, Realtime)
  /tests            # SQL permission & constraint verification suite
/docs               # Architecture, Database, and API documentation
```

## Quick Start

See [INSTALLATION.md](INSTALLATION.md) for full local setup, GitHub OAuth app configuration, Supabase migrations, and Cloudflare Workers deployment.

```bash
npm install
npm run build --workspace=@gth/types
npm run build --workspace=@gth/shared
npm run typecheck
npm run test
npm run test:rust
```

## Documentation

- [Installation & Deployment Guide](INSTALLATION.md)
- [Architecture Overview](docs/ARCHITECTURE.md)
- [Database Schema & RLS](docs/DATABASE.md)
- [Cloudflare Workers API Reference](docs/API.md)
- [Contributing Guide](CONTRIBUTING.md)
