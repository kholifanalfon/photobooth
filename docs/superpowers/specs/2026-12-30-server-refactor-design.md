# Server Refactor Design Specification

## 1. Intent & Why
Refactor `server/` (`photobooth-server`) to improve maintainability, module consistency, async error handling, and separation of concerns while strictly preserving all existing HTTP endpoints, response payloads, static file routes, WebSocket behavior, and Prisma schema.

Currently, `server/src/` (~3,355 lines across 13 JS files) mixes CommonJS and ESM without `"type": "module"` in `package.json`, concentrates HTTP + filesystem + Prisma logic inside large route files (`configRoutes.js` 620 lines, `sessionRoutes.js` 514 lines, `photoRoutes.js` 482 lines), swallows errors in empty `catch (_) {}` blocks, uses synchronous `fs.*Sync` calls inside request handlers, lacks a centralized Express 4 error handler, and keeps duplicate lockfiles (`bun.lock` and `package-lock.json`).

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Reorganize `server/src/` into a clean, lightweight layered layout: `config/`, `middleware/`, `routes/`, `services/`, `utils/`.
- Standardize the entire `server/` package (source, tests, scripts) on **ESM** (`"type": "module"` in `server/package.json`).
- Extract business logic, Prisma queries, and async filesystem operations from oversized routes into framework-agnostic services.
- Introduce centralized Express 4 async error handling (`AppError`, `catchAsync`, `errorHandler`, and `unhandledRejection` safety net).
- Replace silent `catch (_) {}` blocks with explicit logging or `AppError` throws, and replace hot-path `fs.*Sync` calls with `fs.promises`.
- Centralize upload/directory path resolution in `src/config/paths.js`.
- Remove duplicate lockfile drift by standardizing on a single lockfile.

### Non-Goals
- Changing any HTTP route paths (`/api/*`, `/uploads/*`, `/frames/*`, `/health`, `/api/health/db`, `/api/admin/settings`).
- Changing JSON response shapes, status codes for valid flows, or client-facing error messages where contracts exist.
- Modifying `server/prisma/schema.prisma`, frontend (`client/`), or WebSocket protocol in `printAgentHub.js`.
- Migrating to TypeScript or upgrading Express 4 to Express 5.

### Anti-Goals
- Speculative abstractions (generic repository pattern, DI containers, unnecessary interfaces/factories for single-implementation deps like Prisma or `qrcode`).
- Over-splitting into `routes/` → `controllers/` → `services/` → `repositories/` for a ~3.3k-line codebase.

## 3. Constraints
- Runtime & dependencies from `server/package.json`:
  - Node.js (plain JavaScript, ESM after migration)
  - `express` `^4.19.2` (does not auto-catch async rejections)
  - `@prisma/client` / `prisma` `^5.14.0`
  - `multer` `^1.4.5-lts.1`
  - `ws` `8.23.2`
  - `qrcode` `^1.5.3`
  - `dotenv` `^16.4.5`
  - `cors` `^2.8.5`
  - Test runner: `node --env-file=.env.test --test --test-concurrency=1 test/**/*.test.js` with `supertest` `^7.0.0`
- Keep `server/uploads/` directory structure (`photos`, `frames`, `media`, `foto` symlink) and `client/dist` SPA fallback working identically.
- Keep `nodemon.json`, `Dockerfile`, and `docker-entrypoint.sh` compatible with the refactored entrypoint (`src/index.js`).

## 4. Approaches Considered

### Architecture
- **Option A (Chosen):** Lightweight `config/`, `middleware/`, `routes/`, `services/`, `utils/`. Fits ~3.3k lines cleanly without boilerplate.
- **Option B:** Full `routes/` → `controllers/` → `services/` → `repositories/`. Rejected as over-engineering for this codebase size.
- **Option C:** Feature-based `modules/<feature>/`. Rejected because it diverges unnecessarily from existing `src/routes` and `src/services` test conventions.

### Module System
- **Option A:** Standardize on CommonJS (`require`/`module.exports`). Rejected by user preference.
- **Option B (Chosen):** Standardize on ESM (`import`/`export` + `"type": "module"` in `server/package.json`). Matches modern Node.js and existing `app.js`, `configRoutes.js`, `eventRoutes.js`, and `cameraTetherRoutes.js`.

## 5. Target Architecture & Dependency Graph

```text
server/src/
├── config/
│   └── paths.js              # uploadsDir, framesDir, mediaDir, photosDir, clientDistDir, file resolver
├── middleware/
│   ├── errorHandler.js       # centralized Express 4 error middleware
│   └── upload.js             # shared multer configuration
├── routes/
│   ├── cameraTetherRoutes.js # thin HTTP handlers
│   ├── configRoutes.js       # thin HTTP handlers
│   ├── eventRoutes.js        # thin HTTP handlers
│   ├── photoRoutes.js        # thin HTTP handlers
│   ├── printRoutes.js        # thin HTTP handlers
│   └── sessionRoutes.js      # thin HTTP handlers
├── services/
│   ├── configService.js      # extracted from configRoutes.js + app.js /api/admin/settings
│   ├── eventService.js       # existing, migrated to ESM
│   ├── photoService.js       # extracted from photoRoutes.js
│   ├── printAgentHub.js      # existing, migrated to ESM
│   ├── qrService.js          # existing, migrated to ESM
│   └── sessionService.js     # extracted from sessionRoutes.js
├── utils/
│   ├── appError.js           # operational AppError class
│   └── catchAsync.js         # async Express 4 wrapper
├── db.js                     # Prisma client (ESM)
├── app.js                    # Express setup, static mounts, routes, 404, errorHandler
└── index.js                  # HTTP server startup, printAgentHub.attach, unhandledRejection
```

