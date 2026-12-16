import { ArrowUp, BookOpen, Compass, Globe2, Orbit } from 'lucide-react';
import type { EngineTelemetryTick } from '../engine/UniverseEngine';
import { AU_IN_LY, KM_IN_AU, REAL_TIME_DAYS_PER_SEC, simYearsToUtcDate } from '../data/seedCatalog';

export type WorkbenchTab = 'dossier' | 'catalog' | 'darkmatter' | 'docs' | null;

interface ObservatoryHudProps {
  telemetry: EngineTelemetryTick | null;
  catalogCount: number;
  activeTab: WorkbenchTab;
  onSelectTab: (tab: WorkbenchTab) => void;
  focusedId: string;
  focusedName: string;
  timeRate: number;
  canAccessDocs?: boolean;
  onScrollToOverview?: () => void;
  onEnterEarthSurface?: () => void;
}

export function formatViewRadiusParts(D: number): { value: string; unit: string } {
  const au = D / AU_IN_LY;
  if (au < 0.02) {
    const km = au / KM_IN_AU;
    if (km >= 1e6) {
      return { value: (km / 1e6).toFixed(2), unit: 'M km' };
    }
    return { value: Math.round(km).toLocaleString(), unit: 'km' };
  }
  if (D < 1e-3) {
    return { value: au < 10 ? au.toFixed(2) : Math.round(au).toLocaleString(), unit: 'AU' };
  }
  if (D < 1e3) {
    return { value: D < 10 ? D.toFixed(2) : Math.round(D).toLocaleString(), unit: 'ly' };
  }
  if (D < 1e6) {
    const kly = D / 1e3;
    return { value: kly < 10 ? kly.toFixed(2) : Math.round(kly).toLocaleString(), unit: 'kly' };
  }
  if (D < 1e9) {
    const mly = D / 1e6;
    return { value: mly < 10 ? mly.toFixed(2) : Math.round(mly).toLocaleString(), unit: 'Mly' };
  }
  return { value: (D / 1e9).toFixed(2), unit: 'Gly' };
}

