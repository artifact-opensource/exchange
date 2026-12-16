# Lighthouse — Live Public Astronomy APIs & Knowledge Dossier Pipeline

> **Module ownership**: `server/astronomyIngestion.ts`, `server/progressiveHarvester.ts`, `server.ts`, `src/App.tsx`  
> **Primary Innovations**: Zero-API-key, live server-side observatory ingestion suite spanning 13+ public scientific endpoints, cursor-paginated progressive harvesting, missing-field gap-filling, and automatic per-object multi-source Knowledge Dossier enrichment cached in IndexedDB v2.

---

## 1. Live Public Data Endpoints Architecture

All external astronomy requests execute server-side through Express `/api/*` proxy routes (`server/astronomyIngestion.ts` & `server/progressiveHarvester.ts`) with strict `AbortSignal.timeout()` budgets, rate-limited cooldowns, cursor persistence, browser-friendly JSON normalization, and zero client CORS/key leakage.

| Pipeline Route | Upstream Public Observatory | Protocol | Phenomena & Metadata Ingested |
| --- | --- | --- | --- |
| `POST /api/ingest/gaia-dr3` | **ESA Gaia DR3** (`gea.esac.esa.int/tap-server/tap/sync`) | IVOA TAP ADQL (`gaiadr3.gaia_source`) | Precision stellar parallax distances, proper motion, radial velocity, $G$-band photometry, $BP-RP$ color, $T_{\text{eff}}$, luminosity & radius |
| `POST /api/ingest/nasa-exoplanets` | **NASA Exoplanet Archive** (`exoplanetarchive.ipac.caltech.edu`) | IVOA TAP ADQL (`pscomppars`) | Confirmed exoplanets & host stars with orbital period, semi-major axis, equilibrium temp, radius, and coordinates |
| `POST /api/ingest/jpl-small-bodies` | **NASA JPL Small-Body Database** (`ssd-api.jpl.nasa.gov/sbdb_query.api`) | REST JSON | Named asteroids, NEOs, and comets with full 6-element Keplerian orbits ($a, e, i, \Omega, \omega, M$) |
| `POST /api/ingest/jpl-cneos` | **NASA JPL CNEOS + SBDB Lookup** (`ssd-api.jpl.nasa.gov/cad.api`, `sbdb.api`) | REST JSON | Live upcoming Near-Earth Object close-approach events resolved into full 3D Keplerian orbital elements |
| `POST /api/ingest/jpl-horizons` | **NASA JPL Horizons** (`ssd.jpl.nasa.gov/api/horizons.api`) | Ephemeris REST API | Current-epoch osculating Keplerian elements for Sol planets, dwarf planets (`Ceres`, `Pluto`, `Eris`), `Vesta`, and `1P/Halley` |
| `POST /api/ingest/simbad-exotic` | **CDS SIMBAD Mirror** (`simbad.cfa.harvard.edu/simbad/sim-tap/sync`) | IVOA TAP ADQL | Black holes (`BH`), quasars/AGN (`QSO`, `AGN`), pulsars (`Psr`), H-II/planetary nebulae (`HII`, `PN`), molecular clouds (`MoC`), SNRs (`SNR`), star clusters (`OpC`, `GlC`) |
| `POST /api/ingest/sdss-quasars` | **SDSS DR18 SkyServer** (`skyserver.sdss.org/dr18/SkyServerWS/SearchTools/SqlSearch`) | SQL Search REST (SIMBAD fallback) | Spectroscopic quasars (`QSO`) and galaxies (`GALAXY`) keyset-paginated by `specObjID`, with redshift $z$ and $r$-band magnitude |
| `POST /api/ingest/openngc-nebulae` | **GAVO OpenNGC Survey** (`dc.g-vo.org/tap/sync`) | IVOA TAP ADQL (`openngc.data`) | Deep-sky emission/planetary/reflection nebulae, dark dust clouds, SNRs, open/globular clusters, and galaxies/clusters |
| `POST /api/ingest/sol-opendata` | **Wikidata Planetary OpenData** (`query.wikidata.org/sparql`) | SPARQL JSON | Authoritative Sol System planet, dwarf planet, asteroid & moon physical specifications (density, gravity, escape velocity, axial tilt, albedo) |
| `POST /api/ingest/noaa-swpc` | **NOAA Space Weather Prediction Center** (`services.swpc.noaa.gov/json/goes/primary`) | Live JSON Feeds | Live GOES X-ray solar flare telemetry, flux classes, and active sunspot regions attached to Sol's catalog specs |
| `POST /api/dossier` | **Wikipedia REST** + **NASA Image Library** + **SIMBAD TAP** + **NASA/IPAC NED** + **CDS Aladin HiPS2FITS** + **Wikidata** + **NOAA SWPC** | Parallel Fan-Out REST/TAP | Rich per-object scientific dossier: encyclopedia extract, real Hubble/JWST/NASA photography, multi-wavelength sky survey cutouts (`DSS2`, `allWISE`, `RASS`, `NVSS`), NED extragalactic redshift/velocity, and citations |

