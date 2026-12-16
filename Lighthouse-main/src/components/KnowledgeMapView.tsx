import { useMemo, useState } from 'react';
import type {
  CatalogObject,
  KnowledgeMapMode,
  ObjectDossier,
  SimilarityMode,
  SimilarityNeighbor,
} from '../types/astronomy';
import {
  computeBodyKnowledgeScore,
  getEffectiveLuminositySolar,
} from '../rag/similarityEngine';

interface KnowledgeMapViewProps {
  catalog: CatalogObject[];
  dossiers: Map<string, ObjectDossier>;
  focusedObject: CatalogObject | null;
  neighbors: SimilarityNeighbor[];
  similarityMode: SimilarityMode;
  onSimilarityModeChange: (mode: SimilarityMode) => void;
  onFlyToObject: (id: string) => void;
}

/** Hammer-Aitoff equal-area all-sky projection with RA 0h at center, East (increasing RA) to the left */
function projectAitoff(raHours: number, decDeg: number): [number, number] {
  const raDeg = ((raHours % 24) + 24) % 24 * 15;
  const wrapped = raDeg > 180 ? raDeg - 360 : raDeg;
  const lambda = -(wrapped * Math.PI) / 180; // astronomy sky convention: East on left
  const phi = (decDeg * Math.PI) / 180;
  const halfLam = lambda * 0.5;
  const cosPhi = Math.cos(phi);
  const denom = Math.sqrt(Math.max(1e-6, 1 + cosPhi * Math.cos(halfLam)));
  const x = (2 * cosPhi * Math.sin(halfLam)) / denom; // [-2*sqrt(2), +2*sqrt(2)] approx [-2.828, +2.828]
  const y = Math.sin(phi) / denom; // [-1.414, +1.414]
  return [x / 2.828427, -y / 1.414214]; // normalized to [-1, 1] x [-1, 1]
}

