import { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Globe2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { CatalogObject, PhysicsSolverMode } from '../types/astronomy';
import type { EngineTelemetryTick } from '../engine/UniverseEngine';
import { REAL_TIME_DAYS_PER_SEC, simYearsToUtcDate } from '../data/seedCatalog';
import { formatViewRadiusParts } from './ObservatoryHud';

interface BottomControlDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  catalog: CatalogObject[];
  focusedId: string;
  onFocusChange: (id: string) => void;
  logD: number;
  minLogD: number;
  onLogDChange: (val: number) => void;
  timeRate: number;
  onTimeRateChange: (rate: number) => void;
  onSyncLiveUtc: () => void;
  solverMode: PhysicsSolverMode;
  onSolverModeChange: (mode: PhysicsSolverMode) => void;
  jupiterMassMult: number;
  onJupiterMassChange: (mult: number) => void;
  relativity1PN: boolean;
  onRelativityChange: (v: boolean) => void;
  gridVisible: boolean;
  onGridVisibleChange: (v: boolean) => void;
  orbitsVisible: boolean;
  onToggleOrbits: () => void;
  onResetEpoch: () => void;
  telemetry: EngineTelemetryTick | null;
  journeyActive: boolean;
  onToggleJourney: () => void;
  labelsVisible: boolean;
  onToggleLabels: () => void;
  vectorsVisible: boolean;
  onToggleVectors: () => void;
  similarityLinksVisible: boolean;
  onToggleSimilarityLinks: () => void;
  scaleFactor: number;
  expansionRate: number;
  onExpansionRateChange: (rate: number) => void;
  expansionPaused: boolean;
  onToggleExpansionPaused: () => void;
  motionBlur: number;
  onMotionBlurChange: (val: number) => void;
  galacticHelixActive: boolean;
  onToggleGalacticHelix: () => void;
  onEnterEarthSurface?: () => void;
  authUserEmail?: string | null;
  onSignIn?: () => void;
  onSignOut?: () => void;
}

const SCALE_PRESETS: Array<{ label: string; logD: number }> = [
  { label: 'Sol', logD: -3.1 },
  { label: 'Stars', logD: 1.5 },
  { label: 'Galaxy', logD: 4.9 },
  { label: 'Web', logD: 10.6 },
];

