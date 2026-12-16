import React, { useEffect, useRef, useState } from 'react';
import LighthouseApp from '../Lighthouse-main/src/App';
import type { HarvesterSourceId, HarvesterStatus } from '../Lighthouse-main/src/types/astronomy';
import { SectionId } from '../types';

interface EndpointSummary {
  id: string;
  sourceId?: HarvesterSourceId;
  name: string;
  route: string;
  upstream: string;
  collects: string;
}

const DATA_ENDPOINTS: EndpointSummary[] = [
  {
    id: 'gaia_dr3',
    sourceId: 'gaia_dr3',
    name: 'ESA Gaia DR3 Archive',
    route: 'POST /api/ingest/gaia-dr3',
    upstream: 'gea.esac.esa.int // TAP ADQL',
    collects:
      '3D Milky Way stellar astrometry: RA/Dec, parallax distances, proper motion, radial velocity, G magnitude, Teff & luminosity across HEALPix sectors.',
  },
  {
    id: 'nasa_exoplanets',
    sourceId: 'nasa_exoplanets',
    name: 'NASA Exoplanet Archive',
    route: 'POST /api/ingest/nasa-exoplanets',
    upstream: 'exoplanetarchive.ipac.caltech.edu // TAP',
    collects:
      'Confirmed exoplanets & host stars: orbital periods, semi-major axes, eccentricities, equilibrium temperatures, planetary radii & masses.',
  },
  {
    id: 'openngc_deepsky',
    sourceId: 'openngc_deepsky',
    name: 'GAVO OpenNGC Deep Sky',
    route: 'POST /api/ingest/openngc-nebulae',
    upstream: 'dc.g-vo.org // TAP',
    collects:
      'Emission/reflection nebulae, dark molecular clouds, supernova remnants, open/globular clusters & galaxies ordered by angular extent.',
  },
  {
    id: 'simbad_exotic',
    sourceId: 'simbad_exotic',
    name: 'CDS SIMBAD Exotic Catalog',
    route: 'POST /api/ingest/simbad-exotic',
    upstream: 'simbad.harvard.edu // TAP',
    collects:
      'Black holes, quasars, pulsars, H-II regions & gravitational lenses with spectral classifications, redshifts & citation rankings.',
  },
  {
    id: 'sdss_dr18',
    sourceId: 'sdss_dr18',
    name: 'SDSS DR18 SkyServer',
    route: 'POST /api/ingest/sdss-quasars',
    upstream: 'skyserver.sdss.org // SQL',
    collects:
      'Spectroscopic high-redshift quasars (QSO) & cosmic-web galaxies mapped to flat ΛCDM comoving distances.',
  },
  {
    id: 'jpl_sbdb',
    sourceId: 'jpl_sbdb',
    name: 'NASA JPL Small-Body DB',
    route: 'POST /api/ingest/jpl-small-bodies',
    upstream: 'ssd-api.jpl.nasa.gov // SBDB',
    collects:
      'Main-belt asteroids, Jupiter Trojans, Centaurs & trans-Neptunian objects (TNOs) with 3D Keplerian orbital elements.',
  },
  {
    id: 'jpl_cneos',
    sourceId: 'jpl_cneos',
    name: 'NASA JPL CNEOS Approaches',
    route: 'POST /api/ingest/jpl-cneos',
    upstream: 'ssd-api.jpl.nasa.gov // CAD',
    collects:
      'Live Near-Earth Object (NEO) close-approach trajectories (< 0.08 AU), relative velocities & miss-distance ephemerides.',
  },
  {
    id: 'jpl_horizons',
    sourceId: 'jpl_horizons',
    name: 'NASA JPL Horizons',
    route: 'POST /api/ingest/jpl-horizons',
    upstream: 'ssd.jpl.nasa.gov // HORIZONS',
    collects:
      'Current-epoch solar system osculating orbital elements for planets, dwarf planets (Ceres, Eris, Vesta) & comets.',
  },
  {
    id: 'wikidata_sol',
    sourceId: 'wikidata_sol',
    name: 'Wikidata Astronomical OpenData',
    route: 'POST /api/ingest/sol-opendata',
    upstream: 'query.wikidata.org // SPARQL',
    collects:
      'Surface gravity, bulk density, escape velocity, axial obliquity & discovery provenance for Sol System bodies.',
  },
  {
    id: 'noaa_swpc',
    sourceId: 'noaa_swpc',
    name: 'NOAA SWPC Live Solar',
    route: 'POST /api/ingest/noaa-swpc',
    upstream: 'services.swpc.noaa.gov // GOES',
    collects:
      'Real-time GOES X-ray solar flare telemetry & active sunspot region classifications on Sol.',
  },
  {
    id: 'dossier',
    name: 'Live Object Dossiers & HiPS Cutouts',
    route: 'POST /api/dossier',
    upstream: 'NASA/IPAC NED · Aladin HiPS · NASA Images · Wikipedia',
    collects:
      'On-demand 4-band multi-wavelength sky survey cutouts, NED extragalactic specs, archival imagery & encyclopedia abstracts.',
  },
  {
    id: 'harvester_rag',
    sourceId: 'body_enrichment',
    name: 'Progressive Harvester, Vector RAG & Agent',
    route: import.meta.env.DEV
      ? '/api/harvester/* · /api/rag/* · /api/agent/* · /api/docs/*'
      : '/api/harvester/* · /api/rag/* · /api/agent/*',
    upstream: 'Scheduler + Gemini Embeddings + IndexedDB',
    collects:
      'Round-robin observatory ingestion, missing-field body enrichment, dense semantic vector indexing & autonomous catalog expansion.',
  },
];

