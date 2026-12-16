import type {
  CatalogObject,
  PropulsionProfileId,
  TravelItinerary,
  TravelLeg,
} from '../types/astronomy';
import { AU_IN_LY } from '../data/seedCatalog';
import { computeKeplerianState3D, coordsToThree } from '../physics/orbitalPhysics';

/** Speed of light in m/s */
const C_M_S = 299792458;
/** Light-year in meters */
const LY_M = 9.4607304725808e15;
/** Seconds per Julian year */
const SEC_PER_YEAR = 365.25 * 86400;
/** Standard gravity in m/s^2 */
const G_ACCEL = 9.80665;
/** Speed of light in ly / year = 1 */
const RAD2DEG = 180 / Math.PI;

export interface PropulsionProfileSpec {
  id: PropulsionProfileId;
  label: string;
  shortLabel: string;
  mechanism: 'coast' | 'brachistochrone' | 'warp';
  specSummary: string;
  cruiseBetaC?: number;
  accelG?: number;
  warpSpeedC?: number;
}

export const PROPULSION_PROFILES: Record<PropulsionProfileId, PropulsionProfileSpec> = {
  ion_probe: {
    id: 'ion_probe',
    label: 'Ion Drive Probe (60 km/s)',
    shortLabel: 'Ion 60 km/s',
    mechanism: 'coast',
    cruiseBetaC: 60 / 299792.458,
    specSummary: 'Hall / gridded ion thruster (~2×10⁻⁴ c)',
  },
  laser_sail: {
    id: 'laser_sail',
    label: 'Breakthrough Laser Sail (0.20c)',
    shortLabel: 'Sail 0.20c',
    mechanism: 'coast',
    cruiseBetaC: 0.2,
    specSummary: 'Directed photonic sail cruising at 20% light speed',
  },
  fusion_torch_1g: {
    id: 'fusion_torch_1g',
    label: '1g Fusion Torch (Brachistochrone)',
    shortLabel: '1g Torch',
    mechanism: 'brachistochrone',
    accelG: 1.0,
    specSummary: 'Continuous 1g accel + flip-and-burn (exact SR proper time)',
  },
  alcubierre_survey: {
    id: 'alcubierre_survey',
    label: 'Alcubierre Survey Drive (250c)',
    shortLabel: 'Warp 250c',
    mechanism: 'warp',
    warpSpeedC: 250,
    specSummary: 'Metric-contraction survey corridor (250 × c)',
  },
};

/**
 * Resolves the exact 3D J2000 position (in light-years) of any CatalogObject,
 * matching UniverseEngine & SolarSystemPhysicsEngine coordinate frames 1:1.
 */
export function resolveObjectPositionLy(
  obj: CatalogObject,
  catalogMap: Map<string, CatalogObject>,
  simTimeYears = 0
): [number, number, number] {
  if (obj.id === 'sol-sun') return [0, 0, 0];

  if (obj.parentId === 'sol-sun' && obj.orbit) {
    const { pos } = computeKeplerianState3D(obj.orbit, simTimeYears, 1.0);
    return [pos[0] * AU_IN_LY, pos[1] * AU_IN_LY, pos[2] * AU_IN_LY];
  }

  if (obj.category === 'moon' && obj.parentId) {
    const parent = catalogMap.get(obj.parentId);
    const parentPos = parent ? resolveObjectPositionLy(parent, catalogMap, simTimeYears) : [0, 0, 0];
    if (obj.orbit) {
      const { pos } = computeKeplerianState3D(obj.orbit, simTimeYears, 1e-3);
      return [
        parentPos[0] + pos[0] * AU_IN_LY,
        parentPos[1] + pos[1] * AU_IN_LY,
        parentPos[2] + pos[2] * AU_IN_LY,
      ];
    }
    return [parentPos[0], parentPos[1], parentPos[2]];
  }

  if (obj.category === 'exoplanet' && obj.parentId) {
    const host = catalogMap.get(obj.parentId);
    const hostPos = host?.coords
      ? coordsToThree(host.coords)
      : obj.coords
      ? coordsToThree(obj.coords)
      : [0, 0, 0];
    if (obj.orbit) {
      const { pos } = computeKeplerianState3D(obj.orbit, simTimeYears, host?.massValue || 1.0);
      return [
        hostPos[0] + pos[0] * AU_IN_LY,
        hostPos[1] + pos[1] * AU_IN_LY,
        hostPos[2] + pos[2] * AU_IN_LY,
      ];
    }
    return [hostPos[0], hostPos[1], hostPos[2]];
  }

  if (obj.coords) {
    return coordsToThree(obj.coords);
  }
  return [0, 0, 0];
}

