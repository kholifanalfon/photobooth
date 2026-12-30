# Server Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor `server/` into a consistent ESM Express 4 layered architecture (`config/`, `middleware/`, `routes/`, `services/`, `utils/`) with centralized async error handling while preserving all existing endpoints, responses, WebSocket behavior, and Prisma schema.

**Architecture:** Bottom-up incremental refactor keeping the existing test suite (`npm test`) passing after the ESM migration. Shared foundation (`AppError`, `catchAsync`, `errorHandler`, `paths.js`) comes first, followed by ESM standardization across `src/`, `test/`, and `scripts/`, then extracting oversized route handlers (`configRoutes.js`, `sessionRoutes.js`, `photoRoutes.js`) into pure services and wiring `app.js` / `index.js`.

**Tech Stack:** Node.js (ESM), Express `^4.19.2`, Prisma `^5.14.0`, Multer `^1.4.5-lts.1`, ws `8.23.2`, qrcode `^1.5.3`, dotenv `^16.4.5`, cors `^2.8.5`, `node --test`, Supertest `^7.0.0`.

**Spec:** `docs/superpowers/specs/2026-12-30-server-refactor-design.md`

## Global Constraints
- Express stays on `^4.19.2` (no Express 5 upgrade); async rejections must flow through `catchAsync` into `errorHandler`.
- Error JSON shape stays `{ error: string }` for operational errors and 500s.
- Module system across all of `server/` (`src/`, `test/`, `scripts/`) is ESM with `"type": "module"` in `server/package.json` and explicit `.js` extensions on relative imports.
- Do not modify `server/prisma/schema.prisma`, `client/`, or the WebSocket protocol in `printAgentHub.js`.
- Do not introduce speculative abstractions (no generic repository pattern or DI container).
- Preserve all HTTP routes (`/api/*`, `/uploads/*`, `/frames/*`, `/health`, `/api/health/db`, `/api/admin/settings`), `uploads/` layout (`photos`, `frames`, `media`, `foto` symlink), and `client/dist` SPA fallback.

## Review Focus
1. **Path traversal on download/upload filenames** (e.g., `../../.env`) — must be sanitized with `path.basename` in `config/paths.js` and never escape `uploadsDir`.
2. **Async route throwing operational `AppError(msg, 404)`** — must return HTTP 404 with `{ error: msg }`, not hang or crash the process.
3. **Unexpected non-operational error in production (`NODE_ENV=production`)** — must return HTTP 500 with generic `{ error: ... }` and no stack trace leaked in the JSON body.
4. **Missing optional config file (`landing_config.json` / `frames_config.json`)** — fallback must log a warning instead of crashing or silently swallowing malformed JSON.
5. **ESM entry compatibility** — `server/src/index.js` and `npm test` must run cleanly under `"type": "module"` without `ReferenceError: require is not defined` or `__dirname is not defined`.

---

## File Structure Map

**Create:**
- `server/src/utils/appError.js` — `AppError` operational error class
- `server/src/utils/catchAsync.js` — Express 4 async handler wrapper
- `server/src/middleware/errorHandler.js` — centralized Express 4 error middleware
- `server/src/middleware/upload.js` — shared Multer config extracted from `photoRoutes.js`
- `server/src/config/paths.js` — single source of truth for upload/static/dist paths and safe file lookup
- `server/src/services/configService.js` — config DB + async FS logic extracted from `configRoutes.js` and `app.js`
- `server/src/services/photoService.js` — photo/chunk/video logic extracted from `photoRoutes.js`
- `server/src/services/sessionService.js` — session listing/deletion logic extracted from `sessionRoutes.js`
- `server/test/errorHandling.test.js` — unit tests for `AppError`, `catchAsync`, `errorHandler`
- `server/test/paths.test.js` — unit tests for `config/paths.js` safe resolution