interface SpaceDivisionDimensionProps {
  accentColor: string;
}

const SpaceDivisionDimension: React.FC<SpaceDivisionDimensionProps> = ({ accentColor }) => {
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const webglSectionRef = useRef<HTMLElement | null>(null);
  const [endpointsOpen, setEndpointsOpen] = useState(false);
  const [harvesterStatus, setHarvesterStatus] = useState<HarvesterStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const loadStatus = () => {
      fetch('/api/harvester/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (alive && data?.status) setHarvesterStatus(data.status);
        })
        .catch(() => {});
    };
    loadStatus();
    const id = window.setInterval(loadStatus, 20000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const sourceStateMap = new Map((harvesterStatus?.sources || []).map((s) => [s.id, s]));

  const scrollToWebGL = () => {
    webglSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToOverview = () => {
    scrollRootRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div
      ref={scrollRootRef}
      id={SectionId.ST}
      className="snap-start shrink-0 w-screen h-[100dvh] overflow-x-hidden overflow-y-auto snap-y snap-mandatory bg-[#030303] relative"
    >
      {/* SECTION 1: PURE ARTIFACT VIRTUAL BRUTALIST EDITORIAL HEADER & DATA ENDPOINTS */}
      <section className="min-h-[100dvh] w-full snap-start flex flex-col items-center justify-between pt-24 md:pt-32 px-6 md:px-12 pb-12">
        <div className="w-full max-w-7xl flex flex-col items-start text-left">
          {/* Exact DimensionSection Title Block */}
          <div className="relative mb-10 md:mb-14 w-full">
            <div className="flex items-center gap-3 mb-4">
              <div
                className="w-1.5 h-1.5 rounded-full animate-pulse"
                style={{ backgroundColor: accentColor }}
              />
              <h2 className="text-[9px] md:text-[11px] font-mono font-bold tracking-[0.4em] uppercase text-white/50">
                SPACE DIVISION
              </h2>
            </div>

            <h1 className="text-5xl sm:text-7xl md:text-9xl font-black uppercase tracking-tighter leading-[0.8] text-white">
              /SD
            </h1>

            <p className="mt-5 text-[10px] md:text-[11px] font-mono uppercase tracking-[0.25em] text-white/40 max-w-2xl leading-relaxed">
              Universal Astronomical Library — observable cosmos, relativistic physics &amp; multi-observatory telemetry.
            </p>

            <div className="mt-6 flex items-center gap-4 md:gap-8">
              <div
                className="h-[1px] w-12 md:w-32 opacity-40"
                style={{ backgroundColor: accentColor }}
              />
              <span className="text-[8px] md:text-[10px] font-mono text-white/20 uppercase tracking-[0.3em]">
                EST_NODE_CORE // {new Date().getFullYear()}
              </span>
            </div>
          </div>

          {/* Data Endpoints Pull-Down — Monochrome Swiss Editorial Grid */}
          <div className="w-full border-t border-white/10">
            <button
              type="button"
              onClick={() => setEndpointsOpen((v) => !v)}
              aria-expanded={endpointsOpen}
              className="group relative w-full border-b border-white/10 hover:bg-white/[0.02] transition-colors py-6 md:py-8 px-1 flex flex-col md:flex-row md:items-center justify-between gap-4 text-left cursor-pointer"
            >
              <div className="flex items-center gap-6 md:gap-12">
                <span className="text-[10px] md:text-[11px] font-mono text-white/20 font-bold">
                  01
                </span>
                <div className="flex flex-col">
                  <span className="text-xl sm:text-2xl md:text-3xl font-black uppercase tracking-tighter text-white/90 group-hover:text-white transition-colors">
                    DATA ENDPOINTS &amp; LIVE STREAMS
                  </span>
                  <span className="font-mono text-[9px] md:text-[10px] tracking-[0.25em] uppercase text-white/30 mt-1.5">
                    {DATA_ENDPOINTS.length} INGEST PIPELINES // GAIA DR3 · NASA EXOPLANETS · JPL · SIMBAD · SDSS · NOAA · RAG
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-6 pl-10 md:pl-0 shrink-0">
                <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-emerald-400/70">
                  {harvesterStatus?.isRunning
                    ? 'HARVESTING'
                    : harvesterStatus?.totalHarvestedObjects
                    ? `+${harvesterStatus.totalHarvestedObjects} SYNCED`
                    : 'STREAMING'}
                </span>
                <span className="font-mono text-lg text-white/50 group-hover:text-white transition-colors w-5 text-center">
                  {endpointsOpen ? '−' : '+'}
                </span>
              </div>

              <div className="absolute bottom-0 left-0 h-[1px] w-0 bg-white/40 group-hover:w-full transition-all duration-700" />
            </button>

            {endpointsOpen && (
              <div className="border-b border-white/10 bg-[#050505] py-6 px-2 md:px-4 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10 font-mono text-[9px] uppercase tracking-[0.3em] text-white/35">
                  <span>ACTIVE UPSTREAM OBSERVATORIES &amp; COLLECTION MANIFEST</span>
                  <span className="tabular-nums">
                    {harvesterStatus
                      ? `CYCLE_${harvesterStatus.totalCycles} // ENRICHED_${harvesterStatus.totalEnrichedPatches}`
                      : '12_NODES_REGISTERED'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {DATA_ENDPOINTS.map((ep, idx) => {
                    const live = ep.sourceId ? sourceStateMap.get(ep.sourceId) : undefined;
                    return (
                      <div
                        key={ep.id}
                        className="border border-white/10 bg-white/[0.015] hover:border-white/25 transition-colors p-4 flex flex-col justify-between gap-2"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-mono text-[9px] text-white/25">
                              {idx + 1 < 10 ? `0${idx + 1}` : idx + 1}
                            </span>
                            <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-emerald-400/70 tabular-nums">
                              {live && live.totalFetched > 0 ? `+${live.totalFetched} FETCHED` : 'ONLINE'}
                            </span>
                          </div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-white/90">
                            {ep.name}
                          </h3>
                          <p className="font-mono text-[9px] text-white/45 break-all">
                            {ep.route}
                          </p>
                          <p className="font-mono text-[8.5px] text-white/25">
                            {ep.upstream}
                          </p>
                        </div>

                        <p className="text-[11px] text-white/55 leading-relaxed pt-2 border-t border-white/5">
                          {ep.collects}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Monochrome Architectural Telemetry Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-white/10">
              <div className="py-5 px-2 sm:border-r border-white/10 flex flex-col gap-1.5">
                <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-white/30">
                  SCALE_CONTINUUM
                </span>
                <span className="font-mono text-lg md:text-xl font-light text-white tracking-tight">
                  10⁻⁶·⁴ → 10¹¹·² LY
                </span>
                <span className="font-mono text-[9px] text-white/25 uppercase tracking-wider">
                  Planetary Moons to Cosmic Web
                </span>
              </div>
              <div className="py-5 px-2 sm:px-6 sm:border-r border-white/10 flex flex-col gap-1.5 border-t sm:border-t-0 border-white/10">
                <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-white/30">
                  RELATIVISTIC_LABS
                </span>
                <span className="font-mono text-lg md:text-xl font-light text-white tracking-tight">
                  SCHWARZSCHILD · NFW · HELIX
                </span>
                <span className="font-mono text-[9px] text-white/25 uppercase tracking-wider">
                  Equation-Driven WebGL Simulations
                </span>
              </div>
              <div className="py-5 px-2 sm:px-6 flex flex-col gap-1.5 border-t sm:border-t-0 border-white/10">
                <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-white/30">
                  INGEST_SUBSTRATE
                </span>
                <span className="font-mono text-lg md:text-xl font-light text-white tracking-tight">
                  INDEXEDDB + RAG
                </span>
                <span className="font-mono text-[9px] text-white/25 uppercase tracking-wider">
                  Continuous Multi-Observatory Sync
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Section 02 Launch Bar — Matches BlockchainHero & Catalog Buttons */}
        <div className="w-full max-w-7xl pt-8 mt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-white/25">
            02 / OBSERVATORY_ENGINE // SCROLL OR LAUNCH BELOW
          </span>
          <button
            type="button"
            onClick={scrollToWebGL}
            className="group flex items-center gap-4 border border-white/15 bg-white/[0.02] hover:bg-white/[0.06] hover:border-white/40 transition px-6 py-4 cursor-pointer"
          >
            <span className="font-mono text-[10px] md:text-[11px] uppercase tracking-[0.28em] text-white/80 group-hover:text-white font-semibold">
              Enter 3D Observatory
            </span>
            <span className="font-mono text-white/60 group-hover:text-white group-hover:translate-y-0.5 transition-all">
              ↓
            </span>
          </button>
        </div>
      </section>

      {/* SECTION 2: BEZEL-LESS FULL-SCREEN WEBGL UNIVERSE SIMULATION */}
      <section
        ref={webglSectionRef}
        aria-label="Space Division Interactive WebGL Observatory"
        className="w-full h-[100dvh] snap-start shrink-0 relative overflow-hidden bg-[#030303]"
      >
        <LighthouseApp onScrollToOverview={scrollToOverview} />
      </section>
    </div>
  );
};

export default SpaceDivisionDimension;
