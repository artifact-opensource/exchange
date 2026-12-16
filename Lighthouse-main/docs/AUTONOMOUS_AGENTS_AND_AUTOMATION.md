# Lighthouse — Autonomous Agents, Scheduling & Documentation Automation

> **Module ownership**: `server/cronAgent.ts`, `server/geminiService.ts`, `server/docsAutomation.ts`, `scripts/docs-sync.ts`, `server.ts`  
> **Primary Innovations**: Dual autonomous server-side agent architecture: (1) an astrophysics **Catalog Expansion Cron Agent** that discovers and validates new real celestial objects on a configurable loop, and (2) a **Self-Healing Documentation & SemVer Versioning Automation Engine** that scans the live codebase, detects missing/stale documentation, auto-generates or patches Markdown files, and maintains synchronized Semantic Versioning across `package.json`, `CHANGELOG.md`, `README.md`, and `docs/`.

---

## 1. Autonomous Astrophysics Catalog Expansion Agent (`server/cronAgent.ts`)

`CatalogExpansionCronAgent` runs inside the Express backend (`catalogCronAgent` singleton) to expand Lighthouse's IndexedDB catalog continuously without manual intervention:

- **Configurable Focus Domains (`AgentFocusDomain`)**:
  - `auto_balance`: Automatically inspects existing catalog coverage and selects underrepresented cosmic regimes.
  - `habitable_exoplanets`: Confirmed temperate rocky worlds and multi-planet exoplanet systems.
  - `black_holes_quasars`: Observed stellar/supermassive black holes, blazars, and high-redshift quasars.
  - `nebulae_pulsars`: Ionized emission/planetary nebulae, dark molecular gas fields, pulsars, and supernova remnants.
  - `deep_sky_nebulae`, `extragalactic_clusters`, `solar_minor_bodies`.
- **Scheduling Controls**:
  - Enable/disable toggle (`enabled`), configurable cadence (`intervalHours`: `0.5 h`, `1 h`, `2 h`, `6 h`, `12 h`, `24 h`), and instant manual trigger (`POST /api/agent/run-now`).
  - Tracks `knownNames` synchronized from the client catalog to avoid duplicate discoveries.
- **Grounded Generation (`discoverCatalogExpansions`)**:
  - Uses `gemini-4-hydrogen` with structured JSON output schema validation (`server/geminiService.ts`) to return real astronomical discoveries with J2000 coordinates, physical specs, orbital parameters (where applicable), and provenance tags.
  - Exposes live state via `GET /api/agent/status`, `GET /api/agent/discoveries`, `POST /api/agent/config`, and `POST /api/agent/run-now`.

---

## 1B. Rate-Limited Progressive Observatory Harvester (`server/progressiveHarvester.ts`)

`ProgressiveAstronomyHarvester` (`progressiveHarvester` singleton) automates continuous, cursor-paginated ingestion across all 11 live public observatory streams so Lighthouse gradually expands its 3D star map and fills in missing physical metadata without violating upstream rate limits:

- **Cursor-Paginated Streams & Cooldowns**:
  - Tracks persistent per-source cursors (`maxParallaxMas` for Gaia DR3, `lastSpecObjId` for SDSS DR18, `maxMajAxDeg` for OpenNGC, `maxNbref` for SIMBAD, `minDistPc` for NASA Exoplanets, `offset` for JPL SBDB/CNEOS/Horizons), per-source cooldown minutes, and exponential error backoff (`min(60m, cooldown * 2^errors)`).
  - Persists checkpoints, newly discovered nodes, per-body metadata patches, and auto-harvested dossiers to disk (`lighthouse-progressive-harvester-v1.json`) and synchronizes delta updates to browser IndexedDB via `GET /api/harvester/sync`.
- **Missing-Body Metadata & Dossier Gap-Filler (`body_enrichment`)**:
  - Inspects registered catalog bodies (`POST /api/harvester/register-catalog`) for missing fields (`tempK`, `luminositySolar`, `radiusKm`, `radialVelKmS`, `apparentMag`, `spectralClass`, `distanceLy`, `redshift`, or uncached dossiers) and enriches batches via SIMBAD TAP, NASA/IPAC NED, Wikidata, Aladin HiPS2FITS, Wikipedia, and NASA Image Library.
- **Endpoints & Controls**:
  - `GET /api/harvester/status` — Live scheduler state, per-source cursor positions, next due timestamps, and cycle history.
  - `GET /api/harvester/sync` — Delta synchronization of newly harvested catalog objects, body metadata patches, and cached dossiers.
  - `POST /api/harvester/register-catalog` — Reports known catalog bodies and missing-metadata candidate queues from the browser client.
  - `POST /api/harvester/config` — Configures `enabled`, `cadenceMinutes` (5–240 min, default 15 min), and `maxStreamsPerTick`.
  - `POST /api/harvester/run-now` & `POST /api/harvester/run-source` — Executes an immediate scheduled tick or targeted single-stream cursor pull.

---

## 2. Automated Documentation Gap-Filling & SemVer Versioning Engine (`server/docsAutomation.ts`)

Lighthouse includes a first-class engineering documentation automation system accessible both from the **CLI** (`scripts/docs-sync.ts`) and live inside the **Lighthouse Workbench → Docs tab** via Express `/api/docs/*` APIs.

