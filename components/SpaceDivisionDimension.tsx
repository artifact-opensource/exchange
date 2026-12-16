import React, { useEffect, useRef, useState } from 'react';
import LighthouseApp from '../Lighthouse-main/src/App';
import type { HarvesterSourceId, HarvesterStatus } from '../Lighthouse-main/src/types/astronomy';
import { SectionId } from '../types';

interface ObservatoryFeedSummary {
  id: string;
  sourceId?: HarvesterSourceId;
  name: string;
  institution: string;
  collects: string;
}

const OBSERVATORY_FEEDS: ObservatoryFeedSummary[] = [
  {
    id: 'gaia_dr3',
    sourceId: 'gaia_dr3',
    name: 'ESA Gaia DR3 Archive',
    institution: 'European Space Agency · Astrometry',
    collects:
      '3D Milky Way stellar astrometry: celestial coordinates, parallax distances, proper motion, radial velocity, brightness & luminosity across the sky.',
  },
  {
    id: 'nasa_exoplanets',
    sourceId: 'nasa_exoplanets',
    name: 'NASA Exoplanet Archive',
    institution: 'Caltech / IPAC · Extrasolar Worlds',
    collects:
      'Confirmed exoplanets & host stars: orbital periods, semi-major axes, eccentricities, equilibrium temperatures, planetary radii & masses.',
  },
  {
    id: 'openngc_deepsky',
    sourceId: 'openngc_deepsky',
    name: 'GAVO OpenNGC Deep Sky',
    institution: 'Heidelberg Virtual Observatory · Deep Sky',
    collects:
      'Emission & reflection nebulae, dark molecular clouds, supernova remnants, open/globular clusters & galaxies ordered by angular extent.',
  },
  {
    id: 'simbad_exotic',
    sourceId: 'simbad_exotic',
    name: 'CDS SIMBAD Exotic Catalog',
    institution: 'Strasbourg Astronomical Data Center',
    collects:
      'Black holes, quasars, pulsars, H-II regions & gravitational lenses with spectral classifications, redshifts & multi-survey references.',
  },
  {
    id: 'sdss_dr18',
    sourceId: 'sdss_dr18',
    name: 'SDSS DR18 SkyServer',
    institution: 'Sloan Digital Sky Survey · Cosmology',
    collects:
      'Spectroscopic high-redshift quasars & cosmic-web galaxies mapped to flat ΛCDM comoving distances.',
  },
  {
    id: 'jpl_sbdb',
    sourceId: 'jpl_sbdb',
    name: 'NASA JPL Small-Body DB',
    institution: 'Jet Propulsion Laboratory · Minor Bodies',
    collects:
      'Main-belt asteroids, Jupiter Trojans, Centaurs & trans-Neptunian objects with 3D Keplerian orbital elements.',
  },
  {
    id: 'jpl_cneos',
    sourceId: 'jpl_cneos',
    name: 'NASA JPL CNEOS Approaches',
    institution: 'Center for Near-Earth Object Studies',
    collects:
      'Live Near-Earth Object close-approach trajectories (< 0.08 AU), relative velocities & miss-distance ephemerides.',
  },
  {
    id: 'jpl_horizons',
    sourceId: 'jpl_horizons',
    name: 'NASA JPL Horizons',
    institution: 'Solar System Dynamics Ephemeris',
    collects:
      'Current-epoch solar system osculating orbital elements for planets, dwarf planets (Ceres, Eris, Vesta) & comets.',
  },
  {
    id: 'wikidata_sol',
    sourceId: 'wikidata_sol',
    name: 'Wikidata Astronomical OpenData',
    institution: 'Open Physical Constants Archive',
    collects:
      'Surface gravity, bulk density, escape velocity, axial obliquity & discovery provenance for Sol System bodies.',
  },
  {
    id: 'noaa_swpc',
    sourceId: 'noaa_swpc',
    name: 'NOAA SWPC Live Solar',
    institution: 'Space Weather Prediction Center · GOES',
    collects:
      'Real-time GOES X-ray solar flare telemetry & active sunspot region classifications on Sol.',
  },
  {
    id: 'dossier',
    name: 'Multi-Wavelength Sky Surveys',
    institution: 'NASA/IPAC NED · Aladin HiPS · NASA Images',
    collects:
      'On-demand 4-band multi-wavelength sky survey cutouts, extragalactic measurements, archival photography & encyclopedia abstracts.',
  },
  {
    id: 'harvester_rag',
    sourceId: 'body_enrichment',
    name: 'Continuous Sky Catalog Sync',
    institution: 'Automated Observatory Cross-Match',
    collects:
      'Scheduled multi-observatory updates, missing physical parameter enrichment, celestial classification & interstellar route planning.',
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
      {/* SECTION 1: PURE ARTIFACT VIRTUAL BRUTALIST EDITORIAL HEADER & OBSERVATORY FEEDS */}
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
                DEEP SPACE OBSERVATORY // {new Date().getFullYear()}
              </span>
            </div>
          </div>

          {/* Observatory Archives Pull-Down — Monochrome Swiss Editorial Grid */}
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
                    LIVE OBSERVATORY ARCHIVES
                  </span>
                  <span className="font-mono text-[9px] md:text-[10px] tracking-[0.25em] uppercase text-white/30 mt-1.5">
                    {OBSERVATORY_FEEDS.length} SCIENTIFIC FEEDS // GAIA DR3 · NASA EXOPLANETS · JPL · SIMBAD · SDSS · NOAA
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-6 pl-10 md:pl-0 shrink-0">
                <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-emerald-400/70">
                  {harvesterStatus?.isRunning
                    ? 'SYNCING'
                    : harvesterStatus?.totalHarvestedObjects
                    ? `+${harvesterStatus.totalHarvestedObjects} CATALOGED`
                    : 'LIVE'}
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
                  <span>CONNECTED ASTRONOMICAL ARCHIVES &amp; TELEMETRY</span>
                  <span className="tabular-nums">
                    {harvesterStatus
                      ? `SURVEY_CYCLES_${harvesterStatus.totalCycles} // ENRICHED_${harvesterStatus.totalEnrichedPatches}`
                      : '12_OBSERVATORIES_ACTIVE'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {OBSERVATORY_FEEDS.map((ep, idx) => {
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
                              {live && live.totalFetched > 0 ? `+${live.totalFetched} CATALOGED` : 'ONLINE'}
                            </span>
                          </div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-white/90">
                            {ep.name}
                          </h3>
                          <p className="font-mono text-[9px] text-white/45">
                            {ep.institution}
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
          </div>
        </div>

        {/* Section 02 Launch Bar — Matches BlockchainHero & Catalog Buttons */}
        <div className="w-full max-w-7xl pt-8 mt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-white/25">
            02 / DEEP SPACE OBSERVATORY // SCROLL OR LAUNCH BELOW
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

        {/* Monochrome Architectural Telemetry Strip */}
        <div className="w-full max-w-7xl mt-10 grid grid-cols-1 sm:grid-cols-2 border-t border-b border-white/10">
          <div className="py-5 px-2 sm:border-r border-white/10 flex flex-col gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-white/30">
              SCALE_CONTINUUM
            </span>
            <span className="font-mono text-lg md:text-xl font-light text-white tracking-tight">
              10⁻⁶·⁴ → 10¹¹·² LY
            </span>
            <span className="font-mono text-[9px] text-white/25 uppercase tracking-wider">
              Planetary Surface to Cosmic Web
            </span>
          </div>
          <div className="py-5 px-2 sm:px-6 flex flex-col gap-1.5 border-t sm:border-t-0 border-white/10">
            <span className="font-mono text-[9px] uppercase tracking-[0.3em] text-white/30">
              RELATIVISTIC_LABS
            </span>
            <span className="font-mono text-lg md:text-xl font-light text-white tracking-tight">
              SCHWARZSCHILD · NFW · HELIX
            </span>
            <span className="font-mono text-[9px] text-white/25 uppercase tracking-wider">
              1PN General Relativity &amp; Orbital Mechanics
            </span>
          </div>
        </div>
      </section>

      {/* SECTION 2: BEZEL-LESS FULL-SCREEN 3D UNIVERSE OBSERVATORY */}
      <section
        ref={webglSectionRef}
        aria-label="Space Division Interactive 3D Observatory"
        className="w-full h-[100dvh] snap-start shrink-0 relative overflow-hidden bg-[#030303]"
      >
        <LighthouseApp onScrollToOverview={scrollToOverview} />
      </section>
    </div>
  );
};

export default SpaceDivisionDimension;