export function KnowledgeMapView({
  catalog,
  dossiers,
  focusedObject,
  neighbors,
  similarityMode,
  onSimilarityModeChange,
  onFlyToObject,
}: KnowledgeMapViewProps) {
  const [mapMode, setMapMode] = useState<KnowledgeMapMode>('hr_diagram');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // 1. Physical H-R / Thermal-Luminosity Data (strictly measured T_eff & L_bol — zero stubs)
  const hrData = useMemo(() => {
    const plotted: Array<{
      obj: CatalogObject;
      tempK: number;
      lumSolar: number;
      svgX: number;
      svgY: number;
    }> = [];

    const W = 356;
    const H = 224;
    const PAD_L = 34;
    const PAD_R = 14;
    const PAD_T = 14;
    const PAD_B = 26;
    const innerW = W - PAD_L - PAD_R;
    const innerH = H - PAD_T - PAD_B;

    // Temperature inverted log10 scale: log10(48000K)=4.68 (left) -> log10(45K)=1.65 (right)
    const minLogT = 1.65;
    const maxLogT = 4.68;
    // Luminosity log10(L/L_sun): -10 (bottom) -> +7 (top)
    const minLogL = -10.5;
    const maxLogL = 7.2;

    for (const obj of catalog) {
      const tempK = obj.temperatureK;
      const lum = getEffectiveLuminositySolar(obj);
      if (!tempK || tempK <= 0 || lum === null || lum <= 0) continue;

      const logT = Math.max(minLogT, Math.min(maxLogT, Math.log10(tempK)));
      const logL = Math.max(minLogL, Math.min(maxLogL, Math.log10(lum)));

      const u = (maxLogT - logT) / (maxLogT - minLogT); // high T left, low T right
      const v = (maxLogL - logL) / (maxLogL - minLogL); // high L top, low L bottom

      plotted.push({
        obj,
        tempK,
        lumSolar: lum,
        svgX: PAD_L + u * innerW,
        svgY: PAD_T + v * innerH,
      });
    }

    // Main-sequence approximate guide points [T_K, log10(L/L_sun)]
    const msCurve = [
      [35000, 4.8],
      [15000, 2.7],
      [9500, 1.5],
      [5778, 0.0],
      [4200, -0.8],
      [3100, -2.4],
    ]
      .map(([t, logL]) => {
        const u = (maxLogT - Math.log10(t)) / (maxLogT - minLogT);
        const v = (maxLogL - logL) / (maxLogL - minLogL);
        return `${(PAD_L + u * innerW).toFixed(1)},${(PAD_T + v * innerH).toFixed(1)}`;
      })
      .join(' ');

    const tempTicks = [30000, 10000, 5778, 3000, 300].map((t) => ({
      label: t >= 1000 ? `${Math.round(t / 1000)}k` : `${t}`,
      x: PAD_L + ((maxLogT - Math.log10(t)) / (maxLogT - minLogT)) * innerW,
    }));

    const lumTicks = [4, 0, -4, -8].map((logL) => ({
      label: `10^${logL}`,
      y: PAD_T + ((maxLogL - logL) / (maxLogL - minLogL)) * innerH,
    }));

    return {
      plotted,
      msCurve,
      tempTicks,
      lumTicks,
      W,
      H,
      PAD_L,
      PAD_T,
      innerW,
      innerH,
      unplottedCount: catalog.length - plotted.length,
    };
  }, [catalog]);

  // 2. All-Sky Aitoff Knowledge Coverage Data
  const skyData = useMemo(() => {
    const W = 356;
    const H = 198;
    const CX = W / 2;
    const CY = H / 2;
    const RX = 158;
    const RY = 79;

    const points: Array<{
      obj: CatalogObject;
      sx: number;
      sy: number;
      scorePct: number;
      missingLabels: string[];
    }> = [];

    let totalPct = 0;
    for (const obj of catalog) {
      if (!obj.coords) continue;
      const [nx, ny] = projectAitoff(obj.coords.raHours, obj.coords.decDeg);
      const comp = computeBodyKnowledgeScore(obj, dossiers.get(obj.id));
      totalPct += comp.scorePct;
      points.push({
        obj,
        sx: CX + nx * RX,
        sy: CY + ny * RY,
        scorePct: comp.scorePct,
        missingLabels: comp.missingLabels,
      });
    }

    // Aitoff ellipse perimeter outline
    const outlinePts: string[] = [];
    for (let dec = -90; dec <= 90; dec += 6) {
      const [nx, ny] = projectAitoff(12.001, dec);
      outlinePts.push(`${(CX + nx * RX).toFixed(1)},${(CY + ny * RY).toFixed(1)}`);
    }
    for (let dec = 90; dec >= -90; dec -= 6) {
      const [nx, ny] = projectAitoff(11.999, dec);
      outlinePts.push(`${(CX + nx * RX).toFixed(1)},${(CY + ny * RY).toFixed(1)}`);
    }

    const avgPct = points.length > 0 ? Math.round(totalPct / points.length) : 0;
    return { W, H, CX, CY, RX, RY, points, outlinePath: `M ${outlinePts.join(' L ')} Z`, avgPct };
  }, [catalog, dossiers]);

  // 3. Focused Concept Graph Constellation + Completeness
  const focusedCompleteness = useMemo(
    () => (focusedObject ? computeBodyKnowledgeScore(focusedObject, dossiers.get(focusedObject.id)) : null),
    [focusedObject, dossiers]
  );

  const conceptNodes = useMemo(() => {
    const CX = 178;
    const CY = 112;
    const list = neighbors.slice(0, 8);
    return list.map((nb, idx) => {
      const angle = (idx / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2;
      // Higher score -> closer radial proximity
      const r = 38 + (1 - Math.max(0.1, Math.min(1, nb.score))) * 58;
      const dominant =
        (nb.semanticScore ?? 0) > nb.physicalScore + 0.08
          ? 'semantic'
          : nb.physicalScore > (nb.semanticScore ?? 0) + 0.08
          ? 'physical'
          : 'hybrid';
      const rationale =
        nb.sharedConcepts.length > 0
          ? nb.sharedConcepts.slice(0, 2).join(', ')
          : nb.physicalBasis;
      return {
        nb,
        x: CX + Math.cos(angle) * r * 1.38,
        y: CY + Math.sin(angle) * r * 0.92,
        dominant,
        rationale,
      };
    });
  }, [neighbors]);

  const hoveredPointObj = useMemo(
    () => (hoveredId ? catalog.find((c) => c.id === hoveredId) || null : null),
    [catalog, hoveredId]
  );

  const hoveredCompleteness = useMemo(
    () => (hoveredPointObj ? computeBodyKnowledgeScore(hoveredPointObj, dossiers.get(hoveredPointObj.id)) : null),
    [hoveredPointObj, dossiers]
  );

  return (
    <div className="space-y-3">
      {/* Segmented Knowledge Map Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 p-0.5 bg-white/[0.03] border border-white/10 rounded-lg">
        {(
          [
            ['hr_diagram', 'H-R Physical'],
            ['sky_coverage', 'All-Sky Map'],
            ['concept_graph', 'Concept Graph'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setHoveredId(null);
              setMapMode(key);
            }}
            className={`py-1.5 px-2 text-[10.5px] font-normal rounded-md transition-colors whitespace-nowrap truncate cursor-pointer ${
              mapMode === key ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ============================================================
          MODE 1: GENUINE PHYSICAL H-R / THERMAL-LUMINOSITY DIAGRAM
          ============================================================ */}
      {mapMode === 'hr_diagram' && (
        <div className="space-y-2">
          <div className="relative rounded-lg border border-white/10 bg-[#000000] overflow-hidden">
            <svg
              viewBox={`0 0 ${hrData.W} ${hrData.H}`}
              className="w-full h-[220px] block select-none"
              role="img"
              aria-label="Hertzsprung-Russell thermal-luminosity diagram of measured catalog bodies"
            >
              {/* Reference Main Sequence Trend */}
              <polyline
                fill="none"
                stroke="rgba(125,211,252,0.18)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={hrData.msCurve}
              />

              {/* Axes Grid Lines */}
              {hrData.tempTicks.map((t) => (
                <g key={t.label}>
                  <line
                    x1={t.x}
                    y1={hrData.PAD_T}
                    x2={t.x}
                    y2={hrData.PAD_T + hrData.innerH}
                    stroke="rgba(255,255,255,0.06)"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={t.x}
                    y={hrData.H - 8}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="8.5"
                    className="font-mono"
                  >
                    {t.label}K
                  </text>
                </g>
              ))}

              {hrData.lumTicks.map((l) => (
                <g key={l.label}>
                  <line
                    x1={hrData.PAD_L}
                    y1={l.y}
                    x2={hrData.PAD_L + hrData.innerW}
                    y2={l.y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={hrData.PAD_L - 4}
                    y={l.y + 3}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize="8"
                    className="font-mono"
                  >
                    {l.label}
                  </text>
                </g>
              ))}

              {/* Plotted Bodies (Zero Imputed Points) */}
              {hrData.plotted.map((pt) => {
                const isFocused = pt.obj.id === focusedObject?.id;
                const isHovered = pt.obj.id === hoveredId;
                return (
                  <g key={pt.obj.id} className="cursor-pointer">
                    {isFocused && (
                      <circle
                        cx={pt.svgX}
                        cy={pt.svgY}
                        r={7.5}
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth={1.1}
                        opacity={0.9}
                      />
                    )}
                    <circle
                      cx={pt.svgX}
                      cy={pt.svgY}
                      r={isFocused ? 4.1 : isHovered ? 4.2 : 2.9}
                      fill={pt.obj.color || '#bae6fd'}
                      opacity={isFocused || isHovered ? 1 : 0.85}
                      onMouseEnter={() => setHoveredId(pt.obj.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => onFlyToObject(pt.obj.id)}
                    />
                  </g>
                );
              })}
            </svg>

            <div className="px-3 py-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-slate-400">
              <span>L☉ vs T_eff (inverted O→M)</span>
              <span>
                {hrData.plotted.length}/{catalog.length} measured · {hrData.unplottedCount} unplotted
              </span>
            </div>
          </div>

          <div className="min-h-[34px] text-[11px] text-slate-300 flex items-center justify-between gap-2 px-1">
            {hoveredPointObj ? (
              <>
                <span className="font-normal text-white truncate">{hoveredPointObj.name}</span>
                <span className="font-mono text-[10.5px] text-sky-300 shrink-0">
                  {hoveredPointObj.temperatureK?.toLocaleString()} K ·{' '}
                  {(() => {
                    const l = getEffectiveLuminositySolar(hoveredPointObj);
                    if (!l) return '—';
                    return l >= 1e3 || l < 1e-2 ? `${l.toExponential(1)} L☉` : `${l.toFixed(2)} L☉`;
                  })()}
                </span>
              </>
            ) : (
              <span className="text-slate-500">
                Click any point to fly there. Missing T_eff or radius is never guessed.
              </span>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          MODE 2: HAMMER-AITOFF ALL-SKY KNOWLEDGE COVERAGE PROJECTION
          ============================================================ */}
      {mapMode === 'sky_coverage' && (
        <div className="space-y-2">
          <div className="relative rounded-lg border border-white/10 bg-[#000000] overflow-hidden">
            <svg
              viewBox={`0 0 ${skyData.W} ${skyData.H}`}
              className="w-full h-[202px] block select-none"
              role="img"
              aria-label="All-sky Hammer-Aitoff projection colored by catalog knowledge completeness"
            >
              {/* Celestial Ellipse Perimeter */}
              <path
                d={skyData.outlinePath}
                fill="rgba(255, 255, 255, 0.025)"
                stroke="rgba(255,255,255,0.16)"
                strokeWidth="1"
              />
              {/* Celestial Equator & Meridian */}
              <line
                x1={skyData.CX - skyData.RX}
                y1={skyData.CY}
                x2={skyData.CX + skyData.RX}
                y2={skyData.CY}
                stroke="rgba(255,255,255,0.08)"
                strokeDasharray="2 3"
              />
              <line
                x1={skyData.CX}
                y1={skyData.CY - skyData.RY}
                x2={skyData.CX}
                y2={skyData.CY + skyData.RY}
                stroke="rgba(255,255,255,0.08)"
                strokeDasharray="2 3"
              />

              {skyData.points.map((pt) => {
                const isFocused = pt.obj.id === focusedObject?.id;
                const isHovered = pt.obj.id === hoveredId;
                const fill =
                  pt.scorePct >= 72
                    ? '#34d399'
                    : pt.scorePct >= 45
                    ? '#38bdf8'
                    : '#f59e0b';
                return (
                  <g key={pt.obj.id} className="cursor-pointer">
                    {isFocused && (
                      <circle
                        cx={pt.sx}
                        cy={pt.sy}
                        r={7}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth={1.1}
                      />
                    )}
                    <circle
                      cx={pt.sx}
                      cy={pt.sy}
                      r={isFocused || isHovered ? 3.8 : pt.scorePct >= 72 ? 2.8 : 2.1}
                      fill={fill}
                      opacity={isFocused || isHovered ? 1 : 0.82}
                      onMouseEnter={() => setHoveredId(pt.obj.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => onFlyToObject(pt.obj.id)}
                    />
                  </g>
                );
              })}
            </svg>

            <div className="px-3 py-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-slate-400">
              <span>RA / Dec J2000 Sky ({skyData.points.length} sky nodes)</span>
              <span>Mean dossier density {skyData.avgPct}%</span>
            </div>
          </div>

          <div className="min-h-[34px] text-[11px] flex items-center justify-between gap-2 px-1">
            {hoveredPointObj && hoveredCompleteness ? (
              <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                <span className="font-normal text-white truncate">{hoveredPointObj.name}</span>
                <span className="font-mono text-[10.5px] text-emerald-300 shrink-0">
                  {hoveredCompleteness.scorePct}% complete
                  {hoveredCompleteness.missingLabels.length > 0
                    ? ` · gap: ${hoveredCompleteness.missingLabels[0]}`
                    : ''}
                </span>
              </div>
            ) : (
              <span className="text-slate-500">
                Green ≥72% complete · Blue ≥45% · Amber &lt;45% (harvester fill targets)
              </span>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          MODE 3: EXPLAINABLE RADIAL CONCEPT CONSTELLATION GRAPH
          ============================================================ */}
      {mapMode === 'concept_graph' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">Edge Basis</span>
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

          <div className="relative rounded-lg border border-white/10 bg-[#000000] overflow-hidden">
            <svg viewBox="0 0 356 224" className="w-full h-[220px] block select-none">
              <circle
                cx={178}
                cy={112}
                r={52}
                fill="none"
                stroke="rgba(255,255,255,0.05)"
                strokeDasharray="2 4"
              />
              <circle
                cx={178}
                cy={112}
                r={92}
                fill="none"
                stroke="rgba(255,255,255,0.04)"
                strokeDasharray="2 4"
              />

              {conceptNodes.map((cn) => {
                const stroke =
                  cn.dominant === 'semantic'
                    ? 'rgba(167,139,250,0.52)'
                    : cn.dominant === 'physical'
                    ? 'rgba(56,189,248,0.52)'
                    : 'rgba(110,231,183,0.45)';
                return (
                  <g key={cn.nb.object.id} className="cursor-pointer" onClick={() => onFlyToObject(cn.nb.object.id)}>
                    <line x1={178} y1={112} x2={cn.x} y2={cn.y} stroke={stroke} strokeWidth={1.1} />
                    <circle
                      cx={cn.x}
                      cy={cn.y}
                      r={4.2}
                      fill={cn.nb.object.color || '#7dd3fc'}
                      stroke="rgba(6,9,17,0.9)"
                      strokeWidth={1}
                    />
                    <text
                      x={cn.x}
                      y={cn.y - 7}
                      textAnchor="middle"
                      fill="#e2e8f0"
                      fontSize="8.8"
                      fontWeight={400}
                    >
                      {cn.nb.object.name.length > 16
                        ? `${cn.nb.object.name.slice(0, 15)}…`
                        : cn.nb.object.name}
                    </text>
                    <text
                      x={cn.x}
                      y={cn.y + 12}
                      textAnchor="middle"
                      fill="#64748b"
                      fontSize="7.4"
                      className="font-mono"
                    >
                      {Math.round(cn.nb.score * 100)}% · {cn.rationale}
                    </text>
                  </g>
                );
              })}

              {/* Center Focal Anchor */}
              {focusedObject && (
                <g>
                  <circle cx={178} cy={112} r={9} fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth={1.2} />
                  <circle cx={178} cy={112} r={4.5} fill={focusedObject.color || '#fde68a'} />
                  <text x={178} y={131} textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight={500}>
                    {focusedObject.name}
                  </text>
                </g>
              )}
            </svg>
          </div>

          {focusedObject && focusedCompleteness && (
            <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 flex items-center justify-between gap-2 text-[10.5px]">
              <span className="text-slate-400">
                {focusedObject.name} Completeness:{' '}
                <span className="font-mono text-slate-200">{focusedCompleteness.scorePct}%</span>
              </span>
              <span className="text-slate-500 truncate">
                {focusedCompleteness.missingLabels.length > 0
                  ? `Missing: ${focusedCompleteness.missingLabels.slice(0, 2).join(', ')}`
                  : 'Complete record'}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
