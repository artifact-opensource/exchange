import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Rocket,
  Route,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  AgentFocusDomain,
  CatalogObject,
  CronAgentStatus,
  DossierMediaItem,
  HarvesterSourceId,
  HarvesterStatus,
  IngestionLogEntry,
  ObjectDossier,
  PropulsionProfileId,
  RagQueryResponse,
  SimilarityMode,
  SimilarityNeighbor,
  TravelItinerary,
} from '../types/astronomy';
import type { EngineTelemetryTick } from '../engine/UniverseEngine';
import type { RagDbStats } from '../rag/indexedDbStore';
import { computeBodyKnowledgeScore } from '../rag/similarityEngine';
import type { WorkbenchTab } from './ObservatoryHud';
import { KnowledgeMapView } from './KnowledgeMapView';
import { StarTravelPanel } from './StarTravelPanel';
import { DocsWorkbenchPanel } from './DocsWorkbenchPanel';
import { DarkMatterWorkbenchPanel } from './DarkMatterWorkbenchPanel';

type CatalogSubTab = 'search' | 'map' | 'travel' | 'feeds';

interface WorkbenchDrawerProps {
  activeTab: WorkbenchTab;
  onClose: () => void;
  onSelectTab: (tab: WorkbenchTab) => void;
  catalog: CatalogObject[];
  dossiers: Map<string, ObjectDossier>;
  focusedObject: CatalogObject | null;
  focusedDossier: ObjectDossier | null;
  dossierLoading: boolean;
  dossierError: string | null;
  onRefreshDossier: () => void;
  telemetry: EngineTelemetryTick | null;
  // Catalog search, vector index & similarity
  dbStats: RagDbStats;
  isIndexingEmbeddings: boolean;
  indexingProgress: string | null;
  onIndexAllEmbeddings: () => void;
  similarityMode: SimilarityMode;
  onSimilarityModeChange: (mode: SimilarityMode) => void;
  similarityNeighbors: SimilarityNeighbor[];
  onFlyToObject: (id: string) => void;
  // Star Travel & Routing
  travelOriginId: string;
  travelDestinationId: string;
  travelProfileId: PropulsionProfileId;
  travelMaxHopLy: number | null;
  travelRouteOverlayActive: boolean;
  travelItinerary: TravelItinerary | null;
  onTravelOriginChange: (id: string) => void;
  onTravelDestinationChange: (id: string) => void;
  onTravelProfileChange: (id: PropulsionProfileId) => void;
  onTravelMaxHopChange: (hop: number | null) => void;
  onToggleTravelRouteOverlay: () => void;
  ragResponse: RagQueryResponse | null;
  ragLoading: boolean;
  ragError: string | null;
  onRunRagQuery: (query: string) => void;
  // Progressive Harvester & Gemini Discovery Loop
  ingestingSource: string | null;
  ingestError: string | null;
  harvesterStatus: HarvesterStatus | null;
  harvesterError: string | null;
  onUpdateHarvesterConfig: (patch: {
    enabled?: boolean;
    intervalMinutes?: number;
    sourceEnabled?: Partial<Record<HarvesterSourceId, boolean>>;
  }) => void;
  onRunHarvesterNow: () => void;
  onRunHarvesterSource: (sourceId: HarvesterSourceId) => void;
  onImportJsonFile: (file: File) => void;
  onExportCatalogJson: () => void;
  onResetCatalogSeed: () => void;
  ingestionLogs: IngestionLogEntry[];
  cronStatus: CronAgentStatus | null;
  cronError: string | null;
  onUpdateCronConfig: (patch: {
    enabled?: boolean;
    intervalHours?: number;
    focusDomain?: AgentFocusDomain;
  }) => void;
  onRunCronNow: () => void;
  canAccessDocs?: boolean;
  getIdToken?: () => Promise<string | null>;
}

