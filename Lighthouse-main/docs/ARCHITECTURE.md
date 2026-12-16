# Lighthouse — System Architecture

## 1. Architectural Overview

Lighthouse is a full-stack scientific web application designed around **three decoupled execution planes** so that 60 FPS WebGL2 rendering, local-first IndexedDB vector retrieval, and server-side scientific API / Gemini orchestration never block each other.

```text
+-----------------------------------------------------------------------------------+
|                        BROWSER CLIENT (React 19 + Vite 8)                         |
|                                                                                   |
|  +-------------------------------+       +-------------------------------------+  |
|  |   Three.js WebGL2 Canvas      |       |   Observatory HUD & Workbench UI    |  |
|  |   src/engine/UniverseEngine   |<----->|   ObservatoryHud / BottomDock /     |  |
|  |   - 6 Logarithmic Scale Layers|       |   WorkbenchDrawer (4 Tabs)          |  |
|  |   - 10 Custom GLSL Shaders    |       +-----------------+-------------------+  |
|  |   - 3D Kepler / N-Body Engine |                         |                      |
|  +---------------+---------------+                         v                      |
|                  |                       +-------------------------------------+  |
|                  +---------------------->|  IndexedDB v2 RAG & Vector Store    |  |
|                                          |  src/rag/indexedDbStore.ts          |  |
|                                          |  src/rag/similarityEngine.ts        |  |
|                                          |  Stores: catalog, vectors,          |  |
|                                          |          dossiers, ingestion_log    |  |
|                                          +-----------------+-------------------+  |
+------------------------------------------------------------|----------------------+
                                                             | HTTPS JSON (/api/*)
+------------------------------------------------------------v----------------------+
|                      EXPRESS SERVER (server.ts · Port 3000)                       |
|                                                                                   |
|  +------------------------+  +--------------------------+  +-------------------+  |
|  |  Astronomy Ingestion   |  |  Gemini AI & Cron Agent  |  | Docs & Versioning |  |
|  |  server/astronomy      |  |  server/geminiService.ts |  | Automation Engine |  |
|  |  Ingestion.ts          |  |  server/cronAgent.ts     |  | server/docs       |  |
|  |  - SIMBAD TAP          |  |  - gemini-embedding-2    |  | Automation.ts     |  |
|  |  - GAVO SDSS / OpenNGC |  |  - gemini-4-hydrogen     |  | - Gap Detector    |  |
|  |  - Wikidata SPARQL     |  |  - Looped Cron Scheduler |  | - SemVer Bumper   |  |
|  |  - NASA TAP / JPL SBDB |  |                          |  | - Auto Doc Writer |  |
|  |  - NASA Images + Wiki  |  |                          |  |                   |  |
|  +------------------------+  +--------------------------+  +-------------------+  |
+-----------------------------------------------------------------------------------+
```

---

## 2. Technology Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **UI Framework** | React 19 + TypeScript 7 | Declarative Observatory HUD, Workbench Drawer, 2D PCA SVG map |
| **Build & Dev Tooling** | Vite 8 + `tsx` + Tailwind CSS v4 | Fast ESM compilation, `@tailwindcss/vite`, Express middleware integration |
| **3D Graphics Engine** | Three.js `0.187` (WebGL2) | Floating-origin logarithmic cosmic scale engine, post-processing, custom GLSL |
| **Astrodynamics** | Pure TypeScript (`src/physics/orbitalPhysics.ts`) | Analytical 3D Keplerian solver + Symplectic Velocity-Verlet N-Body + 1PN GR |
| **Local Persistence & RAG** | Browser IndexedDB v2 | Zero-latency catalog, 18D + dense semantic vectors, cached dossiers, audit logs |
| **Backend Server** | Express 4 (`server.ts`) | Server-side API proxy, Gemini SDK boundary, cron agents, docs automation |
| **AI & Embeddings** | `@google/genai` (`^3.9.0`) | `gemini-embedding-2` dense vectors, `gemini-4-hydrogen` RAG synthesis, catalog & docs agents |
| **Icons** | `lucide-react` | Crisp minimal observatory iconography |

---

## 3. Repository & Module Map

```text
/
├── server.ts                          # Express HTTP entry point, Vite dev middleware, all /api/* routes
├── server/
│   ├── astronomyIngestion.ts          # 8 zero-key external public astronomy API connectors + live dossier aggregator
│   ├── cronAgent.ts                   # Autonomous looped Gemini catalog expansion scheduler
│   ├── docsAutomation.ts              # Automated documentation gap analyzer, Gemini doc writer, & SemVer bumper
│   └── geminiService.ts               # Server-side @google/genai client (embeddings, RAG synthesis, agents)
├── scripts/
│   └── docs-sync.ts                   # CLI runner for docs:audit, docs:sync, and docs:release
├── src/
│   ├── main.tsx                       # React 19 root mount
│   ├── App.tsx                        # Top-level state orchestration, IndexedDB boot, auto-dossier fetch, API bindings
│   ├── index.css                      # Tailwind v4 global entry, cosmic range slider & custom scrollbar styles
│   ├── types/
│   │   └── astronomy.ts               # Core TypeScript domain types (CatalogObject, ObjectDossier, VectorRecord, etc.)
│   ├── data/
│   │   └── seedCatalog.ts             # Physical constants (AU_IN_LY, KM_IN_AU), baseline Sol/Exo/Exotic catalog
│   ├── physics/
│   │   └── orbitalPhysics.ts          # Coordinate transforms, Newton-Raphson Kepler3D, Velocity-Verlet N-Body + 1PN GR
│   ├── engine/
│   │   ├── UniverseEngine.ts          # Three.js WebGL2 cosmic scale engine, 6 layers, raycasting, touch/mouse controls
│   │   ├── shaders.ts                 # 10 custom GLSL procedural shaders (stars, planets, black holes, nebulae, pulsars)
│   │   └── proceduralTextures.ts      # Zero-asset Canvas PBR equirectangular planetary albedo & cloud textures
│   ├── rag/
│   │   ├── indexedDbStore.ts          # IndexedDB v2 persistence (catalog, vectors, dossiers, logs) & auto-migration
│   │   ├── similarityEngine.ts        # Masked physical observables, TF-IDF + Gemini concept index, completeness scoring
│   │   └── starTravel.ts              # Special-relativistic kinematics & Dijkstra stepping-stone stellar router
│   └── components/
│       ├── ObservatoryHud.tsx         # Minimal top-left metadata & top-right Dossier · Catalog · Docs tabs
│       ├── BottomControlDock.tsx      # Collapsible Zen-mode dock, focus dropdown, scale scrubber, simulation popover
│       ├── WorkbenchDrawer.tsx        # Unified drawer (Dossier, Catalog [Search, Map, Travel, Feeds], Docs)
│       ├── KnowledgeMapView.tsx       # H-R Thermal-Luminosity, All-Sky Aitoff completeness, Concept Graph
│       └── StarTravelPanel.tsx        # Relativistic Star Travel calculator, route presets & 3D flight controls
└── docs/                              # Self-maintaining technical documentation library & version.json manifest
```

