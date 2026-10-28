# Zero-Cost Local Image Optimization & Storage Implementation Plan

## 1. Problem Statement & Cost Elimination
Firebase Storage now prompts for an upgrade to the Blaze (Pay-as-you-go) tier on new projects. To guarantee a strictly free, zero-cost deployment with no unexpected bills:
- All Firebase Storage code, SDK imports (`firebase/storage`), and storage security rules (`storage.rules`) will be completely eliminated.
- Cover images will be stored directly on the local server disk (`/public/media/{books,vinyls,games}/{item_id}.webp`) and served over high-performance static HTTP caching.
- Firestore continues to serve metadata, collection documents, and user sessions without cost on the free Spark tier.

---

## 2. Proposed Architecture & Changes

### A. Remove Firebase Storage Code & Configuration
- **`src/lib/mediaOptimizationService.ts`**:
  - Remove all imports from `firebase/storage` (`getStorage`, `ref`, `uploadBytes`, `getDownloadURL`).
  - Eliminate `getFirebaseStorageInstance()` and all cloud upload references.
  - Simplify the pipeline to purely output and manage local filesystem files under `public/media/`.
- **Firebase Configuration & Rules**:
  - Ensure `storage.rules` is removed from the project if present.
  - Remove `storageBucket` references if present from `firebase-blueprint.json` or client configs.

### B. High-Performance Local Image Processing Pipeline
- **Sharp Image Pipeline**:
  - Download image buffer from `externalCoverUrl` with a 10-second timeout.
  - Handle common image formats (JPG, PNG, GIF, WebP).
  - Resize image to a maximum width of 400px (preserving aspect ratio).
  - Compress to WebP format with 80% quality.
  - Write directly to `public/media/${collection}/${itemId}.webp`.
- **Database Document Updates**:
  - Update Firestore item with `localCoverPath: "/media/${collection}/${itemId}.webp"` and `localizationFailed: false`.
  - Handle broken URLs / 404s: Retry once after a 1.5s delay. If still failing, set `localizationFailed: true` to prevent infinite reprocessing loops.
- **Static Serving & Caching**:
  - Serve `/media` directory through Express static middleware with headers:
    `Cache-Control: public, max-age=2592000, immutable` (30-day client cache).

### C. Trigger Flow & Security Access Rules
- **Automatic Optimization**:
  - When an Owner creates a new book, vinyl, or game, the optimization task automatically queues in the background.
  - When an Owner views an item modal whose `localCoverPath` is missing or null, the client dispatches a lightweight non-blocking optimize request.
- **Owner vs. Guest Security**:
  - **Owners (Dima / Masha)**: Full permissions to queue single or batch image localizations, retry failed items, and delete cached images.
  - **Guests**: Read-only access to view optimized WebP images (`/media/...`). All `/api/media/optimize*` endpoints enforce owner verification and reject guest tokens with `403 Forbidden`.

### D. UI Image Priority & Storage Health Panel
- **Cover Components (`BookCover`, `VinylCover`, `GameCover`)**:
  - Priority 1: `localCoverPath` (instant load, zero third-party tracking, zero cost).
  - Priority 2: `externalCoverUrl` (temporary fallback if local file is still processing).
  - Priority 3: Fallback aesthetic SVG placeholder (if both are null or invalid).
- **Settings & Media Management UI**:
  - In the Library Settings (`AccessControlModal`), Owners can inspect local storage statistics:
    - Total items localized vs. external links vs. failed links.
    - One-click "Localize All External Images" batch processor with real-time progress.
    - "Retry Failed Images" action.

---

## 3. Verification & Testing Plan

1. **Static Validation**:
   - Run `lint_applet` and `compile_applet` to verify clean TypeScript compilation with zero leftover Firebase Storage dependencies.
2. **Server & Storage Tests**:
   - Verify local media directories exist (`public/media/books`, `public/media/vinyls`, `public/media/games`).
   - Test the image optimization endpoint using an external test image URL and verify the resulting `.webp` file exists on disk.
   - Verify HTTP response headers (`Content-Type: image/webp`, `Cache-Control`) via `curl`.
3. **Security Testing**:
   - Confirm guest requests to optimize endpoints return `403 Forbidden`.
   - Confirm public image URLs remain readable without requiring authentication.