**Modify:**
- `server/package.json` — add `"type": "module"`
- `server/src/db.js`, `server/src/index.js`, `server/src/app.js` — ESM + `paths.js` + `errorHandler` + `unhandledRejection`
- `server/src/services/eventService.js`, `printAgentHub.js`, `qrService.js` — ESM conversion
- `server/src/routes/configRoutes.js`, `sessionRoutes.js`, `photoRoutes.js`, `eventRoutes.js`, `printRoutes.js`, `cameraTetherRoutes.js` — thin ESM handlers using `catchAsync` and services
- `server/test/*.test.js`, `server/test/cleanup.js`, `server/test/testHelper.js`, `server/scripts/syncExistingPhotosToDb.js` — ESM conversion

**Delete:**
- Duplicate unused lockfile (`server/bun.lock` or `server/package-lock.json`, verified against `server/Dockerfile` and root scripts first).

---

### Task 1: Add ESM Error-Handling Foundation (`AppError`, `catchAsync`, `errorHandler`)

**Files:**
- Create: `server/src/utils/appError.js`
- Create: `server/src/utils/catchAsync.js`
- Create: `server/src/middleware/errorHandler.js`
- Test: `server/test/errorHandling.test.js`

**Interfaces:**
- Produces:
  - `export class AppError extends Error` with `constructor(message, statusCode)` setting `this.statusCode`, `this.isOperational = true`.
  - `export function catchAsync(fn)` returning `(req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)`.
  - `export function errorHandler(err, req, res, next)` returning JSON `{ error: string }`.

- [ ] **Step 1: Write failing tests in `server/test/errorHandling.test.js`**

Test:
- `AppError('Not found', 404)` sets `statusCode === 404`, `isOperational === true`, `message === 'Not found'`.
- `catchAsync` forwards rejected async errors to `next(err)`.
- `errorHandler` returns `{ error: 'Missing' }` with status `404` for `AppError('Missing', 404)`.
- `errorHandler` in `NODE_ENV=production` returns status `500` with no `stack` property for non-operational `Error('db boom')`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/errorHandling.test.js`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `appError.js`, `catchAsync.js`, and `errorHandler.js`**

Keep each file focused and ESM-exported (`export class AppError`, `export function catchAsync`, `export function errorHandler`).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/errorHandling.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/utils/appError.js server/src/utils/catchAsync.js server/src/middleware/errorHandler.js server/test/errorHandling.test.js
git commit -m "add AppError, catchAsync, and centralized errorHandler"
```

---

### Task 2: Centralize Path Resolution (`src/config/paths.js`)

**Files:**
- Create: `server/src/config/paths.js`
- Test: `server/test/paths.test.js`

**Interfaces:**
- Produces: `uploadsDir`, `framesDir`, `mediaDir`, `photosDir`, `clientDistDir`, `ensureUploadDirs()`, `resolveUploadFile(filename)`.

- [ ] **Step 1: Write failing tests in `server/test/paths.test.js`**

Test:
- `resolveUploadFile('../../.env')` strips directory segments with `path.basename` and only checks inside `uploadsDir` subdirectories (`photos`, `uploads`, `frames`, `media`).
- `resolveUploadFile('nonexistent.jpg')` returns `null`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/paths.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/src/config/paths.js`**

Move path logic from `server/src/app.js:24-46` into `src/config/paths.js` using `fileURLToPath(import.meta.url)` and `path.dirname`. Log symlink errors with `console.warn` instead of empty `catch (_) {}`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/paths.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/config/paths.js server/test/paths.test.js
git commit -m "centralize upload and static path resolution in config/paths.js"
```

---

### Task 3: Standardize `server/` to ESM (`"type": "module"`)

**Files:**
- Modify: `server/package.json`
- Modify: `server/src/db.js`, `server/src/index.js`, `server/src/services/eventService.js`, `server/src/services/printAgentHub.js`, `server/src/services/qrService.js`
- Modify: `server/src/routes/photoRoutes.js`, `server/src/routes/sessionRoutes.js`, `server/src/routes/printRoutes.js`
- Modify: `server/test/*.js`, `server/scripts/syncExistingPhotosToDb.js`

- [ ] **Step 1: Add `"type": "module"` to `server/package.json`**
- [ ] **Step 2: Convert remaining CJS files in `server/src/`, `server/test/`, and `server/scripts/` to ESM**

