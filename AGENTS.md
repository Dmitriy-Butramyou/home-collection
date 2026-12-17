---
description: Project architecture, commands, coding conventions, security invariants, and multi-agent orchestration protocol for Home Collection.
---

# AGENTS.md — Home Collection (`home-collection`)

## 1. Tech Stack & Repository Layout

Home Collection is a customizable, multi-family collections platform backed by **PostgreSQL 16** and local filesystem WebP uploads, served by a single Express 4 Node.js process.

- **Frontend (`src/`)**: React 19, TypeScript 7 (`strict: true`), Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React.
  - `src/App.tsx` — Main SPA state orchestration and view routing (`CollectionsHome`, `CollectionWorkspace`, `SettingsPage`, auth/admin/family/guest modals).
  - `src/types.ts` — Shared TypeScript domain interfaces and DTOs.
  - `src/index.css` — Tailwind CSS v4 entry, `Plus Jakarta Sans` base typography, and `.font-editorial` (`Cormorant Garamond`) display styling.
  - `src/components/` — `AdminUsersModal.tsx`, `AuthGate.tsx`, `CollectionBuilderModal.tsx`, `CollectionsHome.tsx`, `CollectionWorkspace.tsx`, `DynamicItemCard.tsx`, `DynamicItemModal.tsx`, `ErrorBoundary.tsx`, `FamilyModal.tsx`, `GuestAccessModal.tsx`, `ImageFieldInput.tsx`, `MemberStatusTrackers.tsx`, `Navbar.tsx`, `SettingsPage.tsx`.
  - `src/lib/` (client & shared) — `api.ts` (typed `/api/*` client), `collectionUi.tsx`, `imageUpload.ts`, `localGuestStore.ts`, `localGuestMigration.ts`.
- **Shared Core Libraries (`src/lib/`)**:
  - `fieldCatalog.ts` — Browser- and server-safe 23-field standard catalog, starter presets, `validateItemDataAgainstFields`, and `sanitizeItemForGuest`.
  - `security.ts` — PBKDF2-HMAC-SHA512 (210k iterations) password hashing, SHA-256 session token hashing, rate limiting, `isSafeCoverUrl`, confined path resolution (`resolveConfinedPath`), and CSV formula escaping.
  - `uploads.ts` — Local WebP optimization (`sharp`, max 1000px) and cleanup helpers.
  - `coverCache.ts` — SSRF-hardened server-side external cover downloader and volume WebP cache (`UPLOADS_DIR/<collectionId>/cache/<sha256-32hex>.webp`).
  - `db.ts` — PostgreSQL `pg` pool (`query`, `withTransaction`).
  - `migrate.ts` — Ordered SQL migration runner tracking applied migrations in `schema_migrations`.
- **Backend (`server.ts`, `src/server/`)**: Node.js 22, Express 4 TypeScript server bundled into `dist/server.cjs` via `esbuild`.
  - `server.ts` — Process entrypoint, `.env` loading, startup migrations, Vite dev middleware / static `dist/` SPA hosting, route registration, and `/api/health`.
  - `src/server/auth.ts` — User registration/login, named Guest login, SHA-256 hashed Bearer sessions in PostgreSQL, `requireAuth`, `requireUser`, `requireAdmin`, account approval checks, and global `enforceGuestReadOnly`.
  - `src/server/admin.ts` — Admin user listing, approval workflow (`pending` / `approved` / `rejected`), password reset, and account deletion.
  - `src/server/families.ts` — Family CRUD, invite code generation/revocation, join-by-code, and leave.
  - `src/server/collections.ts` — Collection CRUD, dynamic `collection_fields` and `collection_status_labels` sync, access assertions (`assertCanReadCollection`, `assertCanModifyCollection`), and `getTrackedMembersForCollection`.
  - `src/server/items.ts` — Dynamic JSONB item CRUD, in-collection search & facets, auto-scaling per-member status upserts (`PATCH .../status`), Guest sanitization & search-oracle protection, and formula-safe CSV export.
  - `src/server/guests.ts` — Named read-only Guest account management scoped to specific collections.
  - `src/server/uploads.ts` — Authenticated base64 -> `.webp` upload (`sharp`) under `UPLOADS_DIR/<collectionId>/<uuid>.webp` and confined static serving.
- **Database & Tests**:
  - `migrations/` — Sequential SQL migrations (`001_initial_schema.sql`, `002_user_roles_and_approval.sql`).
  - `tests/unit/` — Unit tests (`fieldCatalog.test.ts`, `localGuestStore.test.ts`, `security.test.ts`).
  - `tests/integration/api.integration.mjs` — End-to-end PostgreSQL HTTP API integration suite against built `dist/server.cjs`.
- **Deployment & CI/CD**:
  - `.github/workflows/ci.yml` — PR CI targeting `main` (`lint`, `test`, `build`, PostgreSQL 16 integration tests, and Docker image build check).
  - `.github/workflows/deploy.yml` — Push to `main` CI -> SSH deploy via `deploy/update.sh` -> `/api/health` check -> SemVer GitHub Release & GHCR image publish.
  - `deploy/update.sh`, `Dockerfile`, `docker-compose.yml` — Production deployment and local PostgreSQL setup.

---

## 2. Exact Commands

