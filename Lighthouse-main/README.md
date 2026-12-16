# Lighthouse — Observable Universe Scale Explorer

<!-- LIGHTHOUSE_VERSION_START -->
> **Version**: `v1.2.0` · **Updated**: 2026-12-15
<!-- LIGHTHOUSE_VERSION_END -->

**Lighthouse** is a full-stack real-time 3D astrophysical simulation, orbital astrodynamics workbench, local-first IndexedDB vector RAG engine, multi-API scientific observatory, and autonomous Gemini expansion platform built on **React 19, TypeScript, Express, Three.js WebGL2, and `@google/genai`**.

---

## Key Innovations & Technologies

1. **20+ Orders-of-Magnitude Logarithmic Floating-Origin 3D Engine (`10^-9.6 ly` to `10^11.2 ly`)**
   - Smoothly zooms from planetary close-ups (`km`) across the Sol System (`AU`), Nearby Stars (`ly`), Milky Way (`kly`), Local Group (`Mly`), and Cosmic Web (`Gly`) without floating-point Z-fighting.
   - True 1:1 physical planetary and stellar scaling (`Sol = 696,340 km`, `Earth = 6,371 km`) paired with dynamic per-body safe orbital zoom perimeters (e.g., `10^-6.4 ly` floor for Sol, event-horizon clearance for black holes).
2. **10 Custom Procedural GLSL Shaders & Exotic Cosmic Phenomena**
   - Relativistic **black holes** with event horizon shadows, Keplerian Doppler-beamed accretion disks, and Einstein gravitational lensing photon rings (`Sagittarius A*`, `Cygnus X-1`, `M87*`, `TON 618`).
   - **Quasars & AGN** with twin collimated synchrotron jets (`3C 273`, `3C 48`, `J0313-1806`).
   - **Volumetric nebulae, dark molecular gas clouds, pulsars, and supernova remnants** built from 5-plane intersecting FBM volumes, embedded young star clusters, rotating magnetic lighthouse beams, and filamentary expanding shockwaves.
3. **Dual-Mode 3D Orbital Astrodynamics & 1PN General Relativity**
   - Switch live between an **Analytical 3D Keplerian Solver** (8-iteration Newton-Raphson eccentric anomaly solver) and a **Symplectic Velocity-Verlet N-Body Gravitational Integrator** with center-of-momentum reflex velocity on Sol, adaptive sub-stepping, First-Order Post-Newtonian (1PN) General Relativity perihelion precession, and interactive Jupiter mass perturbation experiments.
4. **Local-First IndexedDB v2 RAG & 2D/3D Astrophysical Similarity Mapping**
   - Persists the entire astronomical catalog, 18-dimensional deterministic physical vectors, `gemini-embedding-2` semantic vectors, ingestion audit logs, and live observatory dossiers directly in browser IndexedDB (`LighthouseUniverseRAG_v1`, schema v2).
   - Projects catalog similarity via exact **2-component centered PCA with Hotelling deflation** (`SimilarityMap2D`) and live **3D Similarity Constellation** overlays in the WebGL viewport.
5. **Zero-Key Multi-API Public Astronomy Suite & Auto-Cached Live Dossiers**
   - Server-side allowlisted connectors to **CDS SIMBAD TAP**, **SDSS Spectroscopic QSOs (GAVO TAP)**, **GAVO OpenNGC TAP**, **Wikidata Planetary OpenData (SPARQL)**, **NASA Exoplanet Archive TAP**, **NASA JPL Small-Body Database**, **NASA Image & Video Library**, and **Wikipedia REST Summary API**.
   - Auto-fetches a multi-source dossier whenever any body is inspected and folds cached knowledge directly into RAG retrieval and vector synthesis.
