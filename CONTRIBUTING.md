# Contributing to GitHub Team Hub

1. Fork the repository and create a feature branch from `main`.
2. Ensure strict TypeScript and Rust formatting/tests pass before opening a PR:
   - `npm run typecheck`
   - `npm run test`
   - `npm run test:rust`
3. Never commit `.env`, `.dev.vars`, or real credentials.
4. Any schema change must be added as a new timestamped migration under `supabase/migrations/` with corresponding RLS policies.