Use explicit `.js` extensions on all relative imports and replace `__dirname` with `path.dirname(fileURLToPath(import.meta.url))`. Keep existing exports compatible with `app.js` and tests.
- [ ] **Step 3: Run full test suite**

Run: `cd server && npm test`
Expected: All existing tests pass under ESM.
- [ ] **Step 4: Commit**

```bash
git add server/package.json server/src/ server/test/ server/scripts/
git commit -m "standardize server package on ESM"
```

---

### Task 4: Extract `configService.js` and Clean Up `configRoutes.js` & `app.js`

**Files:**
- Create: `server/src/services/configService.js`
- Modify: `server/src/routes/configRoutes.js`
- Modify: `server/src/app.js`

**Interfaces:**
- Consumes: `prisma` from `../db.js`, `AppError` from `../utils/appError.js`, `catchAsync` from `../utils/catchAsync.js`, `paths.js`.
- Produces: Pure async config read/write helpers used by both `configRoutes.js` and `/api/admin/settings` in `app.js`.

- [ ] **Step 1: Extract DB + async `fs.promises` config logic into `server/src/services/configService.js`**

Replace `readFileSync`/`writeFileSync` with `fs.promises` and replace empty `catch (_) {}` blocks with `console.warn` on optional fallback misses.
- [ ] **Step 2: Slim `server/src/routes/configRoutes.js` using `catchAsync` and `configService`**
- [ ] **Step 3: Update `server/src/app.js` to use `configService` for `/api/admin/settings` and `paths.js` for `/uploads` & download**
- [ ] **Step 4: Run `cd server && npm test`**

Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add server/src/services/configService.js server/src/routes/configRoutes.js server/src/app.js
git commit -m "extract configService and replace sync FS/empty catch blocks"
```

---

### Task 5: Extract `sessionService.js`, `photoService.js`, and Shared `middleware/upload.js`

**Files:**
- Create: `server/src/middleware/upload.js`
- Create: `server/src/services/sessionService.js`
- Create: `server/src/services/photoService.js`
- Modify: `server/src/routes/sessionRoutes.js`
- Modify: `server/src/routes/photoRoutes.js`
- Modify: `server/src/routes/cameraTetherRoutes.js` (replace `writeFileSync` with `fs.promises.writeFile`)

- [ ] **Step 1: Move Multer configuration into `server/src/middleware/upload.js`**
- [ ] **Step 2: Extract session listing/deletion logic into `server/src/services/sessionService.js`**

Replace empty `catch (_) {}` blocks in directory scanning with `console.warn`.
- [ ] **Step 3: Extract photo/chunk/video persistence logic into `server/src/services/photoService.js`**
- [ ] **Step 4: Slim `sessionRoutes.js`, `photoRoutes.js`, and `cameraTetherRoutes.js` with `catchAsync` and async FS**
- [ ] **Step 5: Run `cd server && npm test`**

Expected: PASS.
- [ ] **Step 6: Commit**

```bash
git add server/src/middleware/upload.js server/src/services/sessionService.js server/src/services/photoService.js server/src/routes/
git commit -m "extract sessionService, photoService, and shared upload middleware"
```

---

### Task 6: Wire `errorHandler`, `unhandledRejection`, and Lockfile Cleanup

**Files:**
- Modify: `server/src/app.js` (mount `errorHandler` last after 404 handler)
- Modify: `server/src/index.js` (add `process.on('unhandledRejection', ...)` graceful shutdown)
- Delete: unused duplicate lockfile (check `server/Dockerfile` first)

- [ ] **Step 1: Mount `errorHandler` at the bottom of `server/src/app.js`**
- [ ] **Step 2: Add `unhandledRejection` listener to `server/src/index.js`**
- [ ] **Step 3: Check `server/Dockerfile` for `npm` vs `bun` usage and remove the unused lockfile**
- [ ] **Step 4: Run full verification gate**

Run: `cd server && npm test`
Expected: All existing and new tests pass cleanly.
- [ ] **Step 5: Commit**

```bash
git add server/src/app.js server/src/index.js
git commit -m "wire centralized errorHandler, unhandledRejection, and clean up lockfile"
```