6. **Dual Autonomous Gemini Automation Engines**
   - **Autonomous Catalog Expansion Cron Agent** (`server/cronAgent.ts`): Runs on a configurable 0.5h–24h loop across 7 astrophysical focus domains to expand the catalog with verified objects.
   - **Autonomous Documentation & Versioning Engine** (`server/docsAutomation.ts` + `scripts/docs-sync.ts`): Scans the codebase for undocumented modules, routes, shaders, and stale docs, automatically fills documentation gaps (creating or updating Markdown docs & READMEs), and maintains SemVer versioning across `package.json`, `CHANGELOG.md`, `README.md`, and `/docs/version.json`.

---

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Configure `GEMINI_API_KEY` in `.env` (or platform Secrets) to enable `gemini-embedding-2` indexing, RAG synthesis, autonomous catalog expansion, and Gemini-assisted documentation gap filling.

### Useful Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start full-stack Express + Vite middleware dev server on port 3000 |
| `npm run build` | Build production frontend bundle (`dist/`) |
| `npm run lint` | Run strict TypeScript typechecking (`tsc --noEmit`) |
| `npm run docs:audit` | Scan codebase vs `/docs` and report undocumented modules, routes, shaders, or stale docs |
| `npm run docs:sync` | Automatically fill detected documentation gaps, create/update docs & READMEs, and sync version hashes |
| `npm run docs:release` | Run gap fill + bump semantic version (`minor`), update `CHANGELOG.md`, and refresh doc headers |

---

## Gameplay Simulation Foundation (v1.0.2)

A first deterministic gameplay-simulation layer has been added under `src/simulation/` without replacing the existing astronomical coordinate and orbital-physics systems:

- Fixed-step simulation kernel with bounded catch-up after tab suspension.
- Separate game-scale sphere collision/contact resolution and basic entity movement.
- Needs-driven NPC baseline state machine (idle, travel, work, rest) with community-reference validation.
- Validated atomic community trade settlement with treasury and inventory checks.

**Integration status:** these are standalone primitives, not yet connected to `UniverseEngine`, player input, scene collision meshes, persistent world storage, or a rendered NPC/civilization UI. They establish a typed foundation; they do not represent a completed game layer.

## Documentation Suite (`/docs`)

| Document | Focus |
| :--- | :--- |
| [`docs/README.md`](docs/README.md) | Master Documentation Index, module-to-doc coverage map, and automation guide |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Full-stack architecture, data flows, trust boundaries, and performance budgets |
| [`docs/RENDERING_AND_SHADERS.md`](docs/RENDERING_AND_SHADERS.md) | Logarithmic 3D scale engine, WebGL2 post-processing, procedural PBR textures, and all 10 GLSL shaders |
| [`docs/ASTROPHYSICS_AND_PHYSICS_ENGINE.md`](docs/ASTROPHYSICS_AND_PHYSICS_ENGINE.md) | Keplerian 3D math, Velocity-Verlet N-body integrator, 1PN General Relativity, and ΛCDM redshift integrals |
| [`docs/EXOTIC_PHENOMENA_AND_CATALOG.md`](docs/EXOTIC_PHENOMENA_AND_CATALOG.md) | Black holes, quasars, nebulae, gas clouds, pulsars, SNRs, and the complete `CatalogObject` schema |
| [`docs/INDEXEDDB_RAG_AND_SIMILARITY.md`](docs/INDEXEDDB_RAG_AND_SIMILARITY.md) | IndexedDB v2 store, 18D physical vectors, `gemini-embedding-2`, 2D PCA projection, and RAG synthesis |
| [`docs/DATA_INGESTION_AND_APIS.md`](docs/DATA_INGESTION_AND_APIS.md) | Express REST API reference and all zero-key scientific public astronomy connectors |
| [`docs/AUTONOMOUS_AGENTS_AND_AUTOMATION.md`](docs/AUTONOMOUS_AGENTS_AND_AUTOMATION.md) | Gemini catalog expansion cron agent & automated documentation + semantic versioning engine |
| [`docs/UX_AND_TOUCH_CONTROLS.md`](docs/UX_AND_TOUCH_CONTROLS.md) | Spatial Observatory HUD, touch gestures, mobile bottom sheet, Zen Mode, and live dossier viewer |
| [`CHANGELOG.md`](CHANGELOG.md) | Semantic version release history |
