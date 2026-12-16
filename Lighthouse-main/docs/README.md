# Lighthouse Documentation Hub

<!-- LIGHTHOUSE_VERSION_START -->
> **Version**: `v1.2.0` · **Updated**: 2026-12-15
<!-- LIGHTHOUSE_VERSION_END -->

Welcome to the master technical documentation suite for **Lighthouse**. Every architectural subsystem, mathematical model, custom GLSL shader, scientific API connector, IndexedDB RAG schema, and autonomous agent is documented here and continuously validated by Lighthouse's built-in **Documentation & Semantic Versioning Automation Engine**.

---

## Document Directory

| Document | Scope & Covered Source Modules |
| :--- | :--- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Full-stack topology, React + Express + Three.js lifecycle, security boundaries (`server.ts`, `src/App.tsx`, `src/main.tsx`, `vite.config.ts`, `metadata.json`) |
| [RENDERING_AND_SHADERS.md](RENDERING_AND_SHADERS.md) | WebGL2 renderer, floating-origin logarithmic scale engine, 1:1 physical scaling, post-processing, procedural PBR textures, and all 10 GLSL shaders (`src/engine/UniverseEngine.ts`, `src/engine/shaders.ts`, `src/engine/proceduralTextures.ts`) |
| [ASTROPHYSICS_AND_PHYSICS_ENGINE.md](ASTROPHYSICS_AND_PHYSICS_ENGINE.md) | 3D Keplerian solver, Velocity-Verlet N-body integrator, 1PN General Relativity, J2000 coordinate transforms, ΛCDM redshift distance (`src/physics/orbitalPhysics.ts`) |
| [EXOTIC_PHENOMENA_AND_CATALOG.md](EXOTIC_PHENOMENA_AND_CATALOG.md) | Complete `CatalogObject` & `ObjectDossier` schema, 17 cosmic categories, all seeded Sol/exoplanet/exotic objects, and 3D volumetric assemblies (`src/types/astronomy.ts`, `src/data/seedCatalog.ts`) |
| [INDEXEDDB_RAG_AND_SIMILARITY.md](INDEXEDDB_RAG_AND_SIMILARITY.md) | IndexedDB v2 store, auto-migration, 18D physical feature vectors, `gemini-embedding-2`, 2D centered PCA, 3D similarity links, and RAG synthesis (`src/rag/indexedDbStore.ts`, `src/rag/similarityEngine.ts`, `src/components/SimilarityMap2D.tsx`) |
| [DATA_INGESTION_AND_APIS.md](DATA_INGESTION_AND_APIS.md) | Express `/api/*` REST reference and all 8 zero-key external public astronomy APIs (`server.ts`, `server/astronomyIngestion.ts`) |
| [AUTONOMOUS_AGENTS_AND_AUTOMATION.md](AUTONOMOUS_AGENTS_AND_AUTOMATION.md) | Autonomous Gemini Catalog Expansion Cron Agent and the Self-Updating Documentation & Versioning Automation Engine (`server/cronAgent.ts`, `server/geminiService.ts`, `server/docsAutomation.ts`, `scripts/docs-sync.ts`) |
| [UX_AND_TOUCH_CONTROLS.md](UX_AND_TOUCH_CONTROLS.md) | Observatory HUD, 44px touch targets, pinch/orbit/pan gestures, mobile bottom sheet, Zen Mode, and Live Dossier UI (`src/components/ObservatoryHud.tsx`, `src/components/BottomControlDock.tsx`, `src/components/WorkbenchDrawer.tsx`, `src/index.css`) |
| [version.json](version.json) | Machine-readable SemVer manifest, SHA-256 source hashes for staleness tracking, and release audit history |

---

## Automated Documentation & Versioning Workflow

Lighthouse maintains its own documentation and semantic version automatically through three interfaces:

1. **In-App Docs Workbench**: Open the **Docs** tab in the top-right Lighthouse navigation bar to browse every document, view real-time gap diagnostics, click **Auto-Fill Gaps & Sync Docs**, or trigger a semantic version bump.
2. **CLI Automation**:
   - `npm run docs:audit` — Scans `src/` and `server/` to detect undocumented modules, API routes, GLSL shaders, missing READMEs, or stale docs whose source SHA-256 hashes changed.
   - `npm run docs:sync` — Automatically fills all detected gaps (creating new docs/READMEs or appending missing technical sections via Gemini + deterministic AST metadata) and updates `docs/version.json`.
   - `npm run docs:release` — Executes gap fill, increments SemVer in `package.json`, prepends a release entry to `CHANGELOG.md`, and refreshes version headers across `README.md` and `docs/README.md`.
3. **Background Server Loop**: Configured via `POST /api/docs/config` to periodically audit documentation coverage and automatically sync gaps on a configurable schedule.

<!-- LIGHTHOUSE_AUTO_INVENTORY_START -->
## Automated Live Codebase Inventory

- **Tracked Source Modules**: 30
- **Express API Routes**: 30
- **Custom WebGL2 GLSL Shaders**: 11
- **Documentation Files**: 12

### Verified Express Endpoints
- `GET /api/agent/discoveries`
- `GET /api/agent/status`
- `GET /api/docs/file`
- `GET /api/docs/status`
- `GET /api/harvester/status`
- `GET /api/harvester/sync`
- `GET /api/health`
- `POST /api/agent/config`
- `POST /api/agent/run-now`
- `POST /api/docs/bump`
- `POST /api/docs/config`
- `POST /api/docs/scan`
- `POST /api/docs/sync`
- `POST /api/dossier`
- `POST /api/harvester/config`
- `POST /api/harvester/register-catalog`
- `POST /api/harvester/run-now`
- `POST /api/harvester/run-source`
- `POST /api/ingest/gaia-dr3`
- `POST /api/ingest/jpl-cneos`
- `POST /api/ingest/jpl-horizons`
- `POST /api/ingest/jpl-small-bodies`
- `POST /api/ingest/nasa-exoplanets`
- `POST /api/ingest/noaa-swpc`
- `POST /api/ingest/openngc-nebulae`
- `POST /api/ingest/sdss-quasars`
- `POST /api/ingest/simbad-exotic`
- `POST /api/ingest/sol-opendata`
- `POST /api/rag/embed`
- `POST /api/rag/query`

### Verified Custom GLSL Shader Factories
- `createAccretionDiskMaterial`
- `createAtmosphereMaterial`
- `createCoronaHaloMaterial`
- `createCosmicPointMaterial`
- `createCosmicWarpSkyMaterial`
- `createEinsteinLensingRingMaterial`
- `createPlanetaryRingMaterial`
- `createPulsarBeamMaterial`
- `createRelativisticJetMaterial`
- `createStarPhotosphereMaterial`
- `createVolumetricNebulaMaterial`
<!-- LIGHTHOUSE_AUTO_INVENTORY_END -->