/**
 * Computes exact Special Relativistic travel kinematics for a leg of distance dLy.
 */
export function computeRelativisticLegKinematics(
  distanceLy: number,
  profileId: PropulsionProfileId
): { shipTimeYears: number; earthTimeYears: number; peakBetaC: number } {
  const d = Math.max(0, distanceLy);
  if (d <= 1e-13) {
    return { shipTimeYears: 0, earthTimeYears: 0, peakBetaC: 0 };
  }

  const profile = PROPULSION_PROFILES[profileId];

  if (profile.mechanism === 'brachistochrone') {
    const accel = (profile.accelG || 1.0) * G_ACCEL;
    const dMeters = d * LY_M;
    // Characteristic relativistic length scale c^2 / a (~0.969 ly at 1g)
    const charLen = (C_M_S * C_M_S) / accel;
    const x = (accel * dMeters) / (2 * C_M_S * C_M_S);
    const gammaMid = 1 + x;
    const peakBetaC = Math.sqrt(Math.max(0, 1 - 1 / (gammaMid * gammaMid)));

    // Coordinate (Earth) time: (2c/a) * sqrt((1+x)^2 - 1)
    const earthSec = (2 * (C_M_S / accel)) * Math.sqrt(Math.max(0, gammaMid * gammaMid - 1));
    // Proper (Ship) time: (2c/a) * acosh(1+x), guarding tiny x for numerical accuracy
    const shipSec =
      x < 1e-6
        ? Math.sqrt((4 * dMeters) / accel) * (1 - x / 12)
        : (2 * (C_M_S / accel)) * Math.acosh(gammaMid);

    void charLen;
    return {
      shipTimeYears: shipSec / SEC_PER_YEAR,
      earthTimeYears: earthSec / SEC_PER_YEAR,
      peakBetaC,
    };
  }

  if (profile.mechanism === 'warp') {
    const betaEff = profile.warpSpeedC || 250;
    const tYr = d / betaEff;
    return {
      shipTimeYears: tYr,
      earthTimeYears: tYr,
      peakBetaC: betaEff,
    };
  }

  // Constant-velocity coast profile (ion probe / photonic laser sail)
  const beta = Math.min(0.999999, Math.max(1e-7, profile.cruiseBetaC || 0.2));
  const earthTimeYears = d / beta;
  const invGamma = Math.sqrt(1 - beta * beta);
  const shipTimeYears = earthTimeYears * invGamma;
  return {
    shipTimeYears,
    earthTimeYears,
    peakBetaC: beta,
  };
}

function vectorBearingRaDec(
  fromPos: [number, number, number],
  toPos: [number, number, number]
): { raHours: number; decDeg: number } {
  const dx = toPos[0] - fromPos[0];
  const dy = toPos[1] - fromPos[1];
  const dz = toPos[2] - fromPos[2];
  const r = Math.hypot(dx, dy, dz);
  if (r < 1e-12) return { raHours: 0, decDeg: 0 };

  const decDeg = Math.asin(Math.max(-1, Math.min(1, dy / r))) * RAD2DEG;
  let alphaDeg = Math.atan2(-dz, dx) * RAD2DEG;
  if (alphaDeg < 0) alphaDeg += 360;
  return { raHours: alphaDeg / 15, decDeg };
}