### 2.1 Codebase Introspection & SHA-256 Drift Detection
`scanCodebaseSnapshot()` walks `src/`, `server/`, `server.ts`, and `docs/` using pure Node `fs` + `crypto` (zero shell execution) to extract:
- Every TypeScript/TSX source module and its exported functions/classes/types.
- Every Express `/api/*` HTTP endpoint (`GET`/`POST`/`PUT`/`DELETE`).
- Every custom WebGL2 GLSL shader factory (`create*Material` in `src/engine/shaders.ts`).
- Deterministic SHA-256 content hashes for all tracked source and documentation files compared against `docs/version.json`.

### 2.2 Automated Gap Classification (`analyzeDocumentationGaps`)
The auditor classifies five concrete documentation gaps and computes an overall **Documentation Coverage %**:
1. **`missing_doc`**: Expected core architecture/domain document or directory README does not exist yet.
2. **`undocumented_route`**: An Express `/api/*` endpoint in `server.ts` is not referenced in `/docs/*.md`.
3. **`undocumented_shader`**: A shader factory in `src/engine/shaders.ts` is missing from `docs/RENDERING_AND_SHADERS.md`.
4. **`undocumented_module`**: A source module under `src/` or `server/` is not referenced in `/docs/*.md`.
5. **`stale_doc`**: Tracked source modules mapped to a documentation file changed SHA-256 hash since the last synced version in `docs/version.json`.

### 2.3 Auto-Fill Gap Engine (`autoFillDocumentationGaps`)
When triggered via `npm run docs:sync`, `POST /api/docs/sync`, or the scheduled loop:
- **Deterministic Structural Sync**: Automatically creates any missing documents or READMEs, refreshes auto-managed inventory blocks (`<!-- LIGHTHOUSE_AUTO_INVENTORY_START -->...<!-- LIGHTHOUSE_AUTO_INVENTORY_END -->`), and updates SHA-256 fingerprints in `docs/version.json`.
- **Gemini-Powered Deep Technical Authoring**: When `GEMINI_API_KEY` is configured, invokes `gemini-4-hydrogen` server-side with the actual modified/undocumented source files to draft accurate, publication-grade Markdown prose explaining newly added APIs, shaders, physics equations, or modules—patching existing docs or authoring brand-new domain guides cleanly.

### 2.4 Synchronized Semantic Versioning (`bumpVersionAndChangelog`)
Supports `auto`, `patch`, `minor`, and `major` SemVer bumps (`npm run docs:release` or `POST /api/docs/bump`):
- Auto-calculates SemVer bump level when set to `auto` (`minor` when new routes/shaders/modules/docs are added; `patch` for doc updates or drift fixes).
- Atomically updates:
  1. `package.json` (`"version"`)
  2. `docs/version.json` (version, timestamp, file SHA-256 manifest, coverage score, history log)
  3. `CHANGELOG.md` (prepends a Keep-a-Changelog dated release section)
  4. `README.md` & `docs/README.md` (updates version badges between `<!-- LIGHTHOUSE_VERSION_START -->` and `<!-- LIGHTHOUSE_VERSION_END -->` markers)

### 2.5 Background Documentation Watcher & CLI Commands
- **npm Scripts**:
  - `npm run docs:audit` — Runs a read-only gap audit and prints JSON/table coverage report.
  - `npm run docs:sync` — Detects gaps, auto-fills missing/stale documentation, and updates `docs/version.json`.
  - `npm run docs:release` — Runs gap sync + automatic SemVer bump + `CHANGELOG.md` release entry.
- **Express API Endpoints**:
  - `GET /api/docs/status` — Current SemVer, coverage %, detected gaps, doc inventory, and scheduler config.
  - `GET /api/docs/file?path=...` — Safe confined reader returning raw Markdown/JSON for any `/docs/*`, `README.md`, or `CHANGELOG.md`.
  - `POST /api/docs/scan` — Forces a fresh codebase + hash drift audit.
  - `POST /api/docs/sync` — Runs automated gap-filling (optionally with `bump: 'auto' | 'patch' | 'minor'`).
  - `POST /api/docs/bump` — Performs a targeted SemVer release bump and changelog update.
  - `POST /api/docs/config` — Configures the optional background documentation sync scheduler (`enabled`, `intervalHours`).

### 2.6 Filesystem Security Confinement
Every read and write performed by `server/docsAutomation.ts` normalizes paths via `path.resolve()` and verifies strict containment within `<workspace>/docs/` (`.md` and `.json` files only) or an explicit root allowlist (`README.md`, `CHANGELOG.md`, `package.json`). Arbitrary path traversal, symlink escapes, and shell command execution are strictly forbidden.

<!-- LIGHTHOUSE_AUTO_DOCS_AUTONOMOUS_AGENTS_AND_AUTOMATION_MD_START -->
## Auto-Synced Coverage Notes (2026-12-12)

- **server/progressiveHarvester.ts** (`undocumented_module`): Source module "server/progressiveHarvester.ts" is not referenced in any documentation file.
<!-- LIGHTHOUSE_AUTO_DOCS_AUTONOMOUS_AGENTS_AND_AUTOMATION_MD_END -->