export function BottomControlDock({
  collapsed,
  onToggleCollapse,
  catalog,
  focusedId,
  onFocusChange,
  logD,
  minLogD,
  onLogDChange,
  timeRate,
  onTimeRateChange,
  onSyncLiveUtc,
  solverMode,
  onSolverModeChange,
  jupiterMassMult,
  onJupiterMassChange,
  relativity1PN,
  onRelativityChange,
  gridVisible,
  onGridVisibleChange,
  orbitsVisible,
  onToggleOrbits,
  onResetEpoch,
  telemetry,
  journeyActive,
  onToggleJourney,
  labelsVisible,
  onToggleLabels,
  vectorsVisible,
  onToggleVectors,
  similarityLinksVisible,
  onToggleSimilarityLinks,
  scaleFactor,
  expansionRate,
  onExpansionRateChange,
  expansionPaused,
  onToggleExpansionPaused,
  motionBlur,
  onMotionBlurChange,
  galacticHelixActive,
  onToggleGalacticHelix,
  onEnterEarthSurface,
  authUserEmail,
  onSignIn,
  onSignOut,
}: BottomControlDockProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const swipeStartY = useRef<number | null>(null);
  const lastActiveRateRef = useRef<number>(REAL_TIME_DAYS_PER_SEC);

  const isRealTime = Math.abs(timeRate - REAL_TIME_DAYS_PER_SEC) < 1e-8;
  if (timeRate > 0) {
    lastActiveRateRef.current = timeRate;
  }

  const grouped = useMemo(() => {
    const solar = catalog.filter(
      (c) => c.category === 'planet' || c.category === 'dwarf_planet' || c.category === 'minor_body'
    );
    const moons = catalog.filter((c) => c.category === 'moon');
    const blackHolesQuasars = catalog.filter(
      (c) => c.category === 'black_hole' || c.category === 'quasar'
    );
    const nebulaeGas = catalog.filter(
      (c) => c.category === 'nebula' || c.category === 'gas_field'
    );
    const pulsarsSnr = catalog.filter(
      (c) => c.category === 'pulsar' || c.category === 'supernova_remnant'
    );
    const exoHosts = catalog.filter((c) => c.category === 'exoplanet_host');
    const stars = catalog.filter((c) => c.category === 'nearby_star');
    const deepSky = catalog.filter((c) => c.category === 'deep_sky');
    const extra = catalog.filter((c) => c.category === 'extragalactic');
    return { solar, moons, blackHolesQuasars, nebulaeGas, pulsarsSnr, exoHosts, stars, deepSky, extra };
  }, [catalog]);

  const radius = telemetry ? formatViewRadiusParts(telemetry.viewRadiusLy) : { value: '63', unit: 'AU' };
  const diag = telemetry?.diagnostics;
  const simUtcLabel = useMemo(() => {
    const yrs = telemetry?.simTimeYears;
    if (yrs === undefined) return '';
    return simYearsToUtcDate(yrs).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }, [telemetry?.simTimeYears]);

  const timeRateSelectValue = isRealTime ? 'realtime' : String(timeRate);

  return (
    <div
      className="absolute left-1/2 z-20 w-[min(780px,calc(100%-1.5rem))] pointer-events-none transition-transform duration-200 ease-out"
      style={{
        bottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        transform: collapsed ? 'translate(-50%, calc(100% - 28px))' : 'translate(-50%, 0)',
      }}
    >
      {/* Bounded Scrollable Simulation & Viewport Options Popover */}
      {settingsOpen && !collapsed && (
        <div className="pointer-events-auto ml-auto mb-2 w-[min(340px,calc(100%-0.5rem))] max-h-[min(68dvh,calc(100dvh-148px))] overflow-y-auto obs-scroll overscroll-contain bg-[#030303]/95 backdrop-blur-xl border border-white/12 rounded-xl p-4 space-y-3.5 text-xs text-white/90 shadow-2xl">
          <div className="sticky top-0 -mt-1 pt-1 pb-2.5 bg-[#030303]/95 backdrop-blur-md flex items-center justify-between border-b border-white/10 z-10">
            <span className="font-normal tracking-[0.04em] text-white">Simulation &amp; Overlays</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="Close simulation settings"
              className="p-1 text-white/45 hover:text-white rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Live Epoch & Integrator */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>Orbital Integrator</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onSyncLiveUtc}
                  className="flex items-center gap-1 text-emerald-300/90 hover:text-emerald-200 transition-colors cursor-pointer"
                  title="Jump to live UTC time at 1s/s"
                >
                  <span>Live UTC</span>
                </button>
                <span className="text-white/15">|</span>
                <button
                  type="button"
                  onClick={onResetEpoch}
                  className="flex items-center gap-1 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1 p-0.5 bg-white/[0.03] border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => onSolverModeChange('kepler3d')}
                className={`py-1.5 px-2 text-[11px] font-normal rounded-md transition-colors cursor-pointer ${
                  solverMode === 'kepler3d' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Kepler 3D
              </button>
              <button
                type="button"
                onClick={() => onSolverModeChange('nbody_verlet')}
                className={`py-1.5 px-2 text-[11px] font-normal rounded-md transition-colors cursor-pointer ${
                  solverMode === 'nbody_verlet'
                    ? 'bg-amber-400/20 text-amber-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                N-Body Verlet
              </button>
            </div>
            {diag && (
              <div className="flex items-center justify-between text-[10.5px] font-mono font-light tabular-nums text-slate-400">
                <span>{diag.bodyCount} integrated bodies</span>
                <span>drift {diag.energyDriftPct.toExponential(2)}%</span>
              </div>
            )}
          </div>

          {/* Gravity Perturbation & GR */}
          <div className="space-y-2 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300">Jupiter Mass</span>
              <span className="font-mono font-light tabular-nums text-amber-300">{jupiterMassMult.toFixed(1)}× M♃</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={15}
              step={0.1}
              value={jupiterMassMult}
              onChange={(e) => onJupiterMassChange(Number(e.target.value))}
              aria-label="Jupiter mass multiplier"
              className="cosmic-slider w-full"
            />
            <label className="flex items-center justify-between cursor-pointer text-[11px] text-slate-300">
              <span>1PN General Relativity Precession</span>
              <input
                type="checkbox"
                checked={relativity1PN}
                onChange={(e) => onRelativityChange(e.target.checked)}
                className="accent-sky-300 w-3.5 h-3.5 cursor-pointer"
              />
            </label>
            {diag && (
              <div className="text-[10px] font-mono text-slate-400 flex items-center justify-between">
                <span>Mercury 1PN Perihelion Shift</span>
                <span className={relativity1PN ? 'text-sky-300' : 'text-slate-500'}>
                  {relativity1PN ? `+${diag.mercury1PNRateArcsecCy.toFixed(2)}″/cy` : '0.00″/cy (Newtonian)'}
                </span>
              </div>
            )}
          </div>

          {/* 3D Viewport Overlays */}
          <div className="space-y-2 pt-3 border-t border-white/10 text-[11px] text-slate-300">
            <div className="text-slate-400">3D Viewport Overlays</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={labelsVisible}
                  onChange={onToggleLabels}
                  className="accent-sky-300 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Labels</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gridVisible}
                  onChange={(e) => onGridVisibleChange(e.target.checked)}
                  className="accent-sky-300 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Ecliptic Grid</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={orbitsVisible}
                  onChange={onToggleOrbits}
                  className="accent-sky-300 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Orbit Paths</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vectorsVisible}
                  onChange={onToggleVectors}
                  className="accent-sky-300 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Velocity Vectors</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={similarityLinksVisible}
                  onChange={onToggleSimilarityLinks}
                  className="accent-sky-300 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Similarity Links</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-amber-200/90">
                <input
                  type="checkbox"
                  checked={galacticHelixActive}
                  onChange={onToggleGalacticHelix}
                  className="accent-amber-400 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Helical Sol</span>
              </label>
            </div>
          </div>

          {/* Cosmological Expansion a(t) */}
          <div className="space-y-2.5 pt-3 border-t border-white/10 text-[11px] text-slate-300">
            <div className="flex items-center justify-between text-slate-400">
              <span>Universe Expansion a(t)</span>
              <span className="font-mono text-sky-300">
                a = {scaleFactor.toFixed(isRealTime ? 6 : 3)} (z = {Math.max(0, 1 / scaleFactor - 1).toFixed(2)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onToggleExpansionPaused}
                className="px-2.5 py-1 bg-white/[0.06] hover:bg-white/12 rounded border border-white/10 text-white cursor-pointer"
              >
                {expansionPaused ? 'Resume Expansion' : 'Pause Expansion'}
              </button>
              {isRealTime ? (
                <span className="font-mono text-[10px] text-emerald-300/90">1:1 Hubble Rate (H₀)</span>
              ) : (
                <select
                  aria-label="Expansion speed"
                  value={expansionRate}
                  onChange={(e) => onExpansionRateChange(Number(e.target.value))}
                  className="bg-white/[0.04] text-slate-200 border border-white/10 rounded px-2 py-1 font-mono text-[10px] cursor-pointer"
                >
                  <option value={1e5}>100k yr/s</option>
                  <option value={1e6}>1M yr/s</option>
                  <option value={2e6}>2M yr/s</option>
                  <option value={1e7}>10M yr/s</option>
                  <option value={5e7}>50M yr/s</option>
                </select>
              )}
            </div>
          </div>

          {/* Motion Blur Control */}
          <div className="space-y-1.5 pt-3 border-t border-white/10 text-[11px] text-slate-300">
            <div className="flex items-center justify-between text-slate-400">
              <span>Cinematic Motion Blur</span>
              <span className="font-mono text-sky-300">{(motionBlur * 100).toFixed(0)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.85}
              step={0.05}
              value={motionBlur}
              onChange={(e) => onMotionBlurChange(Number(e.target.value))}
              className="cosmic-slider w-full"
            />
          </div>

          {/* Discreet Optional Account Control */}
          {(onSignIn || onSignOut) && (
            <div className="space-y-1.5 pt-3 border-t border-white/10 text-[11px] text-slate-300">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Account (Optional)</span>
                {authUserEmail ? (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="px-2.5 py-1 bg-white/[0.06] hover:bg-white/12 rounded border border-white/10 text-slate-200 cursor-pointer"
                  >
                    Sign out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="px-2.5 py-1 bg-white/[0.06] hover:bg-white/12 rounded border border-white/10 text-slate-200 cursor-pointer"
                  >
                    Sign in
                  </button>
                )}
              </div>
              {authUserEmail && (
                <div className="text-[10px] font-mono text-slate-500 truncate">{authUserEmail}</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Subtle Collapse Handle (Hotkey H) */}
      <div className="flex justify-center mb-1">
        <button
          type="button"
          onClick={onToggleCollapse}
          onPointerDown={(e) => {
            swipeStartY.current = e.clientY;
          }}
          onPointerUp={(e) => {
            if (swipeStartY.current === null) return;
            const dy = e.clientY - swipeStartY.current;
            swipeStartY.current = null;
            if (dy > 24 && !collapsed) onToggleCollapse();
            else if (dy < -24 && collapsed) onToggleCollapse();
          }}
          className="pointer-events-auto flex items-center gap-1 px-2.5 py-0.5 rounded-t-md bg-[#030303]/85 backdrop-blur-xl border border-b-0 border-white/10 text-[10px] font-light tracking-[0.06em] text-white/50 hover:text-white transition-colors cursor-pointer touch-manipulation"
          title="Toggle controls (H)"
        >
          {collapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          <span>{collapsed ? 'Controls' : 'Hide'}</span>
        </button>
      </div>

      {/* Whisper-Thin Unified Bottom Control Bar */}
      <div className="pointer-events-auto bg-[#030303]/85 backdrop-blur-xl border border-white/10 rounded-xl px-3 py-2 flex flex-col gap-1.5">
        {/* Main Control Line */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <select
            aria-label="Focus astronomical body"
            value={focusedId}
            onChange={(e) => onFocusChange(e.target.value)}
            className="min-h-[36px] sm:min-h-[32px] bg-white/[0.04] text-white border border-white/10 rounded-lg px-2.5 py-1 text-[12px] font-normal focus:outline-none focus:border-white/30 max-w-[155px] sm:max-w-[175px] shrink-0 cursor-pointer touch-manipulation"
          >
            <option value="sol-sun" className="bg-[#050505]">
              Sol
            </option>
            <optgroup label="Sol System" className="bg-[#050505]">
              {grouped.solar.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#050505]">
                  {o.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Moons" className="bg-[#050505]">
              {grouped.moons.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#050505]">
                  {o.name}
                </option>
              ))}
            </optgroup>
            {grouped.blackHolesQuasars.length > 0 && (
              <optgroup label="Black Holes &amp; Quasars" className="bg-[#050505]">
                {grouped.blackHolesQuasars.map((o) => (
                  <option key={o.id} value={o.id} className="bg-[#050505]">
                    {o.name}
                  </option>
                ))}
              </optgroup>
            )}
            {grouped.nebulaeGas.length > 0 && (
              <optgroup label="Nebulae &amp; Gas" className="bg-[#050505]">
                {grouped.nebulaeGas.map((o) => (
                  <option key={o.id} value={o.id} className="bg-[#050505]">
                    {o.name}
                  </option>
                ))}
              </optgroup>
            )}
            {grouped.pulsarsSnr.length > 0 && (
              <optgroup label="Pulsars &amp; SNRs" className="bg-[#050505]">
                {grouped.pulsarsSnr.map((o) => (
                  <option key={o.id} value={o.id} className="bg-[#050505]">
                    {o.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Exoplanets" className="bg-[#050505]">
              {grouped.exoHosts.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#050505]">
                  {o.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Stars" className="bg-[#050505]">
              {grouped.stars.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#050505]">
                  {o.name}
                </option>
              ))}
            </optgroup>
            {grouped.deepSky.length > 0 && (
              <optgroup label="Clusters &amp; Deep Sky" className="bg-[#050505]">
                {grouped.deepSky.map((o) => (
                  <option key={o.id} value={o.id} className="bg-[#050505]">
                    {o.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Galaxies &amp; Cosmic Web" className="bg-[#050505]">
              {grouped.extra.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#050505]">
                  {o.name}
                </option>
              ))}
            </optgroup>
          </select>

          {focusedId === 'sol-earth' && onEnterEarthSurface && (
            <button
              type="button"
              onClick={onEnterEarthSurface}
              className="min-h-[34px] sm:min-h-[30px] flex items-center gap-1.5 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer touch-manipulation"
              title="Launch Earth 3D Globe & Street View (or zoom within 200,000 km)"
            >
              <Globe2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="hidden xs:inline">Earth 3D</span>
            </button>
          )}

          {/* Logarithmic Scale Scrubber */}
          <div className="flex items-center gap-2 flex-1 min-w-[130px]">
            <input
              type="range"
              min={minLogD}
              max={11.2}
              step={0.01}
              value={Math.max(minLogD, logD)}
              onChange={(e) => onLogDChange(Number(e.target.value))}
              aria-label="Cosmic scale"
              className="cosmic-slider flex-1"
            />
            <span className="text-[11px] font-mono font-light tabular-nums text-slate-300 whitespace-nowrap shrink-0 w-[66px] text-right">
              {radius.value} {radius.unit}
            </span>
          </div>

          {/* Time Play/Pause + Rate + Tour + Settings */}
          <div className="flex items-center gap-1 shrink-0 ml-auto sm:ml-0">
            <button
              type="button"
              onClick={() => onTimeRateChange(timeRate === 0 ? lastActiveRateRef.current : 0)}
              aria-label={timeRate === 0 ? 'Play simulation time' : 'Pause simulation time'}
              className="min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] flex items-center justify-center rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-200 transition-colors cursor-pointer touch-manipulation"
            >
              {timeRate === 0 ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>

            <select
              aria-label="Time rate"
              value={timeRateSelectValue}
              onChange={(e) => {
                const v = e.target.value;
                onTimeRateChange(v === 'realtime' ? REAL_TIME_DAYS_PER_SEC : Number(v));
              }}
              className="min-h-[34px] sm:min-h-[30px] bg-white/[0.04] text-slate-300 border border-white/10 rounded-lg px-2 py-1 text-[11px] font-mono font-light tabular-nums focus:outline-none cursor-pointer touch-manipulation"
            >
              <option value="0" className="bg-[#050505]">
                0×
              </option>
              <option value="realtime" className="bg-[#050505]">
                Real-Time (1s/s)
              </option>
              <option value="1" className="bg-[#050505]">
                1 d/s
              </option>
              <option value="30" className="bg-[#050505]">
                30 d/s
              </option>
              <option value="365" className="bg-[#050505]">
                1 yr/s
              </option>
              <option value="3650" className="bg-[#050505]">
                10 yr/s
              </option>
            </select>

            <button
              type="button"
              onClick={onToggleJourney}
              className={`min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer touch-manipulation ${
                journeyActive
                  ? 'bg-sky-400/20 border-sky-300/40 text-sky-200'
                  : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white hover:bg-white/10'
              }`}
              title="Guided cosmic scale journey"
            >
              <Compass className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-expanded={settingsOpen}
              aria-label="Simulation & overlay options"
              title="Orbital solver & viewport overlays"
              className={`min-w-[34px] min-h-[34px] sm:min-w-[30px] sm:min-h-[30px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer touch-manipulation ${
                settingsOpen
                  ? 'bg-white/14 border-white/25 text-white'
                  : 'bg-white/[0.04] border-white/10 text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Quiet Scale Jump Links + Live UTC Epoch */}
        <div className="flex items-center justify-between gap-2 px-0.5 text-[10.5px] font-light text-slate-500">
          <div className="flex items-center gap-3">
            {SCALE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onLogDChange(preset.logD)}
                className="hover:text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2.5 font-mono font-light tabular-nums">
            {simUtcLabel && (
              <button
                type="button"
                onClick={onSyncLiveUtc}
                className={`hidden sm:inline transition-colors cursor-pointer ${
                  isRealTime ? 'text-emerald-300/85 hover:text-emerald-200' : 'text-slate-400 hover:text-sky-300'
                }`}
                title="Click to sync epoch to live UTC (1:1 Real-Time)"
              >
                {simUtcLabel}
              </button>
            )}
            <span className="text-slate-500">10^{logD.toFixed(1)} ly</span>
          </div>
        </div>
      </div>
    </div>
  );
}