function isRelayEligible(obj: CatalogObject): boolean {
  return (
    obj.category === 'star_solar' ||
    obj.category === 'nearby_star' ||
    obj.category === 'exoplanet_host' ||
    obj.category === 'nebula' ||
    obj.category === 'pulsar' ||
    obj.category === 'supernova_remnant' ||
    obj.category === 'black_hole' ||
    obj.category === 'deep_sky'
  );
}

/**
 * Computes a direct or bounded-hop Dijkstra stepping-stone route across navigable catalog stars/hosts,
 * returning exact SR kinematics per leg and total itinerary telemetry.
 */
export function planStarTravel(
  originId: string,
  destinationId: string,
  catalog: CatalogObject[],
  profileId: PropulsionProfileId,
  maxHopLy: number | null,
  simTimeYears = 0
): TravelItinerary | null {
  const catalogMap = new Map(catalog.map((c) => [c.id, c]));
  const origin = catalogMap.get(originId);
  const dest = catalogMap.get(destinationId);
  if (!origin || !dest) return null;

  const posMap = new Map<string, [number, number, number]>();
  const getPos = (obj: CatalogObject): [number, number, number] => {
    let p = posMap.get(obj.id);
    if (!p) {
      p = resolveObjectPositionLy(obj, catalogMap, simTimeYears);
      posMap.set(obj.id, p);
    }
    return p;
  };

  const pOrig = getPos(origin);
  const pDest = getPos(dest);
  const directDistanceLy = Math.hypot(pDest[0] - pOrig[0], pDest[1] - pOrig[1], pDest[2] - pOrig[2]);

  let waypointIds: string[] = [origin.id];
  if (origin.id !== dest.id) {
    let usedStepping = false;

    if (maxHopLy && maxHopLy > 0 && directDistanceLy > maxHopLy) {
      // Build compact bounded-hop relay graph over stars/hosts/nebulae (+ origin & dest)
      const nodes: CatalogObject[] = [origin];
      const seen = new Set<string>([origin.id, dest.id]);
      for (const obj of catalog) {
        if (!seen.has(obj.id) && isRelayEligible(obj) && (obj.coords || obj.id === 'sol-sun')) {
          // Prune extragalactic nodes > 20x directDistance unless target is extragalactic
          const p = getPos(obj);
          const distFromOrig = Math.hypot(p[0] - pOrig[0], p[1] - pOrig[1], p[2] - pOrig[2]);
          if (distFromOrig <= Math.max(directDistanceLy * 2.2, maxHopLy * 4)) {
            nodes.push(obj);
            seen.add(obj.id);
          }
        }
      }
      nodes.push(dest);

      const n = nodes.length;
      const distArr = new Float64Array(n).fill(Infinity);
      const prevArr = new Int32Array(n).fill(-1);
      const visited = new Uint8Array(n);
      distArr[0] = 0;

      // Tiny hop regularization encourages fewer unnecessary detours when multiple equal stellar hops exist
      const hopPenalty = maxHopLy * 0.03;

      for (let step = 0; step < n; step++) {
        let u = -1;
        let best = Infinity;
        for (let i = 0; i < n; i++) {
          if (!visited[i] && distArr[i] < best) {
            best = distArr[i];
            u = i;
          }
        }
        if (u === -1 || u === n - 1) break;
        visited[u] = 1;

        const pu = getPos(nodes[u]);
        for (let v = 0; v < n; v++) {
          if (visited[v]) continue;
          const pv = getPos(nodes[v]);
          const edge = Math.hypot(pv[0] - pu[0], pv[1] - pu[1], pv[2] - pu[2]);
          if (edge <= maxHopLy) {
            const alt = distArr[u] + edge + hopPenalty;
            if (alt < distArr[v]) {
              distArr[v] = alt;
              prevArr[v] = u;
            }
          }
        }
      }

      if (prevArr[n - 1] !== -1) {
        const reversed: string[] = [];
        let cur = n - 1;
        while (cur !== -1) {
          reversed.push(nodes[cur].id);
          cur = prevArr[cur];
        }
        waypointIds = reversed.reverse();
        usedStepping = waypointIds.length > 2;
      } else {
        waypointIds = [origin.id, dest.id];
      }
    } else {
      waypointIds = [origin.id, dest.id];
    }

    const legs: TravelLeg[] = [];
    let totalPathDistanceLy = 0;
    let totalShipTimeYears = 0;
    let totalEarthTimeYears = 0;
    let peakBetaC = 0;

    for (let i = 0; i < waypointIds.length - 1; i++) {
      const aObj = catalogMap.get(waypointIds[i])!;
      const bObj = catalogMap.get(waypointIds[i + 1])!;
      const pa = getPos(aObj);
      const pb = getPos(bObj);
      const legDist = Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
      const kin = computeRelativisticLegKinematics(legDist, profileId);
      const bearing = vectorBearingRaDec(pa, pb);

      totalPathDistanceLy += legDist;
      totalShipTimeYears += kin.shipTimeYears;
      totalEarthTimeYears += kin.earthTimeYears;
      if (kin.peakBetaC > peakBetaC) peakBetaC = kin.peakBetaC;

      legs.push({
        index: i + 1,
        fromId: aObj.id,
        fromName: aObj.name,
        toId: bObj.id,
        toName: bObj.name,
        distanceLy: legDist,
        distanceAu: legDist / AU_IN_LY,
        shipTimeYears: kin.shipTimeYears,
        earthTimeYears: kin.earthTimeYears,
        peakBetaC: kin.peakBetaC,
        bearingRaHours: bearing.raHours,
        bearingDecDeg: bearing.decDeg,
      });
    }

    return {
      originId: origin.id,
      originName: origin.name,
      destinationId: dest.id,
      destinationName: dest.name,
      profileId,
      profileLabel: PROPULSION_PROFILES[profileId].label,
      directDistanceLy,
      totalPathDistanceLy,
      totalShipTimeYears,
      totalEarthTimeYears,
      lightTimeYears: directDistanceLy,
      peakBetaC,
      legs,
      waypointIds,
      usesSteppingStones: usedStepping,
    };
  }

  return {
    originId: origin.id,
    originName: origin.name,
    destinationId: dest.id,
    destinationName: dest.name,
    profileId,
    profileLabel: PROPULSION_PROFILES[profileId].label,
    directDistanceLy: 0,
    totalPathDistanceLy: 0,
    totalShipTimeYears: 0,
    totalEarthTimeYears: 0,
    lightTimeYears: 0,
    peakBetaC: 0,
    legs: [],
    waypointIds: [origin.id],
    usesSteppingStones: false,
  };
}

