# Home Collection

A mobile-first shared web application for managing personal **Books**, **Vinyl Records**, and **Board Games** collections, with PIN-based role access, barcode scanning, automated cover art lookup, local WebP cover optimization, and Cloud Firestore synchronization.

## Features

- **Books Library**: Track books with author, language, genre, ISBN, notes, and per-person reading status (`Not Read`, `Reading Now`, `Finished`) with completion dates and reading dashboards.
- **Barcode & Metadata Lookup**: Scan book ISBN barcodes directly from the camera (`html5-qrcode`) and auto-fetch metadata/covers from Open Library, Google Books, Fantlab, Wikipedia, iTunes/MusicBrainz (vinyls), and BoardGameGeek (games).
- **Vinyl Records**: Catalog albums by artist, title, year, genre, format, and purchase price, with owner-only investment analytics (hidden from guests).
- **Board Games**: Organize board games with player count range, average playtime, descriptions, and cover art.
- **Cover Media Optimization & Archiving**:
  - Client-side photo resizing/compression on upload and immediate server-side conversion to local `.webp` assets via `sharp`.
  - Background localization queue for external cover URLs with deduplication and concurrency limits.
  - One-click owner-only ZIP archive export of all cover images (`archiver`) and formula-safe CSV exports for every collection.
- **Role-Based Access Control**:
  - **Admin / Member**: Full CRUD, reading status tracking, vinyl pricing stats, and user/PIN management (admins).
  - **Guest**: Read-only access to the catalog with private fields (reading statuses and vinyl prices) stripped on the server.
- **Hybrid Storage & Low-Read Sync**:
  - Syncs with Cloud Firestore when configured (`firebase-applet-config.json`), with atomic debounced local JSON caching under `data/` (git-ignored).
  - 5-minute TTL in-memory caches, ETag `304 Not Modified` responses, and visibility-aware polling keep Firestore reads minimal.

## Tech Stack

- **Frontend**: React 19, TypeScript (`strict: true`), Tailwind CSS v4, Lucide Icons, Vite 8
- **Backend**: Node.js 22+, Express 4, `esbuild` production bundle (`dist/server.cjs`)
- **Media & Utilities**: `sharp`, `archiver`, `html5-qrcode`
- **Database**: Firebase / Cloud Firestore with local JSON cache fallback

## Project Structure

```text
.
├── server.ts                         # Thin Express entrypoint (security headers, routes, dev Vite / prod static)
├── src/
│   ├── main.tsx                      # React root wrapped with ErrorBoundary
│   ├── App.tsx                       # Main application state, views, and sync loop
│   ├── types.ts                      # Shared TypeScript interfaces
│   ├── server/
│   │   ├── auth.ts                   # Auth cache, PIN hashing, sessions, rate limiters, /api/auth/*
│   │   ├── books.ts                  # Books TTL cache, cover scrapers, /api/books/* & /api/stats
│   │   ├── vinyls.ts                 # Vinyl DTO sanitization & /api/vinyls/*
│   │   ├── games.ts                  # Board games routes & /api/games/*
│   │   └── media.ts                  # WebP static serving, JIT proxy, warmup, ZIP archive & /api/media/*
│   ├── lib/
│   │   ├── security.ts               # PBKDF2-v2 PIN hashing, rate limiter, SSRF-safe fetch, path/CSV guards
│   │   ├── asyncFileStore.ts         # Debounced atomic async JSON persistence
│   │   ├── mediaOptimizationService.ts # Sharp WebP pipeline & deduplicated localization queue
│   │   ├── imageUpload.ts            # Client-side canvas image compression
│   │   ├── firebaseServer.ts         # Firestore initialization
│   │   ├── vinylServer.ts            # Vinyls cache, Firestore sync, cover lookup & CSV export
│   │   └── gameServer.ts             # Board games cache, Firestore sync, cover lookup & CSV export
│   └── components/                   # UI views, cards, detail/add modals, BarcodeScanner, AuthGate, ErrorBoundary
├── firestore.rules                   # Default-deny Firestore rules (server-managed access)
├── vite.config.ts                    # Vite 8 + React + Tailwind v4 config
└── tsconfig.json                     # Strict TypeScript configuration
```

## Getting Started

### Prerequisites

- Node.js 22+ (or Bun)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and set values as needed:

```bash
cp .env.example .env
```

| Variable | Description |
| --- | --- |
| `PORT` | HTTP port for Express (defaults to `3000`). |
| `INITIAL_DIMA_PIN` | Optional initial bootstrap PIN for owner account `Dima` (first boot only). |
| `INITIAL_MASHA_PIN` | Optional initial bootstrap PIN for owner account `Masha` (first boot only). |
| `INITIAL_GUEST_PIN` | Optional initial bootstrap PIN for guest access (first boot only). |

> If bootstrap PIN variables are omitted on a fresh install with no existing `data/auth.json` or Firestore auth document, the server generates cryptographically random 6-digit PINs and logs them once at startup. Change them after signing in.

### 3. Run in Development

```bash
npm run dev
```

Runs `server.ts` via `tsx` with Vite middleware attached at `http://localhost:3000`.

### 4. Typecheck, Build & Run Production

```bash
npm run lint     # Strict TypeScript typecheck (tsc --noEmit)
npm run build    # Builds client bundle (dist/) and server bundle (dist/server.cjs)
NODE_ENV=production npm start
```

## Security Highlights

- **Password / PIN Hashing**: Per-user salted PBKDF2-SHA256 (`210,000` iterations) with constant-time comparison and automatic upgrade from legacy hashes.
- **Rate Limiting**: Per-IP throttling on failed logins, external metadata lookups, and JIT media fetches.
- **SSRF & Path Guards**: External cover fetches validate DNS resolution against private/loopback/metadata IPv4 & IPv6 ranges, validate every redirect hop, and enforce a 10 MB size cap. Local media routes confine all reads strictly to `.webp` files inside `public/media/{books,vinyls,games}`.
- **Safe Exports & Headers**: CSV exports neutralize spreadsheet formula injection; Express serves baseline security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) and strips `X-Powered-By`.
- **Runtime Data Isolation**: `data/` and `public/media/*.json` are git-ignored so live session tokens, PIN hashes, and local caches are never committed.
