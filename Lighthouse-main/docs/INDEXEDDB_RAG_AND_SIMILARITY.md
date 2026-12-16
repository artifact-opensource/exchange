# Lighthouse — IndexedDB v2 RAG, Knowledge Mapping & Star Travel Engine

> **Module ownership**: `src/rag/indexedDbStore.ts`, `src/rag/similarityEngine.ts`, `src/rag/starTravel.ts`, `src/components/KnowledgeMapView.tsx`, `src/components/StarTravelPanel.tsx`, `server/geminiService.ts`  
> **Primary Innovations**: Zero-stub masked physical observable comparison, deterministic TF-IDF + Gemini hybrid concept indexing (`extractSemanticConcepts`), transparent per-body Knowledge Completeness scoring, H-R / Hammer-Aitoff Sky Coverage / Concept Constellation maps, and Exact Special-Relativistic + Dijkstra Stellar Relay Routing.

---

## 1. IndexedDB v2 Storage Schema (`LighthouseUniverseRAG_v1`)

Lighthouse persists all astronomy catalog records, dual vector indexes, live observatory dossiers, and ingestion audit history locally inside the browser's IndexedDB (`DB_VERSION = 2`):

| Object Store | Key Path | Indexes | Contents |
| --- | --- | --- | --- |
| `catalog` | `id` | `category`, `provenance` | Full `CatalogObject` metadata (seed + live API + autonomous agent discoveries) |
| `vectors` | `id` | — | `VectorRecord`: physical feature vector, optional `gemini-embedding-2` `semanticVector`, `embeddingModel`, `updatedAt` |
| `ingestion_log` | `id` | — | Chronological log (retained up to 50 recent entries) of every API sync, manual run, and cron cycle |
| `dossiers` | `id` | — | Cached `ObjectDossier` records (Wikipedia summary, NASA imagery, CDS Aladin HiPS cutouts, NOAA SWPC weather) |

---

## 2. Honest Similarity, Semantic Concept Indexing & Completeness (`src/rag/similarityEngine.ts`)

### 2.1 Zero-Stub Masked Physical Observables (`computeMaskedPhysicalSimilarity`)
Rather than imputing missing parameters with artificial defaults, `extractObservables(obj)` records exact measured values alongside a boolean presence mask across 10 astrophysical dimensions (distance regime, mass, radius, effective temperature, bolometric or Stefan–Boltzmann luminosity, orbital eccentricity, semi-major axis, cosmological redshift, surface gravity, and density). Two objects are compared strictly across their mutually measured intersection and emit a human-readable `physicalBasis` (e.g., `"temperature + radius"`).

### 2.2 Explainable Semantic Concept Indexing & Gemini Fusion (`findSimilarObjects`)
- **`extractSemanticConcepts(obj, dossier)` + `buildConceptIndex`**: Builds normalized TF-IDF weights across catalog taxonomy, spectral prefixes, exotic phenomena markers (`relativistic_jet`, `event_horizon`, `habitable_flux`), tags, and Wikipedia extracts so `Semantic` and `Hybrid` similarity always reflect true conceptual overlap across 100% of objects, seamlessly blending `gemini-embedding-2` dense vectors whenever both objects are embedded.
- **Emitted Explanations**: Every `SimilarityNeighbor` carries `sharedConcepts: string[]` and `physicalBasis: string`.

### 2.3 Transparent Completeness Scoring (`computeBodyKnowledgeScore`)
Audits every body against 7 real checks (3D coordinates/orbit, mass, radius, temperature, spectra/kinematics, encyclopedia dossier, NASA/survey imagery) and outputs an exact `scorePct` plus concrete `missingLabels`.

---

## 3. Knowledge Mapping (`src/components/KnowledgeMapView.tsx`)

Replaces synthetic PCA scatter plots with three authentic scientific views under **Catalog → Map**:
1. **H-R Physical**: Inverted logarithmic effective temperature (`K`) vs bolometric/Stefan–Boltzmann luminosity (`L_sun`) with reference main-sequence curve and transparent count of unplotted bodies lacking thermal/radius measurements.
2. **All-Sky Map**: Equal-area **Hammer-Aitoff celestial projection** (`RA / Dec J2000`) coloring every object by `computeBodyKnowledgeScore()` density (`≥72%`, `≥45%`, `<45%`) to highlight observatory survey gaps across the sky.
3. **Concept Graph**: Interactive radial constellation centered on the focused object showing neighbor similarity weights and explicit concept/physical edge rationales.

---

## 4. Relativistic Star Travel & Interstellar Routing (`src/rag/starTravel.ts`, `src/components/StarTravelPanel.tsx`)

1. **Special-Relativistic Kinematics (`computeRelativisticLegKinematics`)**:
   - **Ion Drive Probe (`60 km/s`)** & **Breakthrough Laser Sail (`0.20 c`)**: Constant-velocity coast calculations with Lorentz time dilation.
   - **1g Fusion Torch (`Brachistochrone`)**: Continuous `1g` (`9.80665 m/s^2`) acceleration to midpoint flip and deceleration, computing exact proper ship time (`τ = (2c/a) acosh(1 + ad/2c²)`), Earth coordinate time, and peak velocity `β = v/c`.
   - **Alcubierre Survey Drive (`250 c`)**: Metric-contraction benchmark profile.
2. **Dijkstra Bounded-Hop Relay Router (`planStarTravel`)**: Computes direct or constrained multi-hop paths (e.g., `15 ly` or `50 ly` stellar hops) across live catalog coordinates, syncing active waypoints to the WebGL2 3D navigation route overlay (`UniverseEngine.setNavigationRoute`) and triggering smooth Bezier parabolic 3D flight (`UniverseEngine.flyToObject`).

---

## 5. Grounded RAG Synthesis Pipeline (`POST /api/rag/query`)

1. **Client Retrieval (`retrieveRagMatches`)**: Blends `gemini-embedding-2` query embeddings with dossier-aware lexical matching over IndexedDB.
2. **Server Grounded Generation (`synthesizeRagResponse`)**: Streams retrieved records to `gemini-4-hydrogen` (`server/geminiService.ts`) with strict grounding constraints and interactive fly-to citations.