One-way dependency flow:
`index.js` → `app.js` → `routes/*` → `services/*` → `db.js` / `config/paths.js`
Cross-cutting helpers: `middleware/*` and `utils/*` may be imported by `app.js`, `routes/*`, and `services/*` (`AppError` only in services).

## 6. Design Patterns
- **Pure Service Layer:** Services accept plain arguments, never `req`/`res`, and return plain objects or throw `AppError`.
- **Centralized Path Config:** `src/config/paths.js` is the single source of truth for `uploadsDir`, `framesDir`, `mediaDir`, `photosDir`, `clientDistDir`, and safe filename lookup (`path.basename`).
- **`AppError` + `catchAsync`:**
  - `new AppError(message, statusCode)` sets `isOperational = true`.
  - `catchAsync(fn)` returns `(req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)`.
- **Shared Upload Middleware:** Multer config lives in `src/middleware/upload.js`.
- **No speculative abstractions:** Direct Prisma and `qrcode` usage inside services.

## 7. Code Smells Cleanup Table

| Category | Location | Issue | Fix |
|---|---|---|---|
| Empty catch blocks | `src/routes/configRoutes.js:157-183`, `396`, `525`; `src/routes/sessionRoutes.js:74-80`; `src/app.js:45` | `catch (_) {}` silently hides DB/FS errors | Log with context (`console.warn`) for optional fallbacks; throw `AppError` for real failures |
| Overgrown routes | `src/routes/configRoutes.js` (620L), `sessionRoutes.js` (514L), `photoRoutes.js` (482L) | Routes mix HTTP, Prisma, and FS logic | Extract into `configService.js`, `sessionService.js`, `photoService.js` |
| Sync FS I/O in handlers | `src/routes/configRoutes.js:161,182`; `src/routes/cameraTetherRoutes.js:136` | `readFileSync`/`writeFileSync` block the event loop | Replace with `fs.promises` inside async services |
| Duplicate file/config logic | `src/app.js:49-63`, `90-108`, `140-175` | Inline file resolver and `/api/admin/settings` duplicate route logic | Reuse `config/paths.js` helper and `configService` |
| Mixed ESM/CJS | `app.js`, `configRoutes.js`, `eventRoutes.js`, `cameraTetherRoutes.js` (ESM) vs remaining 8 files (CJS) | Inconsistent module resolution | Standardize entire `server/` on ESM |

## 8. Language-Specific Extra Pillars

### ESM Standardization & Dependency Hygiene
- Add `"type": "module"` to `server/package.json`.
- Convert all remaining CJS files in `server/src/`, `server/test/`, and `server/scripts/` to `import`/`export` with explicit `.js` extensions on relative imports.
- Replace `__dirname`/`__filename` usages with `fileURLToPath(import.meta.url)` and `path.dirname(...)` where needed.
- Remove the duplicate lockfile after confirming which package manager is canonical in this repo/CI (keep `package-lock.json` unless `bun.lock` is explicitly used by Docker/scripts).

### Express 4 Async Error Handling & Input Validation
- Mount `src/middleware/errorHandler.js` **last** in `app.js` after the 404 handler.
- Wrap all async route handlers with `catchAsync`.
- Operational `AppError` returns its `statusCode` and JSON `{ error: err.message }`; unexpected errors log server-side and return `500` without leaking stack traces in production.
- Add `process.on('unhandledRejection', ...)` in `src/index.js` for clean logging and graceful shutdown.
- Keep lightweight input checks at route boundaries (required fields, `path.basename` sanitization) throwing `AppError(..., 400)`.

## 9. Testing & Verification Gate
- Existing suite (13 files under `server/test/`):
  `api.test.js`, `configRoutes.test.js`, `db.test.js`, `eventModel.test.js`, `eventRoutes.test.js`, `eventService.test.js`, `health.test.js`, `printAgentHub.test.js`, `sessionEventIsolation.test.js`, `sessionManager.test.js`, `testEnvironment.test.js`, `uploadChunk.test.js`, `uploadVideo.test.js`.
- Add focused unit tests for `AppError`, `catchAsync`, and `errorHandler`.
- Full verification gate command (run from `server/`):
  ```bash
  npm test
  ```

## 10. Calls Made & What's Left to the Builder
- **Calls made:**
  - Lightweight layered architecture (`config/`, `middleware/`, `routes/`, `services/`, `utils/`).
  - Full ESM standardization (`"type": "module"`).
  - Error response shape keeps `{ error: string }` to stay backward-compatible with existing tests and client code.
- **Left to the builder:**
  - Exact internal decomposition of helper functions within `configService.js`, `sessionService.js`, and `photoService.js`.
  - Whether `bun.lock` or `package-lock.json` is referenced by `server/Dockerfile` / root scripts before deleting the unused one.