| Task | Command | Notes |
| --- | --- | --- |
| Install dependencies | `npm ci` | Installs exact lockfile dependencies. |
| Start local PostgreSQL | `docker compose up -d` | Runs PostgreSQL matching `.env.example` defaults. |
| Run DB migrations | `npm run db:migrate` | Applies pending SQL migrations in `migrations/` (also runs on server startup). |
| Dev server | `npm run dev` | Runs `tsx server.ts` (Express + Vite dev middleware on port `3000`). |
| Typecheck / Lint | `npm run lint` | Runs `tsc --noEmit` with `"strict": true`. |
| Unit tests | `npm test` | Runs `npx tsx --test 'tests/unit/*.test.ts'`. |
| Production build | `npm run build` | Builds frontend (`vite build` -> `dist/`) and server bundle (`esbuild` -> `dist/server.cjs`). |
| Integration tests | `TEST_DATABASE_URL=postgres://collection:collection@localhost:5432/home_collection_test node --test 'tests/integration/api.integration.mjs'` | Requires PostgreSQL and a fresh `npm run build` (`dist/server.cjs`). |
| Start production server | `npm start` | Runs `node dist/server.cjs`. |
| Clean build artifacts | `npm run clean` | Removes `dist/` and `server.js`. |

---

## 3. Coding Conventions & Invariants

### TypeScript & Module Structure
- `tsconfig.json` enforces `"strict": true` with `"moduleResolution": "bundler"`. Never introduce `any` unless narrowly typed and validated at an external/JSON boundary.
- Keep `src/lib/fieldCatalog.ts` and shared validation logic strictly browser- and server-safe (no Node-only imports in client-imported modules).
- Keep route handlers modular under `src/server/` and register them cleanly from `server.ts`.

### Database & Migrations
- Never edit an already-applied migration in place; add new sequential numbered files (e.g., `migrations/003_<name>.sql`) that are idempotent (`IF NOT EXISTS`, safe `ALTER TABLE`) and uphold `CHECK` constraints.
- Use `withTransaction` from `src/lib/db.ts` for multi-statement mutations that must remain atomic.

### Security Invariants
1. **Guest read-only enforcement**: Guest sessions are strictly `GET`/`HEAD`-only across `/api/*` (except `POST /api/auth/logout`), enforced globally by `enforceGuestReadOnly`.
2. **Guest data & search-oracle protection**: Every Guest response strips fields with `hidden_from_guests = true`, strips unknown keys, strips `memberStatuses`/`trackedMembers`, and restricts search/filter matching strictly to visible fields.
3. **Hashed session tokens**: Raw Bearer session tokens are never stored in PostgreSQL—only `SHA-256(token)` is persisted in `sessions.token_hash`.
4. **Confined uploads**: All local upload reads/writes/deletes validate UUIDs/filenames and enforce `resolveConfinedPath(getUploadsDir(), ...)`.
5. **SSRF-hardened external cover caching**: External cover URLs are validated syntactically with `isSafeCoverUrl` and cached into `UPLOADS_DIR/<collectionId>/cache/<sha256-32hex>.webp` via `src/lib/coverCache.ts` with mandatory DNS-to-public-IP verification (`isPrivateOrReservedIp`), manual redirect re-validation (max 3 hops), 10s timeout, 10 MB byte cap, and `sharp` WebP transcoding. Uncached or failed covers fall back client-side to the original external URL with `referrerPolicy="no-referrer"`.
6. **Role & approval guards**: Enforce `requireAuth`, `requireUser`, and `requireAdmin` consistently across routes, and always verify collection/family authorization via `assertCanReadCollection` / `assertCanModifyCollection`.
7. **CSV safety**: All CSV exports must escape formula-injection prefixes via `src/lib/security.ts`.

### UI & Styling
- Use Tailwind CSS v4 utilities with the existing typography (`Plus Jakarta Sans` UI, `.font-editorial` / `Cormorant Garamond` display).
- Keep modals accessible (keyboard dismissal, inline error display) and avoid wiping in-progress user inputs on background state refreshes.

### Git & CI/CD Flow
- Never commit or push directly to `main`.
- Create a dedicated feature branch, open a Pull Request targeting `main`, and wait for GitHub Actions CI (`.github/workflows/ci.yml`) to pass (typecheck, unit tests, production build, PostgreSQL 16 integration tests, and Docker build verification).
- **Once GitHub CI passes on the PR, automatically merge the PR into `main` without waiting for user approval, and delete the PR branch after merge** (merging to `main` automatically triggers `.github/workflows/deploy.yml`).

---

## 4. Multi-Agent Orchestration Protocol

1. **Mandatory 4-Stage Pipeline**: Always delegate multi-file features through the ordered pipeline:
   `architect` -> `engineer` -> `tester` -> `reviewer`
2. **Strict Role Boundaries**: Never allow any subagent to modify files outside its role boundary:
   - `architect`: Read-only on code/tests; may ONLY write/update `docs/SPEC.md`.
   - `engineer`: May ONLY modify files explicitly assigned to it for the current task; must NOT alter `docs/SPEC.md` requirements without orchestrator approval.
   - `tester`: Read-only on application and test source code; executes verification commands/browser checks and produces structured bug reports.
   - `reviewer`: Strictly read-only on all files; audits diffs and returns `APPROVED` or `CHANGES_REQUESTED`.
3. **Safe Parallelization**: When spawning multiple `engineer` subagents in parallel, partition work along strictly non-overlapping file paths (e.g., `src/server/*` vs `src/components/*`) so parallel edits never conflict.
4. **Bounded Fix Loop**: Enforce a maximum of **3 fix iterations** total between `tester`/`reviewer` and `engineer`. If checks or review still fail after 3 iterations, stop and escalate to the user with the remaining blockers and reproduction details.
