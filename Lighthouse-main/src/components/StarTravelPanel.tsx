import { useMemo } from 'react';
import { ArrowLeftRight, Compass, Navigation, Rocket, Route } from 'lucide-react';
import type { CatalogObject, PropulsionProfileId, TravelItinerary } from '../types/astronomy';
import {
  PROPULSION_PROFILES,
  buildCuratedExpeditions,
  formatDistanceCompact,
  formatDurationYears,
} from '../rag/starTravel';

interface StarTravelPanelProps {
  catalog: CatalogObject[];
  focusedObject: CatalogObject | null;
  originId: string;
  destinationId: string;
  profileId: PropulsionProfileId;
  maxHopLy: number | null;
  routeOverlayActive: boolean;
  itinerary: TravelItinerary | null;
  onOriginChange: (id: string) => void;
  onDestinationChange: (id: string) => void;
  onProfileChange: (id: PropulsionProfileId) => void;
  onMaxHopChange: (hop: number | null) => void;
  onToggleRouteOverlay: () => void;
  onFlyToObject: (id: string) => void;
}

const HOP_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: 'Direct', value: null },
  { label: '15 ly Hops', value: 15 },
  { label: '50 ly Hops', value: 50 },
];

export function StarTravelPanel({
  catalog,
  focusedObject,
  originId,
  destinationId,
  profileId,
  maxHopLy,
  routeOverlayActive,
  itinerary,
  onOriginChange,
  onDestinationChange,
  onProfileChange,
  onMaxHopChange,
  onToggleRouteOverlay,
  onFlyToObject,
}: StarTravelPanelProps) {
  const navigableOptions = useMemo(() => {
    return catalog
      .filter((c) => c.id === 'sol-sun' || Boolean(c.coords) || Boolean(c.orbit))
      .slice(0, 120);
  }, [catalog]);

  const expeditions = useMemo(() => buildCuratedExpeditions(catalog), [catalog]);
  const activeProfile = PROPULSION_PROFILES[profileId];

  const handleLoadExpedition = (expId: string) => {
    const exp = expeditions.find((e) => e.id === expId);
    if (!exp) return;
    onOriginChange(exp.originId);
    onDestinationChange(exp.destinationId);
    onProfileChange(exp.profileId);
    onMaxHopChange(exp.maxHopLy);
  };

  return (
    <div className="space-y-3.5">
      {/* Quick Curated Expeditions */}
      {expeditions.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10.5px] text-slate-400">Expedition Presets</div>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5 touch-pan-x">
            {expeditions.map((exp) => {
              const active =
                exp.originId === originId &&
                exp.destinationId === destinationId &&
                exp.profileId === profileId;
              return (
                <button
                  key={exp.id}
                  type="button"
                  onClick={() => handleLoadExpedition(exp.id)}
                  className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-400/15 border-sky-300/45 text-white'
                      : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="text-[11px] font-normal whitespace-nowrap">{exp.name}</div>
                  <div className="text-[9.5px] text-slate-500 whitespace-nowrap">{exp.subtitle}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Origin & Destination Selectors */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <div className="flex-1 min-w-0">
            <div className="text-[10px] text-slate-500 mb-1">Origin</div>
            <select
              aria-label="Travel origin"
              value={originId}
              onChange={(e) => onOriginChange(e.target.value)}
              className="w-full min-h-[34px] bg-white/[0.04] border border-white/10 rounded-lg px-2 py-1 text-[11.5px] font-light text-slate-100 focus:outline-none cursor-pointer"
            >
              {navigableOptions.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#050505]">
                  {o.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              const a = originId;
              onOriginChange(destinationId);
              onDestinationChange(a);
            }}
            aria-label="Swap origin and destination"
            title="Swap endpoints"
            className="mt-4 min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-400 hover:text-white transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-500">Destination</span>
              {focusedObject && focusedObject.id !== destinationId && (
                <button
                  type="button"
                  onClick={() => onDestinationChange(focusedObject.id)}
                  className="text-[10px] text-sky-300 hover:underline cursor-pointer"
                >
                  Use Focused
                </button>
              )}
            </div>
            <select
              aria-label="Travel destination"
              value={destinationId}
              onChange={(e) => onDestinationChange(e.target.value)}
              className="w-full min-h-[34px] bg-white/[0.04] border border-white/10 rounded-lg px-2 py-1 text-[11.5px] font-light text-slate-100 focus:outline-none cursor-pointer"
            >
              {navigableOptions.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#050505]">
                  {o.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Propulsion Craft Profile */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-slate-500">
            <span>Propulsion System</span>
            <span className="truncate max-w-[205px]">{activeProfile.specSummary}</span>
          </div>
          <div className="grid grid-cols-4 gap-1 p-0.5 bg-white/[0.03] border border-white/10 rounded-lg">
            {(Object.keys(PROPULSION_PROFILES) as PropulsionProfileId[]).map((pid) => {
              const p = PROPULSION_PROFILES[pid];
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onProfileChange(pid)}
                  className={`py-1.5 px-1 text-[10px] font-normal rounded-md transition-colors truncate cursor-pointer ${
                    profileId === pid ? 'bg-white/14 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Stellar Stepping-Stone Routing Selector */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-slate-400">Relay Constraints</span>
          <div className="flex items-center p-0.5 bg-white/[0.03] border border-white/10 rounded-md">
            {HOP_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => onMaxHopChange(opt.value)}
                className={`px-2 py-0.5 text-[10px] rounded transition-colors cursor-pointer ${
                  maxHopLy === opt.value ? 'bg-white/14 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Relativistic Kinematics Summary */}
      {itinerary && (
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 font-mono tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500 font-sans">Route Distance</div>
              <div className="text-[12.5px] font-normal text-white">
                {formatDistanceCompact(itinerary.totalPathDistanceLy)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 font-sans">Peak Velocity</div>
              <div className="text-[12.5px] font-normal text-amber-300">
                {itinerary.peakBetaC >= 1
                  ? `${itinerary.peakBetaC.toFixed(0)} c`
                  : itinerary.peakBetaC >= 0.01
                  ? `${(itinerary.peakBetaC * 100).toFixed(2)}% c`
                  : `${Math.round(itinerary.peakBetaC * 299792.458).toLocaleString()} km/s`}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 font-sans">Ship Proper Time (τ)</div>
              <div className="text-[12.5px] font-normal text-sky-300">
                {formatDurationYears(itinerary.totalShipTimeYears)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 font-sans">Earth Coordinate Time (t)</div>
              <div className="text-[12.5px] font-normal text-slate-200">
                {formatDurationYears(itinerary.totalEarthTimeYears)}
              </div>
            </div>
          </div>

          <div className="text-[10.5px] font-mono text-slate-500 flex items-center justify-between">
            <span>One-way photon lag: {formatDurationYears(itinerary.lightTimeYears)}</span>
            <span>
              {itinerary.usesSteppingStones
                ? `${itinerary.legs.length} relay legs`
                : maxHopLy
                ? 'Direct (no relay within hop limit)'
                : 'Direct trajectory'}
            </span>
          </div>

          {/* 3D Flight & Route Overlay Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={itinerary.originId === itinerary.destinationId}
              onClick={() => onFlyToObject(itinerary.destinationId)}
              className="flex-1 min-h-[34px] px-3 py-1.5 rounded-lg bg-sky-400/90 hover:bg-sky-300 text-slate-950 font-medium text-[11.5px] flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>Fly to {itinerary.destinationName}</span>
            </button>
            <button
              type="button"
              onClick={onToggleRouteOverlay}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg border text-[11px] font-normal flex items-center gap-1.5 transition-colors cursor-pointer ${
                routeOverlayActive
                  ? 'bg-amber-400/18 border-amber-300/45 text-amber-200'
                  : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <Route className="w-3.5 h-3.5" />
              <span>{routeOverlayActive ? 'Route On' : 'Show 3D'}</span>
            </button>
          </div>

          {/* Waypoint Legs Breakdown */}
          {itinerary.legs.length > 0 && (
            <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg max-h-[190px] overflow-y-auto obs-scroll">
              {itinerary.legs.map((leg) => (
                <button
                  key={`${leg.index}-${leg.toId}`}
                  type="button"
                  onClick={() => onFlyToObject(leg.toId)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.05] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-normal text-slate-100 truncate flex items-center gap-1.5">
                      <Navigation className="w-3 h-3 text-sky-300 shrink-0" />
                      <span className="truncate">
                        {leg.index}. {leg.fromName} → {leg.toName}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 pl-4.5">
                      RA {leg.bearingRaHours.toFixed(1)}h · Dec {leg.bearingDecDeg.toFixed(1)}°
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-[11px] text-sky-300">{formatDistanceCompact(leg.distanceLy)}</div>
                    <div className="text-[9.5px] text-slate-500">
                      τ {formatDurationYears(leg.shipTimeYears)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {itinerary.originId === itinerary.destinationId && (
            <div className="flex items-center gap-2 text-[11px] text-slate-500 py-1">
              <Compass className="w-3.5 h-3.5" />
              <span>Select distinct Origin and Destination bodies to compute a relativistic transit plan.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