export interface CuratedExpedition {
  id: string;
  name: string;
  subtitle: string;
  originId: string;
  destinationId: string;
  profileId: PropulsionProfileId;
  maxHopLy: number | null;
}

export function buildCuratedExpeditions(catalog: CatalogObject[]): CuratedExpedition[] {
  const hasId = (id: string) => catalog.some((c) => c.id === id);
  const findFirst = (preds: Array<(c: CatalogObject) => boolean>): CatalogObject | undefined => {
    for (const p of preds) {
      const m = catalog.find(p);
      if (m) return m;
    }
    return undefined;
  };

  const mars = findFirst([(c) => c.id === 'sol-mars', (c) => c.name === 'Mars']);
  const jupiter = findFirst([(c) => c.id === 'sol-jupiter', (c) => c.name === 'Jupiter']);
  const sirius = findFirst([(c) => /sirius/i.test(c.name)]);
  const trappist = findFirst([(c) => /trappist/i.test(c.name)]);
  const sgrA = findFirst([(c) => /sagittarius a\*|sgr a\*/i.test(c.name)]);
  const crab = findFirst([(c) => /crab nebula|m1\b/i.test(c.name), (c) => c.category === 'supernova_remnant']);
  const orion = findFirst([(c) => /orion nebula|m42/i.test(c.name), (c) => c.category === 'nebula']);

  const list: CuratedExpedition[] = [];

  if (mars && hasId('sol-earth')) {
    list.push({
      id: 'exp-mars-torch',
      name: 'Earth → Mars 1g Transit',
      subtitle: 'Brachistochrone inner-system transfer',
      originId: 'sol-earth',
      destinationId: mars.id,
      profileId: 'fusion_torch_1g',
      maxHopLy: null,
    });
  } else if (jupiter && hasId('sol-sun')) {
    list.push({
      id: 'exp-jupiter',
      name: 'Sol → Jupiter',
      subtitle: 'Jovian gravity well transfer',
      originId: 'sol-sun',
      destinationId: jupiter.id,
      profileId: 'fusion_torch_1g',
      maxHopLy: null,
    });
  }

  if (sirius && hasId('sol-sun')) {
    list.push({
      id: 'exp-sirius-relay',
      name: 'Sol → Sirius Stepping-Stones',
      subtitle: '6.5 ly stellar relay corridor',
      originId: 'sol-sun',
      destinationId: sirius.id,
      profileId: 'laser_sail',
      maxHopLy: 6.5,
    });
  }

  if (trappist && hasId('sol-sun')) {
    list.push({
      id: 'exp-trappist',
      name: 'Sol → TRAPPIST-1 Corridor',
      subtitle: '15 ly hop chain to 7 temperate worlds',
      originId: 'sol-sun',
      destinationId: trappist.id,
      profileId: 'fusion_torch_1g',
      maxHopLy: 15,
    });
  }

  if ((orion || crab) && hasId('sol-sun')) {
    const neb = orion || crab!;
    list.push({
      id: 'exp-nebula',
      name: `Sol → ${neb.name}`,
      subtitle: 'Stellar nursery & shock front survey',
      originId: 'sol-sun',
      destinationId: neb.id,
      profileId: 'alcubierre_survey',
      maxHopLy: null,
    });
  }

  if (sgrA && hasId('sol-sun')) {
    list.push({
      id: 'exp-sgra',
      name: 'Sol → Sagittarius A*',
      subtitle: 'Relativistic run to Galactic Core',
      originId: 'sol-sun',
      destinationId: sgrA.id,
      profileId: 'fusion_torch_1g',
      maxHopLy: null,
    });
  }

  return list;
}