---

## 2. Live Per-Object Knowledge Dossier Enrichment (`POST /api/dossier`)

Whenever a user inspects any celestial object in the Lighthouse **Inspect** tab (or clicks **Refresh Live Dossier**):
1. **Cache-First Check**: `App.tsx` checks the browser's IndexedDB `dossiers` store (`Map<string, ObjectDossier>`). If already cached, it displays instantaneously with zero network wait.
2. **Parallel Multi-Source Fan-Out (`fetchLiveObjectDossier`)**: On a cache miss or manual refresh, `server/astronomyIngestion.ts` queries in parallel via `Promise.allSettled`:
   - **Wikipedia REST Summary API** (`en.wikipedia.org/api/rest_v1/page/summary/...`) with disambiguated astronomy title resolution (e.g., `Sol` → `Sun`, `Luna` → `Moon`, `Mercury` → `Mercury (planet)`, `M87*` → `Messier 87`, `Orion Nebula` → `Orion Nebula`).
   - **NASA Image & Video Library** (`images-api.nasa.gov/search`) returning up to 4 curated real telescope/spacecraft image thumbnails and captions (JWST, Hubble, Chandra, Voyager, Cassini, SDO).
   - **SIMBAD TAP Object Lookup** (for stars, black holes, quasars, nebulae, gas fields, pulsars, SNRs) retrieving SIMBAD main identifier, `otype` object classification, radial velocity / redshift, and spectral type.
   - **Wikidata Planetary OpenData** (for Sol System planets, moons, and dwarf planets) retrieving mean density, surface gravity, escape velocity, and axial obliquity.
3. **Resilient Degradation & RAG Caching**: Partial upstream failures never break the dossier — successful sources merge cleanly into an `ObjectDossier` object, persist into IndexedDB `dossiers`, and remain available offline on every subsequent inspection.

---

## 3. Cosmological Distance & Coordinate Normalization

For high-redshift extragalactic sources returned by **SIMBAD TAP** and **SDSS DR16 QSO** where only spectroscopic redshift $z$ is provided, `astronomyIngestion.ts` computes an accurate flat-$\Lambda$CDM lookback/luminosity-calibrated comoving distance estimate in light-years ($H_0 = 67.4$ km/s/Mpc, $\Omega_m = 0.315, \Omega_\Lambda = 0.685$) so newly ingested quasars place cleanly along Lighthouse's 46.5 Gly cosmic web scale.

---

## 4. Server Security & Validation Guarantees

- **Strict Route Input Sanitization**: All `/api/ingest/*` `limit` parameters are numeric-clamped; `/api/dossier` `id` and `name` are length-capped and cleanly escaped prior to ADQL/SPARQL/URL encoding.
- **No Secret Leakage**: Upstream public astronomy APIs require zero keys; `GEMINI_API_KEY` stays strictly in server-side `process.env` and is never exposed in API payloads or frontend bundles.
- **Bounded Timeouts**: Every outbound `fetch` enforces an explicit timeout (`12–18 s`) so stalled third-party observatories never wedge Express worker loops.

<!-- LIGHTHOUSE_AUTO_DOCS_DATA_INGESTION_AND_APIS_MD_START -->
## Auto-Synced Coverage Notes (2026-12-12)

- **POST /api/ingest/gaia-dr3** (`undocumented_route`): Express endpoint "POST /api/ingest/gaia-dr3" is not documented in /docs.
- **POST /api/ingest/jpl-cneos** (`undocumented_route`): Express endpoint "POST /api/ingest/jpl-cneos" is not documented in /docs.
- **POST /api/ingest/jpl-horizons** (`undocumented_route`): Express endpoint "POST /api/ingest/jpl-horizons" is not documented in /docs.
- **POST /api/ingest/noaa-swpc** (`undocumented_route`): Express endpoint "POST /api/ingest/noaa-swpc" is not documented in /docs.
- **server/astronomyIngestion.ts** (`stale_doc`): Source file "server/astronomyIngestion.ts" changed since v1.0.0; verify or auto-sync docs/DATA_INGESTION_AND_APIS.md.
<!-- LIGHTHOUSE_AUTO_DOCS_DATA_INGESTION_AND_APIS_MD_END -->
