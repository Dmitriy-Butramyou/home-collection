# AGENTS.md

## Architecture Overview

- **Backend**: Express 4 TypeScript server (`server.ts`) bundled into `dist/server.cjs` via `esbuild`, backed by PostgreSQL (`pg` pool in `src/lib/db.ts`) and ordered SQL migrations (`migrations/*.sql` run via `src/lib/migrate.ts`).
- **Modular Server Routes (`src/server/`)**:
  - `auth.ts` — User registration/login, named Guest login, SHA-256 hashed Bearer sessions in PostgreSQL, `requireAuth`, `requireUser`, and global `enforceGuestReadOnly`.
  - `families.ts` — Family CRUD, invite code generation/revocation, join-by-code, leave.
  - `collections.ts` — Collection CRUD, dynamic `collection_fields` and `collection_status_labels` sync, access assertions (`assertCanReadCollection`, `assertCanModifyCollection`), and `getTrackedMembersForCollection`.
  - `items.ts` — Dynamic JSONB item CRUD, in-collection search & facets, auto-scaling per-member status upserts (`PATCH .../status`), Guest sanitization & search-oracle protection, and formula-safe CSV export.
  - `guests.ts` — Named read-only Guest account management scoped to specific collections.
  - `uploads.ts` — Authenticated base64 -> `.webp` upload (`sharp`) under `UPLOADS_DIR/<collectionId>/<uuid>.webp` and confined static serving.
- **Shared Core Libraries (`src/lib/`)**:
  - `fieldCatalog.ts` — Browser- and server-safe 23-field standard catalog, starter presets, `validateItemDataAgainstFields`, and `sanitizeItemForGuest`.
  - `security.ts` — PBKDF2-HMAC-SHA512 (210k iterations) password hashing, SHA-256 session token hashing, rate limiting, `isSafeCoverUrl`, confined path resolution, and CSV formula escaping.
  - `uploads.ts` — Local WebP optimization & cleanup helpers.
- **Frontend (`src/`)**: React 19 + Tailwind CSS v4 SPA with dynamic collection builder (`CollectionBuilderModal`), collection workspace (`CollectionWorkspace`), dynamic item cards/modals (`DynamicItemCard`, `DynamicItemModal`), auto-scaling status trackers (`MemberStatusTrackers`), and `FamilyModal` / `GuestAccessModal`.

## Security Invariants

1. Guest sessions are strictly `GET`/`HEAD`-only across `/api/*` (except `POST /api/auth/logout`).
2. Every Guest response strips fields with `hidden_from_guests = true`, strips unknown keys, strips `memberStatuses`/`trackedMembers`, and restricts search/filter matching strictly to visible fields.
3. Raw Bearer session tokens are never stored in PostgreSQL—only `SHA-256(token)` is persisted in `sessions.token_hash`.
4. All local upload reads/writes/deletes validate UUIDs/filenames and enforce `resolveConfinedPath(getUploadsDir(), ...)`.
5. No server-side external image proxy exists; external image URLs are validated syntactically with `isSafeCoverUrl` and rendered client-side with `referrerPolicy="no-referrer"`.

## Development & Verification Commands

```bash
docker compose up -d
npm run db:migrate
npm run lint
npm run build
npm test
TEST_DATABASE_URL=postgres://collection:collection@localhost:5432/home_collection_test node --test 'tests/integration/api.integration.mjs'
```