export function ObservatoryHud({
  telemetry,
  catalogCount,
  activeTab,
  onSelectTab,
  focusedId,
  focusedName,
  timeRate,
  canAccessDocs = false,
  onScrollToOverview,
  onEnterEarthSurface,
}: ObservatoryHudProps) {
  const radius = telemetry ? formatViewRadiusParts(telemetry.viewRadiusLy) : { value: '63', unit: 'AU' };
  const simYears = telemetry?.simTimeYears ?? 0;
  const isRealTime = Math.abs(timeRate - REAL_TIME_DAYS_PER_SEC) < 1e-8;
  const utcDateStr = telemetry ? simYearsToUtcDate(simYears).toISOString().slice(0, 10) : '';

  return (
    <header className="absolute inset-x-4 sm:inset-x-6 top-4 z-20 flex items-center justify-between gap-2.5 pointer-events-none">
      {/* Top-Left Overview Back-Jump + Selected Celestial Body Anchor */}
      <div className="pointer-events-auto flex items-center gap-2 min-w-0 max-w-[58vw] sm:max-w-[62vw]">
        {onScrollToOverview && (
          <button
            type="button"
            onClick={onScrollToOverview}
            className="flex items-center gap-1 bg-[#030303]/85 hover:bg-[#080808] border border-white/10 hover:border-white/25 rounded-lg px-2.5 py-1.5 sm:py-2 text-[10.5px] font-mono uppercase tracking-[0.14em] text-white/60 hover:text-white transition-colors shrink-0 cursor-pointer touch-manipulation"
            title="Back to /SD Space Division overview"
          >
            <ArrowUp className="w-3 h-3 text-blue-400" />
            <span className="hidden xs:inline">/SD</span>
          </button>
        )}

        <div className="flex items-center gap-2 sm:gap-3 bg-[#030303]/85 border border-white/10 rounded-lg px-3 py-1.5 sm:px-3.5 sm:py-2 min-w-0">
          <button
            type="button"
            onClick={() => onSelectTab('dossier')}
            className="text-[12px] sm:text-[12.5px] font-medium text-sky-200 hover:text-white transition-colors truncate max-w-[130px] sm:max-w-[200px] cursor-pointer touch-manipulation"
            title={`Open dossier for ${focusedName}`}
          >
            {focusedName}
          </button>

          <div className="hidden md:flex items-center gap-2 text-[11px] font-mono font-light tabular-nums text-white/50 shrink-0">
            <span aria-hidden="true" className="text-white/15">
              ·
            </span>
            <span className="text-white/90">
              {radius.value} <span className="text-white/45">{radius.unit}</span>
            </span>
            {utcDateStr && (
              <>
                <span aria-hidden="true" className="text-white/15">
                  ·
                </span>
                <span className={isRealTime ? 'text-emerald-300/90' : 'text-white/65'}>
                  {isRealTime ? `LIVE ${utcDateStr}` : utcDateStr}
                </span>
              </>
            )}
          </div>
        </div>

        {focusedId === 'sol-earth' && onEnterEarthSurface && (
          <button
            type="button"
            onClick={onEnterEarthSurface}
            className="hidden sm:flex items-center gap-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 rounded-lg px-2.5 py-1.5 sm:py-2 text-[11px] font-medium text-emerald-200 transition-colors shrink-0 cursor-pointer touch-manipulation"
            title="Open 3D Earth Topographic Globe & Street View (or zoom all the way into Earth)"
          >
            <Globe2 className="w-3.5 h-3.5 text-emerald-300" />
            <span>Explore Earth</span>
          </button>
        )}
      </div>

      {/* Top-Right Consolidated Workbench Switcher */}
      <nav
        aria-label="Observatory panels"
        className="pointer-events-auto flex items-center gap-0.5 bg-[#030303]/80 backdrop-blur-xl border border-white/10 rounded-lg p-1 shrink-0"
      >
        <button
          type="button"
          onClick={() => onSelectTab(activeTab === 'dossier' ? null : 'dossier')}
          className={`flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-md text-[11.5px] font-normal tracking-[0.04em] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
            activeTab === 'dossier'
              ? 'bg-white/15 text-white'
              : 'text-white/50 hover:text-white hover:bg-white/[0.06]'
          }`}
          title="Object encyclopedia, specs & sky imagery"
        >
          <Compass className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Dossier</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab(activeTab === 'catalog' ? null : 'catalog')}
          className={`flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-md text-[11.5px] font-normal tracking-[0.04em] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
            activeTab === 'catalog'
              ? 'bg-white/15 text-white'
              : 'text-white/50 hover:text-white hover:bg-white/[0.06]'
          }`}
          title={`Search catalog (${catalogCount} bodies), live observatory feeds & 2D similarity map`}
        >
          <Globe2 className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Catalog</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab(activeTab === 'darkmatter' ? null : 'darkmatter')}
          className={`flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-md text-[11.5px] font-normal tracking-[0.04em] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
            activeTab === 'darkmatter'
              ? 'bg-white/15 text-white'
              : 'text-white/50 hover:text-white hover:bg-white/[0.06]'
          }`}
          title="Dark matter negative space mapping & spacetime curvature"
        >
          <Orbit className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Dark Matter</span>
        </button>

        {canAccessDocs && (
          <button
            type="button"
            onClick={() => onSelectTab(activeTab === 'docs' ? null : 'docs')}
            className={`flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 px-2.5 sm:px-3 py-1.5 rounded-md text-[11.5px] font-normal tracking-[0.04em] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
              activeTab === 'docs'
                ? 'bg-white/15 text-white'
                : 'text-white/50 hover:text-white hover:bg-white/[0.06]'
            }`}
            title="Architecture documentation & versioning"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Docs</span>
          </button>
        )}
      </nav>
    </header>
  );
}