function formatCountdown(isoTarget: string | null, nowMs: number): string {
  if (!isoTarget) return 'Paused';
  const diffSec = Math.max(0, Math.floor((new Date(isoTarget).getTime() - nowMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function AccordionSection({
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  title: string;
  meta?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-white/10 pt-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 py-1 text-left group cursor-pointer touch-manipulation"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-200 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-200 shrink-0" />
          )}
          <span className="text-[12px] font-normal tracking-[0.02em] text-slate-200 group-hover:text-white truncate">
            {title}
          </span>
        </div>
        {meta && (
          <span className="text-[10.5px] font-mono font-light text-slate-500 whitespace-nowrap shrink-0">
            {meta}
          </span>
        )}
      </button>
      {open && <div className="pt-3 space-y-3">{children}</div>}
    </section>
  );
}

export function WorkbenchDrawer({
  activeTab,
  onClose,
  onSelectTab,
  catalog,
  dossiers,
  focusedObject,
  focusedDossier,
  dossierLoading,
  dossierError,
  onRefreshDossier,
  telemetry,
  dbStats,
  isIndexingEmbeddings,
  indexingProgress,
  onIndexAllEmbeddings,
  similarityMode,
  onSimilarityModeChange,
  similarityNeighbors,
  onFlyToObject,
  travelOriginId,
  travelDestinationId,
  travelProfileId,
  travelMaxHopLy,
  travelRouteOverlayActive,
  travelItinerary,
  onTravelOriginChange,
  onTravelDestinationChange,
  onTravelProfileChange,
  onTravelMaxHopChange,
  onToggleTravelRouteOverlay,
  ragResponse,
  ragLoading,
  ragError,
  onRunRagQuery,
  ingestingSource,
  ingestError,
  harvesterStatus,
  harvesterError,
  onUpdateHarvesterConfig,
  onRunHarvesterNow,
  onRunHarvesterSource,
  onImportJsonFile,
  onExportCatalogJson,
  onResetCatalogSeed,
  ingestionLogs,
  cronStatus,
  cronError,
  onUpdateCronConfig,
  onRunCronNow,
  canAccessDocs = false,
  getIdToken,
}: WorkbenchDrawerProps) {
  const [catalogSubTab, setCatalogSubTab] = useState<CatalogSubTab>('search');
  const [searchText, setSearchText] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sheetDragY, setSheetDragY] = useState(0);
  const [expandedMedia, setExpandedMedia] = useState<DossierMediaItem | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Tucked Accordion States (Dossier & Catalog)
  const [openOverview, setOpenOverview] = useState(true);
  const [openSpecs, setOpenSpecs] = useState(false);
  const [openSimilar, setOpenSimilar] = useState(false);
  const [openDiscoveryTools, setOpenDiscoveryTools] = useState(false);
  const [openActivityLog, setOpenActivityLog] = useState(false);

  const sheetStartY = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeTab !== 'catalog' || catalogSubTab !== 'feeds') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeTab, catalogSubTab]);

  useEffect(() => {
    setSheetDragY(0);
  }, [activeTab]);

  useEffect(() => {
    setExpandedMedia(null);
    setFailedImages({});
  }, [focusedObject?.id]);

  // Live filtered catalog matches for instant Search sub-tab
  const filteredCatalog = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return catalog.slice(0, 24);
    return catalog
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.category.replace(/_/g, ' ').toLowerCase().includes(q) ||
          (c.spectralClass && c.spectralClass.toLowerCase().includes(q)) ||
          (c.source && c.source.toLowerCase().includes(q)) ||
          c.tags.some((t) => t.toLowerCase().includes(q))
      )
      .slice(0, 32);
  }, [catalog, searchText]);

  const focusedCompleteness = useMemo(
    () => (focusedObject ? computeBodyKnowledgeScore(focusedObject, focusedDossier ?? undefined) : null),
    [focusedObject, focusedDossier]
  );

  // Collect exhaustive physical/orbital spec entries dynamically
  const specRows = useMemo(() => {
    if (!focusedObject) return [];
    const specs = focusedDossier?.physicalSpecs;
    const rows: Array<{ label: string; value: string; accent?: string }> = [];

    if (focusedObject.coords) {
      const d = focusedObject.coords.distanceLy;
      rows.push({
        label: 'Distance',
        value: d >= 1e9 ? `${(d / 1e9).toFixed(2)} Gly` : d >= 1e6 ? `${(d / 1e6).toFixed(2)} Mly` : `${d.toLocaleString()} ly`,
      });
      rows.push({
        label: 'RA / Dec (J2000)',
        value: `${focusedObject.coords.raHours.toFixed(2)}h / ${focusedObject.coords.decDeg.toFixed(2)}°`,
      });
    }
    if (focusedObject.massValue !== undefined) {
      rows.push({
        label: 'Mass',
        value: `${focusedObject.massValue >= 1e5 ? focusedObject.massValue.toExponential(2) : focusedObject.massValue} ${focusedObject.massUnit || ''}`.trim(),
      });
    }
    if (focusedObject.radiusValue !== undefined) {
      rows.push({
        label: 'Mean Radius',
        value: `${focusedObject.radiusValue.toLocaleString()} ${focusedObject.radiusUnit || ''}`.trim(),
      });
    }
    if (focusedObject.temperatureK !== undefined) {
      rows.push({ label: 'Effective Temp', value: `${focusedObject.temperatureK.toLocaleString()} K` });
    }
    if (focusedObject.luminositySolar !== undefined) {
      rows.push({
        label: 'Luminosity',
        value:
          focusedObject.luminositySolar >= 1e4
            ? `${focusedObject.luminositySolar.toExponential(2)} L☉`
            : `${focusedObject.luminositySolar} L☉`,
      });
    }
    if (focusedObject.apparentMag !== undefined) {
      rows.push({ label: 'Apparent Mag', value: `${focusedObject.apparentMag.toFixed(2)} mag` });
    }
    const rv = focusedObject.radialVelKmS ?? specs?.nedVelocityKmS;
    if (rv !== undefined) {
      rows.push({ label: 'Radial Velocity', value: `${rv.toFixed(1)} km/s` });
    }
    const zVal = focusedObject.redshift ?? specs?.redshift;
    if (zVal !== undefined) {
      rows.push({ label: 'Redshift (z)', value: zVal.toFixed(4), accent: 'text-sky-300' });
    }
    if (focusedObject.schwarzschildRadiusKm !== undefined) {
      rows.push({
        label: 'Event Horizon r_s',
        value:
          focusedObject.schwarzschildRadiusKm >= 1e6
            ? `${focusedObject.schwarzschildRadiusKm.toExponential(2)} km`
            : `${focusedObject.schwarzschildRadiusKm.toLocaleString()} km`,
        accent: 'text-amber-300',
      });
    }
    if (focusedObject.spinPeriodMs !== undefined) {
      rows.push({ label: 'Spin Period', value: `${focusedObject.spinPeriodMs} ms`, accent: 'text-sky-300' });
    }
    const g = focusedObject.gravityMs2 ?? specs?.gravityMs2;
    if (g !== undefined) rows.push({ label: 'Surface Gravity', value: `${g.toFixed(2)} m/s²` });
    const dens = focusedObject.densityGcm3 ?? specs?.densityGcm3;
    if (dens !== undefined) rows.push({ label: 'Bulk Density', value: `${dens.toFixed(2)} g/cm³` });
    const vEsc = focusedObject.escapeVelocityKmS ?? specs?.escapeVelocityKmS;
    if (vEsc !== undefined) rows.push({ label: 'Escape Velocity', value: `${vEsc.toFixed(2)} km/s` });
    const tilt = focusedObject.axialTiltDeg ?? specs?.axialTiltDeg;
    if (tilt !== undefined) rows.push({ label: 'Axial Obliquity', value: `${tilt.toFixed(2)}°` });
    if (specs?.moonsCount && specs.moonsCount > 0) {
      rows.push({ label: 'Known Moons', value: String(specs.moonsCount) });
    }
    if (specs?.nedType) {
      rows.push({ label: 'NED Classification', value: specs.nedType, accent: 'text-violet-300' });
    }
    if (focusedObject.orbit) {
      rows.push({ label: 'Semi-Major Axis', value: `${focusedObject.orbit.semiMajorAxisAu.toFixed(4)} AU` });
      rows.push({
        label: 'Eccentricity / Incl.',
        value: `${focusedObject.orbit.eccentricity.toFixed(4)} / ${focusedObject.orbit.inclinationDeg.toFixed(2)}°`,
      });
      rows.push({
        label: 'Orbital Period',
        value: focusedObject.orbit.periodDays
          ? `${focusedObject.orbit.periodDays.toFixed(2)} d`
          : `${focusedObject.orbit.periodYears.toFixed(3)} yr`,
      });
    }
    const bodyPhys = telemetry?.focusedTelemetry;
    if (bodyPhys) {
      rows.push({ label: 'Heliocentric r', value: `${bodyPhys.distanceAu.toFixed(4)} AU`, accent: 'text-sky-300' });
      rows.push({ label: 'Orbital Velocity', value: `${bodyPhys.speedKmS.toFixed(2)} km/s`, accent: 'text-sky-300' });
      rows.push({ label: 'Specific Energy', value: `${bodyPhys.specificEnergy.toFixed(3)} AU²/yr²` });
    }
    return rows;
  }, [focusedObject, focusedDossier, telemetry?.focusedTelemetry]);

  if (!activeTab) return null;

  return (
    <aside
      aria-label="Observatory knowledge panel"
      className={`absolute inset-x-0 bottom-0 max-h-[72dvh] rounded-t-2xl md:inset-x-auto md:right-6 md:top-[68px] md:bottom-[92px] md:max-h-none ${
        activeTab === 'darkmatter' ? 'md:w-[456px]' : 'md:w-[404px]'
      } md:rounded-xl z-30 bg-[#030303]/92 backdrop-blur-xl border-t md:border border-white/10 flex flex-col overflow-hidden pointer-events-auto transition-transform duration-150 ease-out`}
      style={{
        paddingBottom: 'env(safe-area-inset-bottom)',
        transform: sheetDragY > 0 ? `translateY(${sheetDragY}px)` : undefined,
      }}
    >
      {/* Mobile Bottom Sheet Drag Handle */}
      <div
        className="md:hidden flex items-center justify-center pt-2.5 pb-1 cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={(e) => {
          sheetStartY.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (sheetStartY.current === null) return;
          setSheetDragY(Math.max(0, e.clientY - sheetStartY.current));
        }}
        onPointerUp={(e) => {
          if (sheetStartY.current === null) return;
          const dy = e.clientY - sheetStartY.current;
          sheetStartY.current = null;
          setSheetDragY(0);
          if (dy > 85) onClose();
        }}
        onPointerCancel={() => {
          sheetStartY.current = null;
          setSheetDragY(0);
        }}
      >
        <div className="w-9 h-1 rounded-full bg-white/20" />
      </div>

      {/* Minimal Panel Header */}
      <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <span className="text-[12px] font-normal tracking-[0.06em] uppercase text-slate-300">
          {activeTab === 'dossier' ? 'Dossier' : activeTab === 'catalog' ? 'Catalog' : activeTab === 'darkmatter' ? 'Dark Matter & Negative Space' : 'Docs'}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer touch-manipulation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto obs-scroll touch-pan-y p-4 space-y-4 text-xs font-light">
        {/* ============================================================
            TAB 1: EXHAUSTIVE OBJECT DOSSIER
            ============================================================ */}
        {activeTab === 'dossier' && (
          <>
            {focusedObject ? (
              <div className="space-y-4">
                {/* Editorial Title & Unboxed 1-Line Metadata */}
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-[21px] leading-tight font-light tracking-[-0.01em] text-white">
                      {focusedObject.name}
                    </h2>
                    <button
                      type="button"
                      disabled={dossierLoading}
                      onClick={onRefreshDossier}
                      aria-label="Refresh live dossier"
                      title="Refresh live observatory data"
                      className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${dossierLoading ? 'animate-spin text-sky-300' : ''}`} />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                    <span className="capitalize">{focusedObject.category.replace(/_/g, ' ')}</span>
                    {focusedObject.spectralClass && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">Type {focusedObject.spectralClass}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{focusedObject.source}</span>
                    {focusedCompleteness && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-emerald-300/90">
                          {focusedCompleteness.scorePct}% complete
                        </span>
                      </>
                    )}
                  </div>

                  {focusedCompleteness && focusedCompleteness.missingLabels.length > 0 && (
                    <div className="text-[10.5px] font-mono text-amber-300/80">
                      Knowledge gap: {focusedCompleteness.missingLabels.join(', ')}
                    </div>
                  )}

                  <p className="text-[12.5px] leading-relaxed text-slate-300 pt-1">
                    {focusedObject.summary}
                  </p>

                  {/* Quick Navigation & Travel Planning */}
                  <div className="flex items-center gap-2 pt-1.5">
                    <button
                      type="button"
                      onClick={() => onFlyToObject(focusedObject.id)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 border border-white/10 text-[11px] font-normal text-slate-100 transition-colors cursor-pointer"
                    >
                      <Rocket className="w-3 h-3 text-sky-300" />
                      <span>Fly Camera Here</span>
                    </button>
                    {focusedObject.id !== 'sol-sun' && (
                      <button
                        type="button"
                        onClick={() => {
                          onTravelOriginChange('sol-sun');
                          onTravelDestinationChange(focusedObject.id);
                          onSelectTab('catalog');
                          setCatalogSubTab('travel');
                        }}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[11px] font-normal text-slate-300 hover:text-white transition-colors cursor-pointer"
                      >
                        <Route className="w-3 h-3 text-amber-300" />
                        <span>Plan Transit from Sol</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Primary 4-Vital Telemetry Strip */}
                {specRows.length > 0 && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-3 border-t border-white/10 font-mono tabular-nums">
                    {specRows.slice(0, 4).map((row) => (
                      <div key={row.label} className="min-w-0">
                        <div className="text-[10px] text-slate-500 font-sans font-light">{row.label}</div>
                        <div className={`text-[12.5px] font-normal truncate ${row.accent || 'text-slate-100'}`}>
                          {row.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tucked Accordion 1: Encyclopedia & Sky Imagery */}
                <AccordionSection
                  title="Encyclopedia &amp; Sky Imagery"
                  meta={focusedDossier ? `${focusedDossier.nasaImages.length} photos` : dossierLoading ? 'loading' : 'ready'}
                  open={openOverview}
                  onToggle={() => setOpenOverview((v) => !v)}
                >
                  {dossierLoading && !focusedDossier && (
                    <div className="space-y-2 py-1">
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                        <span>Querying Wikipedia, NASA Library, SIMBAD &amp; NED...</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="h-14 rounded bg-white/5 animate-pulse" />
                        <div className="h-14 rounded bg-white/5 animate-pulse" />
                        <div className="h-14 rounded bg-white/5 animate-pulse" />
                      </div>
                    </div>
                  )}

                  {dossierError && (
                    <div className="text-[11px] text-rose-300 bg-rose-950/35 border border-rose-500/25 rounded-lg p-2.5">
                      {dossierError}
                    </div>
                  )}

                  {focusedDossier && (
                    <div className="space-y-3">
                      {/* Live NOAA Space Weather on Sol */}
                      {focusedDossier.solarWeather && (
                        <div className="rounded-lg bg-amber-500/[0.07] border border-amber-400/20 px-3 py-2 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-normal text-amber-200">
                              Live Solar Activity · NOAA SWPC
                            </div>
                            <div className="text-[10.5px] font-mono text-slate-300">
                              GOES X-Ray {focusedDossier.solarWeather.latestFlareClass || 'Quiet'}
                              {focusedDossier.solarWeather.latestFlareTime
                                ? ` · ${focusedDossier.solarWeather.latestFlareTime}`
                                : ''}
                            </div>
                          </div>
                          <div className="text-right font-mono shrink-0">
                            <div className="text-amber-200 font-normal">
                              {focusedDossier.solarWeather.activeRegionsCount ?? 0} ARs
                            </div>
                            {focusedDossier.solarWeather.maxSpotClass && (
                              <div className="text-[9.5px] text-slate-400">
                                {focusedDossier.solarWeather.maxSpotClass}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* NASA Photography Strip */}
                      {focusedDossier.nasaImages.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5 touch-pan-x">
                            {focusedDossier.nasaImages.map((img, i) => {
                              const isSelected = expandedMedia?.thumbUrl === img.thumbUrl;
                              const broken = failedImages[img.thumbUrl];
                              return (
                                <button
                                  key={`${img.thumbUrl}-${i}`}
                                  type="button"
                                  onClick={() => setExpandedMedia(isSelected ? null : img)}
                                  className={`shrink-0 w-[108px] rounded-lg overflow-hidden border text-left transition-colors cursor-pointer touch-manipulation ${
                                    isSelected
                                      ? 'border-sky-300/70 bg-white/10'
                                      : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                                  }`}
                                >
                                  {broken ? (
                                    <div className="w-full h-[64px] bg-white/[0.04] flex items-center justify-center text-[10px] text-slate-500 px-2 text-center">
                                      NASA Archive
                                    </div>
                                  ) : (
                                    <img
                                      src={img.thumbUrl}
                                      alt={img.title}
                                      referrerPolicy="no-referrer"
                                      loading="lazy"
                                      onError={() =>
                                        setFailedImages((prev) => ({ ...prev, [img.thumbUrl]: true }))
                                      }
                                      className="w-full h-[64px] object-cover bg-black"
                                    />
                                  )}
                                  <div className="px-2 py-1">
                                    <div className="text-[10px] font-normal text-slate-200 truncate">
                                      {img.title}
                                    </div>
                                    <div className="text-[9px] text-slate-500 truncate">
                                      {img.credit || 'NASA'}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {expandedMedia && (
                            <div className="rounded-lg bg-white/[0.03] border border-white/10 overflow-hidden">
                              {!failedImages[expandedMedia.thumbUrl] && (
                                <img
                                  src={expandedMedia.thumbUrl}
                                  alt={expandedMedia.title}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedImages((prev) => ({ ...prev, [expandedMedia.thumbUrl]: true }))
                                  }
                                  className="w-full max-h-[176px] object-cover bg-black"
                                />
                              )}
                              <div className="p-2.5 space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="text-[11.5px] font-normal text-slate-100">
                                    {expandedMedia.title}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setExpandedMedia(null)}
                                    className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
                                    aria-label="Close preview"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                {expandedMedia.description && (
                                  <p className="text-[10.5px] text-slate-400 leading-relaxed">
                                    {expandedMedia.description}
                                  </p>
                                )}
                                <div className="text-[9.5px] font-mono text-slate-500">
                                  {expandedMedia.credit}
                                  {expandedMedia.dateCreated ? ` · ${expandedMedia.dateCreated}` : ''}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 4-Band Multi-Wavelength Sky Survey Cutouts */}
                      {focusedDossier.surveyCutouts && focusedDossier.surveyCutouts.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[10.5px] text-slate-400">
                            Multi-Wavelength Sky Cutouts (CDS Aladin HiPS)
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {focusedDossier.surveyCutouts.map((cut) => {
                              const cutBroken = failedImages[cut.imageUrl];
                              return (
                                <button
                                  key={cut.survey}
                                  type="button"
                                  onClick={() =>
                                    setExpandedMedia({
                                      title: `${focusedObject.name} · ${cut.survey} (${cut.band})`,
                                      thumbUrl: cut.imageUrl,
                                      credit: cut.source,
                                      description: `Field of view ${cut.fovDeg.toFixed(2)}° in ${cut.band}.`,
                                    })
                                  }
                                  className="rounded-md overflow-hidden border border-white/10 bg-white/[0.02] hover:border-sky-300/60 text-left transition-colors cursor-pointer"
                                >
                                  {cutBroken ? (
                                    <div className="w-full h-[50px] bg-white/[0.04] flex items-center justify-center text-[9px] font-mono text-slate-500 px-1 text-center">
                                      {cut.band}
                                    </div>
                                  ) : (
                                    <img
                                      src={cut.imageUrl}
                                      alt={cut.survey}
                                      referrerPolicy="no-referrer"
                                      loading="lazy"
                                      onError={() =>
                                        setFailedImages((prev) => ({ ...prev, [cut.imageUrl]: true }))
                                      }
                                      className="w-full h-[50px] object-cover bg-black"
                                    />
                                  )}
                                  <div className="px-1.5 py-0.5 text-[9.5px] text-slate-300 truncate font-mono">
                                    {cut.band}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Wikipedia Knowledge Extract */}
                      {focusedDossier.wikipediaExtract && (
                        <p className="text-[12px] text-slate-300 leading-relaxed">
                          {focusedDossier.wikipediaExtract}
                        </p>
                      )}

                      {focusedDossier.physicalSpecs?.discoveredBy && (
                        <div className="text-[11px] text-slate-400">
                          Discovery: <span className="text-slate-200">{focusedDossier.physicalSpecs.discoveredBy}</span>
                          {focusedDossier.physicalSpecs.discoveryDate
                            ? ` (${focusedDossier.physicalSpecs.discoveryDate})`
                            : ''}
                        </div>
                      )}

                      {focusedDossier.sources.length > 0 && (
                        <div className="text-[10px] font-mono text-slate-500">
                          Sources: {focusedDossier.sources.join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
                </AccordionSection>

                {/* Tucked Accordion 2: Exhaustive Physical & Orbital Parameters */}
                <AccordionSection
                  title="Exhaustive Physical &amp; Orbital Specs"
                  meta={`${specRows.length} fields`}
                  open={openSpecs}
                  onToggle={() => setOpenSpecs((v) => !v)}
                >
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 font-mono tabular-nums">
                    {specRows.map((row) => (
                      <div key={row.label} className="min-w-0">
                        <div className="text-[10px] text-slate-500 font-sans font-light">{row.label}</div>
                        <div className={`text-[11.5px] font-normal truncate ${row.accent || 'text-slate-200'}`}>
                          {row.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </AccordionSection>

                {/* Tucked Accordion 3: Physically Similar Worlds */}
                <AccordionSection
                  title="Similar Celestial Bodies"
                  meta={
                    similarityNeighbors[0]
                      ? `${similarityNeighbors.length} · ${(similarityNeighbors[0].score * 100).toFixed(0)}% top`
                      : `${similarityNeighbors.length}`
                  }
                  open={openSimilar}
                  onToggle={() => setOpenSimilar((v) => !v)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-slate-400">Matching Basis</span>
                    <div className="flex items-center p-0.5 bg-white/[0.03] border border-white/10 rounded-md">
                      {(['hybrid', 'physical', 'semantic'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onSimilarityModeChange(m)}
                          className={`px-2 py-0.5 text-[10px] capitalize rounded transition-colors cursor-pointer ${
                            similarityMode === m ? 'bg-white/14 text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="divide-y divide-white/10 border border-white/10 rounded-lg overflow-hidden">
                    {similarityNeighbors.map((nb) => {
                      const reason =
                        similarityMode === 'semantic'
                          ? nb.sharedConcepts.slice(0, 2).join(', ') || nb.physicalBasis
                          : similarityMode === 'physical'
                          ? nb.physicalBasis
                          : nb.sharedConcepts[0]
                          ? `${nb.sharedConcepts[0]} · ${nb.physicalBasis}`
                          : nb.physicalBasis;
                      return (
                        <button
                          key={nb.object.id}
                          type="button"
                          onClick={() => onFlyToObject(nb.object.id)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.05] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-slate-100 font-normal truncate">{nb.object.name}</div>
                            <div className="text-[10px] text-slate-500 truncate">
                              <span className="capitalize">{nb.object.category.replace(/_/g, ' ')}</span>
                              {' · '}
                              <span className="text-slate-400">{reason}</span>
                            </div>
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-sky-300 shrink-0">
                            {(nb.score * 100).toFixed(0)}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </AccordionSection>
              </div>
            ) : (
              <div className="text-slate-400 py-6">Select any celestial body in the 3D sky to inspect its dossier.</div>
            )}
          </>
        )}

        {/* ============================================================
            TAB 2: CATALOG (SEARCH · KNOWLEDGE MAP · STAR TRAVEL · FEEDS)
            ============================================================ */}
        {activeTab === 'catalog' && (
          <div className="space-y-4">
            {/* Compact 4-Mode Sub-Navigation */}
            <div className="grid grid-cols-4 gap-1 p-0.5 bg-white/[0.03] border border-white/10 rounded-lg">
              {(
                [
                  ['search', 'Search'],
                  ['map', 'Map'],
                  ['travel', 'Travel'],
                  ['feeds', 'Feeds'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCatalogSubTab(key)}
                  className={`py-1.5 px-1.5 text-[11px] font-normal rounded-md transition-colors whitespace-nowrap truncate cursor-pointer ${
                    catalogSubTab === key ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* SUB-TAB A: UNIFIED INSTANT + SEMANTIC CATALOG SEARCH */}
            {catalogSubTab === 'search' && (
              <div className="space-y-3.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (searchText.trim()) onRunRagQuery(searchText.trim());
                  }}
                  className="flex items-center gap-1.5"
                >
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Filter stars, quasars, or ask a question..."
                      className="w-full bg-white/[0.04] border border-white/10 rounded-lg pl-8 pr-2.5 py-2 text-[12px] font-light text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-300/60"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={ragLoading || !searchText.trim()}
                    title="Run semantic catalog query"
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 text-white text-[11.5px] font-normal transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
                  >
                    {ragLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-sky-300" />}
                    <span>Ask</span>
                  </button>
                </form>

                {ragError && (
                  <div className="text-[11px] text-rose-300 bg-rose-950/35 border border-rose-500/25 rounded-lg p-2.5">
                    {ragError}
                  </div>
                )}

                {ragResponse && (
                  <div className="rounded-lg bg-white/[0.03] border border-white/10 p-3 space-y-2">
                    <p className="text-slate-200 leading-relaxed text-[12px]">{ragResponse.answer}</p>
                    <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                      <span className="text-slate-500">Matched:</span>
                      {ragResponse.citations.slice(0, 5).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            onFlyToObject(c.id);
                            onSelectTab('dossier');
                          }}
                          className="text-sky-300 hover:underline font-normal cursor-pointer"
                        >
                          {c.name} ({(c.score * 100).toFixed(0)}%)
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Instant Filtered Catalog Jump List */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                    <span>
                      {searchText.trim()
                        ? `${filteredCatalog.length} matches for “${searchText.trim()}”`
                        : `Indexed Catalog (${catalog.length} bodies)`}
                    </span>
                    <button
                      type="button"
                      disabled={isIndexingEmbeddings}
                      onClick={onIndexAllEmbeddings}
                      className="text-sky-300 hover:text-sky-200 disabled:opacity-40 cursor-pointer"
                    >
                      {isIndexingEmbeddings
                        ? 'Cross-matching...'
                        : `Archive Index ${dbStats.semanticEmbeddedCount}/${dbStats.totalObjects}`}
                    </button>
                  </div>
                  {indexingProgress && <div className="text-[10.5px] text-sky-300">{indexingProgress}</div>}

                  <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg max-h-[340px] overflow-y-auto obs-scroll">
                    {filteredCatalog.map((item) => {
                      const active = item.id === focusedObject?.id;
                      const comp = computeBodyKnowledgeScore(item, dossiers.get(item.id));
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onFlyToObject(item.id);
                            onSelectTab('dossier');
                          }}
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                            active ? 'bg-white/10' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-normal text-slate-100 truncate">{item.name}</div>
                            <div className="text-[10px] text-slate-500 capitalize truncate">
                              {item.category.replace(/_/g, ' ')}
                              {item.spectralClass ? ` · ${item.spectralClass}` : ''} · {item.source}
                            </div>
                          </div>
                          <span className="text-[10.5px] font-mono tabular-nums text-slate-400 shrink-0">
                            <span className={comp.scorePct >= 72 ? 'text-emerald-300/90' : 'text-slate-500'}>
                              {comp.scorePct}%
                            </span>
                            {' · '}
                            {item.coords
                              ? item.coords.distanceLy >= 1e6
                                ? `${(item.coords.distanceLy / 1e6).toFixed(1)} Mly`
                                : `${Math.round(item.coords.distanceLy).toLocaleString()} ly`
                              : item.orbit
                              ? `${item.orbit.semiMajorAxisAu.toFixed(2)} AU`
                              : ''}
                          </span>
                        </button>
                      );
                    })}
                    {filteredCatalog.length === 0 && (
                      <div className="p-4 text-center text-[11px] text-slate-500">
                        No local matches — click Ask to search semantically or open Observatories to harvest more sky data.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* SUB-TAB B: LIVE OBSERVATORIES & 15-MIN PROGRESSIVE HARVESTER */}
            {catalogSubTab === 'feeds' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[12.5px] font-normal text-slate-100">Sky Survey Feeds</div>
                    <div className="text-[10.5px] text-slate-400">
                      Live astronomical observatory sync &amp; parameter enrichment
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-300 flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3 text-emerald-400" />
                    <span>{formatCountdown(harvesterStatus?.nextRunAt ?? null, nowMs)}</span>
                  </span>
                </div>

                {/* Summary Strip (Unboxed Typography) */}
                <div className="grid grid-cols-3 gap-2 py-2 border-y border-white/10 font-mono tabular-nums text-center">
                  <div>
                    <div className="text-[13px] font-normal text-emerald-300">
                      +{harvesterStatus?.totalHarvestedObjects ?? 0}
                    </div>
                    <div className="text-[10px] text-slate-500 font-sans">Bodies</div>
                  </div>
                  <div>
                    <div className="text-[13px] font-normal text-sky-300">
                      {harvesterStatus?.totalEnrichedPatches ?? 0}
                    </div>
                    <div className="text-[10px] text-slate-500 font-sans">Specs Filled</div>
                  </div>
                  <div>
                    <div className="text-[13px] font-normal text-violet-300">
                      {harvesterStatus?.totalHarvestedDossiers ?? 0}
                    </div>
                    <div className="text-[10px] text-slate-500 font-sans">Dossiers</div>
                  </div>
                </div>

                {/* Schedule Controls */}
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Harvester interval"
                    value={harvesterStatus?.intervalMinutes ?? 15}
                    onChange={(e) => onUpdateHarvesterConfig({ intervalMinutes: Number(e.target.value) })}
                    className="flex-1 min-h-[34px] bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1 text-[11.5px] font-light text-slate-200 focus:outline-none cursor-pointer"
                  >
                    <option value={5} className="bg-[#050505]">
                      Every 5 min
                    </option>
                    <option value={15} className="bg-[#050505]">
                      Every 15 min
                    </option>
                    <option value={30} className="bg-[#050505]">
                      Every 30 min
                    </option>
                    <option value={60} className="bg-[#050505]">
                      Every 1 hour
                    </option>
                    <option value={120} className="bg-[#050505]">
                      Every 2 hours
                    </option>
                  </select>

                  <button
                    type="button"
                    disabled={harvesterStatus?.isRunning}
                    onClick={onRunHarvesterNow}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-400/90 hover:bg-emerald-300 text-slate-950 font-medium text-[11.5px] flex items-center gap-1.5 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    {harvesterStatus?.isRunning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>{harvesterStatus?.isRunning ? 'Pulling...' : 'Pull Batch'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdateHarvesterConfig({ enabled: !(harvesterStatus?.enabled ?? true) })}
                    className={`min-h-[34px] px-2.5 py-1.5 rounded-lg border text-[11px] font-normal transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      harvesterStatus?.enabled
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                        : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {harvesterStatus?.enabled ? 'Auto On' : 'Paused'}
                  </button>
                </div>

                {(harvesterError || ingestError) && (
                  <div className="text-[11px] text-rose-300 bg-rose-950/35 border border-rose-500/25 rounded-lg p-2.5">
                    {harvesterError || ingestError}
                  </div>
                )}

                {/* 11 Live Public Observatory Feeds */}
                {harvesterStatus && (
                  <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg max-h-[260px] overflow-y-auto obs-scroll">
                    {harvesterStatus.sources.map((src) => {
                      const busy = ingestingSource === src.id;
                      return (
                        <div key={src.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={src.enabled}
                                onChange={(e) =>
                                  onUpdateHarvesterConfig({
                                    sourceEnabled: { [src.id]: e.target.checked },
                                  })
                                }
                                aria-label={`Enable ${src.label}`}
                                className="accent-emerald-400 cursor-pointer"
                              />
                              <span className="text-[11.5px] font-normal text-slate-100 truncate">
                                {src.label}
                              </span>
                              <span className="text-[10px] font-mono text-emerald-300/90 shrink-0">
                                +{src.totalFetched}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 truncate pl-5">
                              {src.cursorLabel} · {src.cooldownMinutes}m
                              {src.lastStatus === 'error' ? ' · backoff' : ''}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={ingestingSource !== null}
                            onClick={() => onRunHarvesterSource(src.id)}
                            title={`Pull next page from ${src.label}`}
                            className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-md bg-white/[0.04] hover:bg-white/12 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 shrink-0 cursor-pointer"
                          >
                            {busy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Tucked AI Discovery Loop + Import/Export Tools */}
                <AccordionSection
                  title="Autonomous Survey &amp; Catalog Export"
                  meta={cronStatus?.enabled ? 'active' : 'paused'}
                  open={openDiscoveryTools}
                  onToggle={() => setOpenDiscoveryTools((v) => !v)}
                >
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="Discovery interval"
                        value={cronStatus?.intervalHours ?? 1}
                        onChange={(e) => onUpdateCronConfig({ intervalHours: Number(e.target.value) })}
                        className="bg-white/[0.04] border border-white/10 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value={0.5} className="bg-[#050505]">Every 30m</option>
                        <option value={1} className="bg-[#050505]">Every 1h</option>
                        <option value={2} className="bg-[#050505]">Every 2h</option>
                        <option value={4} className="bg-[#050505]">Every 4h</option>
                      </select>
                      <select
                        aria-label="Discovery focus"
                        value={cronStatus?.focusDomain ?? 'auto_balance'}
                        onChange={(e) => onUpdateCronConfig({ focusDomain: e.target.value as AgentFocusDomain })}
                        className="bg-white/[0.04] border border-white/10 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="auto_balance" className="bg-[#050505]">Auto-Balance</option>
                        <option value="black_holes_quasars" className="bg-[#050505]">Black Holes &amp; QSOs</option>
                        <option value="nebulae_pulsars" className="bg-[#050505]">Nebulae &amp; Pulsars</option>
                        <option value="habitable_exoplanets" className="bg-[#050505]">Exoplanets</option>
                        <option value="deep_sky_nebulae" className="bg-[#050505]">Deep Sky</option>
                        <option value="extragalactic_clusters" className="bg-[#050505]">Clusters</option>
                        <option value="solar_minor_bodies" className="bg-[#050505]">Sol Minor Bodies</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={cronStatus?.isRunning}
                        onClick={onRunCronNow}
                        className="flex-1 py-1.5 px-3 rounded-lg bg-white/12 hover:bg-white/20 text-white text-[11px] font-normal flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer"
                      >
                        {cronStatus?.isRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                        <span>{cronStatus?.isRunning ? 'Discovering...' : 'Discover New Objects'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateCronConfig({ enabled: !(cronStatus?.enabled ?? true) })}
                        className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/[0.03] text-[11px] text-slate-300 hover:text-white cursor-pointer"
                      >
                        {cronStatus?.enabled ? 'On' : 'Paused'}
                      </button>
                    </div>
                    {cronError && <div className="text-[11px] text-rose-300">{cronError}</div>}

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) onImportJsonFile(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300 text-[11px] cursor-pointer"
                      >
                        <Upload className="w-3 h-3" />
                        <span>Import</span>
                      </button>
                      <button
                        type="button"
                        onClick={onExportCatalogJson}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300 text-[11px] cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export</span>
                      </button>
                      <button
                        type="button"
                        onClick={onResetCatalogSeed}
                        className="py-1.5 px-2.5 rounded-lg bg-white/[0.04] hover:bg-rose-950/50 border border-white/10 text-slate-400 hover:text-rose-300 text-[11px] cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                </AccordionSection>

                {/* Tucked Activity Log */}
                {((harvesterStatus?.recentCycles.length ?? 0) > 0 || ingestionLogs.length > 0) && (
                  <AccordionSection
                    title="Recent Harvest Activity"
                    meta={`${(harvesterStatus?.recentCycles.length ?? 0) + ingestionLogs.length} events`}
                    open={openActivityLog}
                    onToggle={() => setOpenActivityLog((v) => !v)}
                  >
                    <div className="space-y-1.5 max-h-[150px] overflow-y-auto obs-scroll font-mono text-[10.5px]">
                      {harvesterStatus?.recentCycles.slice(0, 6).map((cyc) => (
                        <div key={cyc.id} className="flex items-center justify-between gap-2 text-slate-400">
                          <span className={cyc.status === 'success' ? 'text-slate-300 truncate' : 'text-rose-300 truncate'}>
                            {cyc.message}
                          </span>
                          <span className="text-slate-500 shrink-0">{(cyc.durationMs / 1000).toFixed(1)}s</span>
                        </div>
                      ))}
                      {ingestionLogs.slice(0, 5).map((log) => (
                        <div key={log.id} className="flex items-center justify-between gap-2 text-slate-400">
                          <span className="truncate">{log.source} · {log.message}</span>
                          <span className="text-emerald-300 shrink-0">+{log.addedCount}</span>
                        </div>
                      ))}
                    </div>
                  </AccordionSection>
                )}
              </div>
            )}

            {/* SUB-TAB C: KNOWLEDGE MAPS (H-R DIAGRAM · ALL-SKY COVERAGE · CONCEPT GRAPH) */}
            {catalogSubTab === 'map' && (
              <div className="space-y-3">
                <KnowledgeMapView
                  catalog={catalog}
                  dossiers={dossiers}
                  focusedObject={focusedObject}
                  neighbors={similarityNeighbors}
                  similarityMode={similarityMode}
                  onSimilarityModeChange={onSimilarityModeChange}
                  onFlyToObject={(id) => {
                    onFlyToObject(id);
                  }}
                />

                <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg overflow-hidden">
                  {similarityNeighbors.map((nb) => {
                    const reason =
                      nb.sharedConcepts.length > 0
                        ? `${nb.sharedConcepts.slice(0, 2).join(', ')} · ${nb.physicalBasis}`
                        : nb.physicalBasis;
                    return (
                      <button
                        key={nb.object.id}
                        type="button"
                        onClick={() => {
                          onFlyToObject(nb.object.id);
                          onSelectTab('dossier');
                        }}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.05] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-100 font-normal truncate">{nb.object.name}</div>
                          <div className="text-[10px] text-slate-500 truncate">{reason}</div>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-sky-300 shrink-0">
                          {(nb.score * 100).toFixed(0)}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SUB-TAB D: RELATIVISTIC STAR TRAVEL & DIJKSTRA STEPPING-STONE ROUTER */}
            {catalogSubTab === 'travel' && (
              <StarTravelPanel
                catalog={catalog}
                focusedObject={focusedObject}
                originId={travelOriginId}
                destinationId={travelDestinationId}
                profileId={travelProfileId}
                maxHopLy={travelMaxHopLy}
                routeOverlayActive={travelRouteOverlayActive}
                itinerary={travelItinerary}
                onOriginChange={onTravelOriginChange}
                onDestinationChange={onTravelDestinationChange}
                onProfileChange={onTravelProfileChange}
                onMaxHopChange={onTravelMaxHopChange}
                onToggleRouteOverlay={onToggleTravelRouteOverlay}
                onFlyToObject={(id) => onFlyToObject(id)}
              />
            )}
          </div>
        )}

        {activeTab === 'darkmatter' && (
          <DarkMatterWorkbenchPanel catalog={catalog} onFlyToObject={onFlyToObject} />
        )}

        {/* ============================================================
            TAB 3: ENGINEERING DOCS & SEMVER AUTOMATION (ALLOWLISTED)
            ============================================================ */}
        {activeTab === 'docs' && canAccessDocs && <DocsWorkbenchPanel getIdToken={getIdToken} />}
      </div>
    </aside>
  );
}