export function formatDurationYears(years: number): string {
  if (!Number.isFinite(years) || years <= 0) return '0 s';
  const days = years * 365.25;
  if (days < 1 / 24) {
    const mins = Math.max(1, Math.round(days * 24 * 60));
    return `${mins} min`;
  }
  if (days < 2) {
    return `${(days * 24).toFixed(1)} hr`;
  }
  if (days < 120) {
    return `${days.toFixed(1)} d`;
  }
  if (years < 1000) {
    return `${years.toFixed(2)} yr`;
  }
  if (years < 1e6) {
    return `${(years / 1000).toFixed(1)} kyr`;
  }
  if (years < 1e9) {
    return `${(years / 1e6).toFixed(2)} Myr`;
  }
  return `${(years / 1e9).toFixed(2)} Gyr`;
}

export function formatDistanceCompact(ly: number): string {
  if (!Number.isFinite(ly) || ly <= 0) return '0 ly';
  const au = ly / AU_IN_LY;
  if (au < 0.05) {
    return `${Math.round(au * 149597870.7).toLocaleString()} km`;
  }
  if (au < 2000) {
    return `${au.toFixed(2)} AU`;
  }
  if (ly < 1e4) {
    return `${ly.toFixed(2)} ly`;
  }
  if (ly < 1e6) {
    return `${(ly / 1000).toFixed(1)} kly`;
  }
  if (ly < 1e9) {
    return `${(ly / 1e6).toFixed(2)} Mly`;
  }
  return `${(ly / 1e9).toFixed(2)} Gly`;
}