---

## 4. Security Architecture & Trust Boundaries

1. **Server-Only Secret Isolation**: `GEMINI_API_KEY` is accessed exclusively inside `server/geminiService.ts` and `server/docsAutomation.ts` via `process.env.GEMINI_API_KEY`. It is never bundled into Vite client code or exposed in any browser payload or UI input.
2. **Allowlisted Upstream Proxying**: Every external astronomy connector in `server/astronomyIngestion.ts` targets hardcoded HTTPS scientific hosts (`simbad.harvard.edu`, `dc.g-vo.org`, `query.wikidata.org`, `exoplanetarchive.ipac.caltech.edu`, `ssd-api.jpl.nasa.gov`, `images-api.nasa.gov`, `en.wikipedia.org`). No user-supplied URLs are fetched, preventing server-side request forgery. All upstream calls use `AbortSignal.timeout(...)` and `Promise.allSettled`.
3. **Strict Input Sanitization**: ADQL string literals in SIMBAD lookups are stripped of unsafe characters via `escapeAdqlString()`. Dynamic image/page links returned from third-party APIs are validated with `isSafeHttpsUrl()` to enforce `https:` before reaching React attributes.
4. **Filesystem Path Confinement**: The Documentation Automation Engine (`server/docsAutomation.ts`) normalizes every requested path with `path.resolve()` and restricts reads/writes strictly to `<workspace>/docs/` (`.md` / `.json`) or the explicit root allowlist (`README.md`, `CHANGELOG.md`, `package.json`), blocking path traversal and arbitrary file access.
5. **Safe Rendering**: All React components use native text bindings rather than raw HTML injection.

---

## 5. Runtime Performance Design

- **Zero-GC Render Loop**: `UniverseEngine.tick()` reuses module-level `THREE.Vector3` scratchpads (`_tmpVec`, `_focusTarget`, `_focusCurrent`, `_posA`, `_posB`) to avoid frame-time garbage collection pauses.
- **Zero `backdrop-blur` Over WebGL**: All HUD and drawer panels use opaque/high-opacity dark obsidian surfaces (`bg-[#080c16]/95`) so the browser compositor never re-blurs the 60 FPS WebGL2 framebuffer.
- **Adaptive Software-WebGL Detection**: `detectSoftwareWebGL()` inspects `UNMASKED_RENDERER_WEBGL`; on software renderers (`SwiftShader`, `llvmpipe`), Lighthouse automatically bypasses `UnrealBloomPass` and scales pixel ratio down to maintain interactive frame rates.
- **Telemetry Throttling**: React HUD telemetry updates are pushed from `UniverseEngine` at ~10 Hz rather than 60 Hz, isolating React reconciliation from WebGL animation frames.

<!-- LIGHTHOUSE_AUTO_DOCS_ARCHITECTURE_MD_START -->
## Auto-Synced Coverage Notes (2026-12-12)

- **GET /api/harvester/status** (`undocumented_route`): Express endpoint "GET /api/harvester/status" is not documented in /docs.
- **GET /api/harvester/sync** (`undocumented_route`): Express endpoint "GET /api/harvester/sync" is not documented in /docs.
- **POST /api/harvester/config** (`undocumented_route`): Express endpoint "POST /api/harvester/config" is not documented in /docs.
- **POST /api/harvester/register-catalog** (`undocumented_route`): Express endpoint "POST /api/harvester/register-catalog" is not documented in /docs.
- **POST /api/harvester/run-now** (`undocumented_route`): Express endpoint "POST /api/harvester/run-now" is not documented in /docs.
- **POST /api/harvester/run-source** (`undocumented_route`): Express endpoint "POST /api/harvester/run-source" is not documented in /docs.
- **server.ts** (`stale_doc`): Source file "server.ts" changed since v1.0.0; verify or auto-sync docs/ARCHITECTURE.md.
- **src/App.tsx** (`stale_doc`): Source file "src/App.tsx" changed since v1.0.0; verify or auto-sync docs/ARCHITECTURE.md.
- **src/types/astronomy.ts** (`stale_doc`): Source file "src/types/astronomy.ts" changed since v1.0.0; verify or auto-sync docs/ARCHITECTURE.md.
<!-- LIGHTHOUSE_AUTO_DOCS_ARCHITECTURE_MD_END -->
