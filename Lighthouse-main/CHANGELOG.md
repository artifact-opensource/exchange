# Changelog

All notable changes to **Lighthouse** are documented in this file.
This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) and is automatically updated by the Lighthouse Documentation & Versioning Automation Engine (`server/docsAutomation.ts` / `scripts/docs-sync.ts`).





## [1.2.0] - 2026-12-15

### Changed
- Automated documentation sync & minor release (30 modules, 30 API routes, 11 GLSL shaders documented).

## [1.1.0] - 2026-12-15

### Changed
- Automated documentation sync & minor release (30 modules, 30 API routes, 11 GLSL shaders documented).

## [1.0.3] - 2026-12-15

### Changed
- Automated documentation sync & patch release (30 modules, 30 API routes, 11 GLSL shaders documented).

## [1.0.2] - 2026-12-15

### Added
- Deterministic fixed-step gameplay simulation kernel (`src/simulation/SimulationKernel.ts`).
- Game-scale entity movement and sphere-contact resolution, kept separate from astronomical N-body physics.
- Needs-driven NPC baseline behavior and validated community trade settlement primitives.

### Notes
- Gameplay primitives are not yet wired into the live Three.js scene, player controls, persistent saves, or UI. See README for integration status.

## [1.0.1] - 2026-12-12

### Changed
- Automated documentation sync & patch release (24 modules, 30 API routes, 10 GLSL shaders documented).

## [1.0.0] - 2026-12-11

### Added
- **Full Documentation Library (`/docs`)**: Created 9 comprehensive technical documents covering architecture, WebGL2 rendering & all 10 GLSL shaders, astrophysics & 1PN N-body physics, exotic cosmic phenomena, IndexedDB v2 RAG & PCA similarity mapping, public astronomy APIs, autonomous agents, and touch UX.
- **Automated Documentation Gap-Detection & SemVer Engine (`server/docsAutomation.ts`, `scripts/docs-sync.ts`)**: Added codebase scanner detecting undocumented modules, Express `/api/*` routes, GLSL shaders, missing READMEs, and hash-drifted stale docs, with automated Gemini-assisted gap filling, semantic version bumping, and in-app Docs Workbench UI.
- **Exotic Cosmic Phenomena 3D Pack**: Added dedicated procedural GLSL volumetric and relativistic shaders plus 16 seeded iconic objects covering black holes (`Sagittarius A*`, `Cygnus X-1`, `M87*`, `TON 618`), quasars (`3C 273`, `3C 48`, `J0313-1806`), emission & planetary nebulae (`Orion`, `Eagle`, `Carina`, `Ring`, `Helix`), molecular gas clouds (`Horsehead`, `Sagittarius B2`, `Perseus`), pulsars (`Vela`, `PSR J0437-4715`), and supernova remnants (`Crab`, `Veil`, `Cassiopeia A`).
- **Free Multi-API Public Astronomy Suite**: Wired server-side connectors for CDS SIMBAD TAP (Harvard mirror), GAVO SDSS DR16 QSO TAP, GAVO OpenNGC TAP, Wikidata Planetary OpenData SPARQL, NASA Exoplanet Archive TAP, NASA JPL Small-Body Database, NASA Image & Video Library, and Wikipedia REST Summary API.
- **Auto-Fetched Live Observatory Dossiers**: Implemented cache-first IndexedDB v2 `dossiers` store that automatically enriches every inspected body with NASA mission imagery, physical specs, and Wikipedia extracts, folding dossier knowledge directly into RAG retrieval and vector search.
- **High-Fidelity Physics & WebGL2 Core**: Built the 20+ orders-of-magnitude logarithmic floating-origin Three.js WebGL2 engine with 1:1 true planetary/stellar scaling (`Sol`, `Luna`, `Sol System`), dynamic safe orbital zoom floors (`10^-6.4 ly` for Sol), smooth GPU star depth fade, analytical 3D Keplerian + symplectic Velocity-Verlet N-body solver with 1PN General Relativity, and full touch gesture support.
