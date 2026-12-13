# Home Collection

A customizable, multi-family collections platform backed by **PostgreSQL** and local filesystem WebP uploads.

Register with email/username + password, organize **Personal** or **Family Shared** collections using a standard field catalog plus custom typed fields, track per-person statuses that automatically scale as new family members join, and share read-only (`GET`-only) **Guest** views with per-field privacy controls.

## Features

- **Multi-User & Multi-Family Access**: Register accounts, create Families, and generate shareable invite codes/links (`/?invite=CODE`). Every member of a Family sees shared collections, can edit structure and items, and automatically gets their own status tracker slot.
- **Customizable Collection Schemas**:
  - 1-click starter presets (*Books Library*, *Vinyl Records*, *Board Games*, *Movies & Shows*, *Start From Scratch*).
  - 23 pre-created standard fields (`name`, `cover`, `author`, `artist_or_band`, `album_title`, `genre`, `group`, `language`, `country`, `created_date`, `year`, `price`, `description`, `min_players`, `max_players`, `avg_time_min`, `publisher`, `format`, `condition`, `isbn`, `rating`, `notes`, `link`).
  - Arbitrary custom fields across 9 types (`text`, `textarea`, `number`, `currency`, `date`, `select`, `boolean`, `url`, `image`).
  - Rename labels, reorder fields, mark required, toggle card visibility, mark filterable, and mark **"Hide from Guests"**.
- **Auto-Scaling Per-Member Status Trackers**: Configure custom status tracker names and labels (with colors, defaults, and completion dates). When a 3rd or Nth member joins a Family, status slots appear automatically for every shared item.
- **Named Read-Only Guest Accounts**: Create named Guest credentials scoped to exact collections. Strictly `GET`-only at the API layer, with server-side stripping of hidden fields, search-oracle protection, and hidden member statuses.
- **Local WebP Image Uploads & External URLs**: Upload/take photos (compressed client-side and converted to max-1000px `.webp` via `sharp` under `uploads/<collectionId>/<uuid>.webp`) or paste external image URLs.
- **In-Collection Search, Dynamic Filters, Stats & CSV Export**: Search scoped strictly to the open collection, dynamic filter dropdowns generated from filterable fields, automatic totals/averages for currency fields, and formula-safe CSV export.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, `lucide-react`
- **Backend**: Node.js, Express 4, `pg` (`node-postgres`), `sharp`
- **Database**: PostgreSQL 16 (`migrations/001_initial_schema.sql` tracked in `schema_migrations`)

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start PostgreSQL locally with Docker Compose:**
   ```bash
   docker compose up -d
   ```

3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Defaults in `.env.example` match `docker-compose.yml`:
   ```env
   PORT=3000
   DATABASE_URL=postgres://collection:collection@localhost:5432/home_collection
   UPLOADS_DIR=./uploads
   ```

4. **Run database migrations (also runs automatically on server startup):**
   ```bash
   npm run db:migrate
   ```

5. **Start the development server:**
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start Express + Vite dev middleware on `http://localhost:3000`
- `npm run lint` — TypeScript static typecheck (`tsc --noEmit`)
- `npm run build` — Build frontend (`dist/`) and single-file server bundle (`dist/server.cjs`)
- `npm start` — Run production build (`node dist/server.cjs`)
- `npm run db:migrate` — Apply pending SQL migrations in `migrations/`
- `npm test` — Run unit tests (`tests/unit/*.test.ts`)

## Integration Testing

With PostgreSQL running and `dist/server.cjs` built (`npm run build`), run the full PostgreSQL HTTP integration suite against a dedicated test database:

```bash
TEST_DATABASE_URL=postgres://collection:collection@localhost:5432/home_collection_test \
  node --test 'tests/integration/api.integration.mjs'
```

## Server Updates (`systemd` + Caddy)

On a production host managed by `systemd`, run the reusable update script from the repository root to pull `main`, install dependencies, rebuild, apply pending PostgreSQL migrations, restart the service, and verify `/api/health`:

```bash
./deploy/update.sh
```

## GitHub Actions CI/CD Pipeline

1. **Pull Requests (`.github/workflows/ci.yml`)**: Every PR targeting `main` runs `npm run lint`, `npm test`, `npm run build`, PostgreSQL 16 integration tests, and a production `Dockerfile` build check before merge.
2. **Merge to `main` (`.github/workflows/deploy.yml`)**:
   - **Test & Build**: Re-runs lint, unit tests, build, and PostgreSQL 16 integration tests on `main`.
   - **Deploy to Production**: Connects over SSH to run `deploy/update.sh`, verifies `https://collection.dzmitry-butramyou.com/api/health`, and records an active GitHub **`production`** Deployment.
   - **Release & Packages**: Automatically bumps the semantic version tag (`vX.Y.Z`), publishes the container image to **GitHub Packages (GHCR)** tagged with `vX.Y.Z`, `production`, and `latest`, and creates a **GitHub Release** with generated notes and deployment details.


