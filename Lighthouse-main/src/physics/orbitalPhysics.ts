import type {
  CatalogObject,
  EquatorialCoords,
  OrbitalElements,
  PhysicsBodyTelemetry,
  PhysicsSolverMode,
  SystemPhysicsDiagnostics,
} from '../types/astronomy';
import { AU_IN_LY, getYearsSinceJ2000 } from '../data/seedCatalog';

const DEG2RAD = Math.PI / 180;
const TAU = Math.PI * 2;
/** Gravitational parameter G * M_sun in AU^3 / yr^2 */
export const GM_SUN = 4 * Math.PI * Math.PI;
/** Speed of light in AU / yr */
const C_AU_YR = 63241.077;
/** Conversion from AU/yr to km/s */
export const AU_YR_TO_KM_S = 4.74047;
/** Mean obliquity of the ecliptic at J2000.0 (IAU 2006) */
const OBLIQUITY_J2000_RAD = 23.4392911111 * DEG2RAD;
const COS_EPS = Math.cos(OBLIQUITY_J2000_RAD);
const SIN_EPS = Math.sin(OBLIQUITY_J2000_RAD);

/** Galactic-to-equatorial rotation matrix (J2000) */
const GAL_MATRIX: ReadonlyArray<[number, number, number]> = [
  [-0.0548755604, 0.4941094279, -0.867666149],
  [-0.8734370902, -0.44482963, -0.1980763734],
  [-0.4838350155, 0.7469822445, 0.4559837762],
];

/** Rotates J2000 Equatorial Cartesian (x, y, z) -> J2000 Ecliptic Three.js world space [X_ecl, +Z_ecl, -Y_ecl] */
function equatorialCartesianToThreeEcliptic(ex: number, ey: number, ez: number): [number, number, number] {
  const xEcl = ex;
  const yEcl = ey * COS_EPS + ez * SIN_EPS;
  const zEcl = -ey * SIN_EPS + ez * COS_EPS;
  return [xEcl, zEcl, -yEcl];
}

/** Convert Galactic Cartesian (ly) to unified J2000 Ecliptic Three.js world space (ly) */
export function galacticToThree(x: number, y: number, z: number): [number, number, number] {
  const e0 = GAL_MATRIX[0][0] * x + GAL_MATRIX[0][1] * y + GAL_MATRIX[0][2] * z;
  const e1 = GAL_MATRIX[1][0] * x + GAL_MATRIX[1][1] * y + GAL_MATRIX[1][2] * z;
  const e2 = GAL_MATRIX[2][0] * x + GAL_MATRIX[2][1] * y + GAL_MATRIX[2][2] * z;
  return equatorialCartesianToThreeEcliptic(e0, e1, e2);
}

/** Convert Equatorial (RA hours, Dec deg, Distance ly) to unified J2000 Ecliptic Three.js world space (ly) */
export function equatorialToThree(raHours: number, decDeg: number, distanceLy: number): [number, number, number] {
  const alpha = raHours * 15 * DEG2RAD;
  const delta = decDeg * DEG2RAD;
  const cosD = Math.cos(delta);
  const ex = distanceLy * cosD * Math.cos(alpha);
  const ey = distanceLy * cosD * Math.sin(alpha);
  const ez = distanceLy * Math.sin(delta);
  return equatorialCartesianToThreeEcliptic(ex, ey, ez);
}

export function coordsToThree(coords: EquatorialCoords): [number, number, number] {
  return equatorialToThree(coords.raHours, coords.decDeg, coords.distanceLy);
}

/** Analytical 1PN General Relativistic perihelion advance rate in arcsec/century */
export function compute1PNPrecessionArcsecPerCy(orbit: OrbitalElements, centralMassSolar = 1): number {
  const a = Math.max(orbit.semiMajorAxisAu, 1e-6);
  const e = Math.min(Math.max(orbit.eccentricity, 0), 0.98);
  const period = orbit.periodYears > 0 ? orbit.periodYears : Math.sqrt((a * a * a) / Math.max(centralMassSolar, 1e-6));
  const mu = GM_SUN * centralMassSolar;
  const radPerOrbit = (6 * Math.PI * mu) / (C_AU_YR * C_AU_YR * a * (1 - e * e));
  const radPerCentury = radPerOrbit * (100 / period);
  return radPerCentury * (180 / Math.PI) * 3600;
}

/** High-precision Newton-Raphson solver for Kepler's Equation M = E - e*sin(E) */
export function solveEccentricAnomaly(meanAnomaly: number, eccentricity: number): number {
  const M = ((meanAnomaly % TAU) + TAU) % TAU;
  const e = Math.min(Math.max(eccentricity, 0), 0.99);
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 8; i++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const delta = f / fp;
    E -= delta;
    if (Math.abs(delta) < 1e-10) break;
  }
  return E;
}

/**
 * Computes full 3D heliocentric/parent-centric position (AU) and velocity (AU/yr)
 * from 6 classical Keplerian orbital elements in Three.js ecliptic coordinates (XZ plane, +Y north).
 */
export function computeKeplerianState3D(
  orbit: OrbitalElements,
  timeYears: number,
  centralMassSolar = 1,
  includeSecular1PN = false
): { pos: [number, number, number]; vel: [number, number, number] } {
  const a = Math.max(orbit.semiMajorAxisAu, 1e-6);
  const e = Math.min(Math.max(orbit.eccentricity, 0), 0.98);
  const period = orbit.periodYears > 0 ? orbit.periodYears : Math.sqrt((a * a * a) / Math.max(centralMassSolar, 1e-6));
  const n = TAU / period; // mean motion rad/yr
  const M = orbit.meanAnomalyRad + n * timeYears;
  const E = solveEccentricAnomaly(M, e);

  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusE2 = Math.sqrt(1 - e * e);

  // Perifocal position (x_p, y_p) in AU
  const xp = a * (cosE - e);
  const yp = a * sqrtOneMinusE2 * sinE;

  // Perifocal velocity (vx_p, vy_p) in AU/yr
  const r = a * (1 - e * cosE);
  const vFactor = (n * a * a) / Math.max(r, 1e-9);
  const vxp = -vFactor * sinE;
  const vyp = vFactor * sqrtOneMinusE2 * cosE;

  // Optional 1PN General Relativistic secular perihelion advance (deg)
  const grShiftDeg = includeSecular1PN
    ? (compute1PNPrecessionArcsecPerCy(orbit, centralMassSolar) / 3600) * (timeYears / 100)
    : 0;

  // 3D rotation angles (Omega, i, omega)
  const O = orbit.ascendingNodeDeg * DEG2RAD;
  const inc = orbit.inclinationDeg * DEG2RAD;
  const w = (orbit.argPeriapsisDeg + grShiftDeg) * DEG2RAD;

  const cosO = Math.cos(O);
  const sinO = Math.sin(O);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);

  // Rotation matrix columns P and Q (ecliptic X, Y_ecl, Z_ecl)
  const Px = cosO * cosW - sinO * sinW * cosI;
  const Py = sinO * cosW + cosO * sinW * cosI;
  const Pz = sinW * sinI;

  const Qx = -cosO * sinW - sinO * cosW * cosI;
  const Qy = -sinO * sinW + cosO * cosW * cosI;
  const Qz = cosW * sinI;

  // Map ecliptic (X, Y_ecl, Z_ecl) -> Three.js right-handed (X, +Z_ecl as Y, -Y_ecl as Z)
  const ex = Px * xp + Qx * yp;
  const ey = Py * xp + Qy * yp;
  const ez = Pz * xp + Qz * yp;

  const vex = Px * vxp + Qx * vyp;
  const vey = Py * vxp + Qy * vyp;
  const vez = Pz * vxp + Qz * vyp;

  return {
    pos: [ex, ez, -ey],
    vel: [vex, vez, -vey],
  };
}

/** Luna state including secular nodal regression (-1934.136 deg/cy) & apsidal precession (+4069.014 deg/cy) */
export function computeLunarState3D(
  orbit: OrbitalElements,
  timeYears: number
): { pos: [number, number, number]; vel: [number, number, number] } {
  const T = timeYears / 100;
  const L = 218.3164477 + 481267.88123421 * T;
  const Omega = (((125.04452 - 1934.136261 * T) % 360) + 360) % 360;
  const wbar = 83.3532465 + 4069.0137287 * T;
  const M = ((((L - wbar) % 360) + 360) % 360) * DEG2RAD;
  const omega = (((wbar - Omega) % 360) + 360) % 360;

  return computeKeplerianState3D(
    {
      ...orbit,
      ascendingNodeDeg: Omega,
      argPeriapsisDeg: omega,
      meanAnomalyRad: M,
    },
    0,
    1.0,
    false
  );
}

/** Generate 3D elliptical orbit curve points (in AU) for rendering inclined orbits */
export function sampleKeplerianOrbit3D(orbit: OrbitalElements, segments = 160): Array<[number, number, number]> {
  const pts: Array<[number, number, number]> = [];
  const a = Math.max(orbit.semiMajorAxisAu, 1e-6);
  const e = Math.min(Math.max(orbit.eccentricity, 0), 0.98);
  const sqrtOneMinusE2 = Math.sqrt(1 - e * e);

  const O = orbit.ascendingNodeDeg * DEG2RAD;
  const inc = orbit.inclinationDeg * DEG2RAD;
  const w = orbit.argPeriapsisDeg * DEG2RAD;

  const cosO = Math.cos(O);
  const sinO = Math.sin(O);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);

  const Px = cosO * cosW - sinO * sinW * cosI;
  const Py = sinO * cosW + cosO * sinW * cosI;
  const Pz = sinW * sinI;

  const Qx = -cosO * sinW - sinO * cosW * cosI;
  const Qy = -sinO * sinW + cosO * cosW * cosI;
  const Qz = cosW * sinI;

  for (let k = 0; k < segments; k++) {
    const E = (k / segments) * TAU;
    const xp = a * (Math.cos(E) - e);
    const yp = a * sqrtOneMinusE2 * Math.sin(E);
    const ex = Px * xp + Qx * yp;
    const ey = Py * xp + Qy * yp;
    const ez = Pz * xp + Qz * yp;
    pts.push([ex, ez, -ey]);
  }
  return pts;
}

/** Compute habitable zone inner & outer bounds in AU from stellar bolometric luminosity */
export function computeHabitableZoneAu(luminositySolar: number): { innerAu: number; outerAu: number } {
  const L = Math.max(luminositySolar, 1e-6);
  return {
    innerAu: Math.sqrt(L / 1.1),
    outerAu: Math.sqrt(L / 0.53),
  };
}

/** Convert Earth masses to Solar masses */
function objectMassSolar(obj: CatalogObject): number {
  if (!obj.massValue) return 1e-10;
  if (obj.massUnit === 'M_sun') return obj.massValue;
  if (obj.massUnit === 'M_jup') return obj.massValue * 0.000954588;
  return obj.massValue / 332946.0487;
}

interface VerletBody {
  id: string;
  name: string;
  baseMassSolar: number;
  massSolar: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
}

/**
 * Symplectic Velocity-Verlet N-Body Gravitational Integrator for the Solar System.
 * Supports mutual planetary perturbations, 1PN General Relativistic correction on inner orbits,
 * and live mass perturbation experiments (e.g., scaling Jupiter's mass).
 */
export class SolarSystemPhysicsEngine {
  private bodies: VerletBody[] = [];
  private bodyIndex = new Map<string, number>();
  private initialEnergy = 0;
  private simTimeYears = getYearsSinceJ2000();
  public solverMode: PhysicsSolverMode = 'kepler3d';
  public jupiterMassMultiplier = 1.0;
  public relativity1PN = true;

  private solarObjects: CatalogObject[] = [];

  constructor(catalog: CatalogObject[]) {
    this.syncCatalog(catalog);
  }

  public syncCatalog(catalog: CatalogObject[]): void {
    const heliocentric = catalog.filter(
      (obj) =>
        obj.parentId === 'sol-sun' &&
        (obj.category === 'planet' || obj.category === 'dwarf_planet' || obj.category === 'minor_body') &&
        obj.orbit
    );
    this.solarObjects = heliocentric;
    this.resetAtEpoch(this.simTimeYears);
  }

  public setJupiterMassMultiplier(mult: number): void {
    this.jupiterMassMultiplier = Math.max(0.1, Math.min(25, mult));
    for (const b of this.bodies) {
      b.massSolar = b.id === 'sol-jupiter' ? b.baseMassSolar * this.jupiterMassMultiplier : b.baseMassSolar;
    }
    this.computeAccelerations();
    this.initialEnergy = this.computeTotalEnergy();
  }

  public resetToLiveEpoch(): void {
    this.resetAtEpoch(getYearsSinceJ2000());
  }

  public resetAtEpoch(timeYears: number = getYearsSinceJ2000()): void {
    this.simTimeYears = timeYears;
    this.bodies = [];
    this.bodyIndex.clear();

    // Index 0 is Sol
    this.bodies.push({
      id: 'sol-sun',
      name: 'Sol',
      baseMassSolar: 1.0,
      massSolar: 1.0,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      ax: 0,
      ay: 0,
      az: 0,
    });
    this.bodyIndex.set('sol-sun', 0);

    let px = 0;
    let py = 0;
    let pz = 0;

    for (const obj of this.solarObjects) {
      if (!obj.orbit) continue;
      const { pos, vel } = computeKeplerianState3D(obj.orbit, timeYears, 1.0, this.relativity1PN);
      const baseMass = objectMassSolar(obj);
      const massSolar = obj.id === 'sol-jupiter' ? baseMass * this.jupiterMassMultiplier : baseMass;

      px += massSolar * vel[0];
      py += massSolar * vel[1];
      pz += massSolar * vel[2];

      const idx = this.bodies.length;
      this.bodies.push({
        id: obj.id,
        name: obj.name,
        baseMassSolar: baseMass,
        massSolar,
        x: pos[0],
        y: pos[1],
        z: pos[2],
        vx: vel[0],
        vy: vel[1],
        vz: vel[2],
        ax: 0,
        ay: 0,
        az: 0,
      });
      this.bodyIndex.set(obj.id, idx);
    }

    // Center-of-momentum frame: reflex velocity on Sun
    this.bodies[0].vx = -px;
    this.bodies[0].vy = -py;
    this.bodies[0].vz = -pz;

    this.computeAccelerations();
    this.initialEnergy = this.computeTotalEnergy();
  }

  private computeAccelerations(): void {
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      this.bodies[i].ax = 0;
      this.bodies[i].ay = 0;
      this.bodies[i].az = 0;
    }

    const softeningSq = 1e-12;
    const invC2 = 1 / (C_AU_YR * C_AU_YR);

    for (let i = 0; i < n; i++) {
      const bi = this.bodies[i];
      for (let j = i + 1; j < n; j++) {
        const bj = this.bodies[j];
        const dx = bj.x - bi.x;
        const dy = bj.y - bi.y;
        const dz = bj.z - bi.z;
        const r2 = dx * dx + dy * dy + dz * dz + softeningSq;
        const r = Math.sqrt(r2);
        const invR3 = GM_SUN / (r2 * r);

        bi.ax += dx * invR3 * bj.massSolar;
        bi.ay += dy * invR3 * bj.massSolar;
        bi.az += dz * invR3 * bj.massSolar;

        bj.ax -= dx * invR3 * bi.massSolar;
        bj.ay -= dy * invR3 * bi.massSolar;
        bj.az -= dz * invR3 * bi.massSolar;

        // First-order post-Newtonian (1PN) General Relativity correction wrt Sun (i === 0)
        if (this.relativity1PN && i === 0 && r < 4.0) {
          const rx = bj.x - bi.x;
          const ry = bj.y - bi.y;
          const rz = bj.z - bi.z;
          const vx = bj.vx - bi.vx;
          const vy = bj.vy - bi.vy;
          const vz = bj.vz - bi.vz;
          const v2 = vx * vx + vy * vy + vz * vz;
          const rDotV = rx * vx + ry * vy + rz * vz;
          const factor = (GM_SUN * invC2) / (r2 * r);
          const coeffR = (4 * GM_SUN) / r - v2;
          bj.ax += factor * (coeffR * rx + 4 * rDotV * vx);
          bj.ay += factor * (coeffR * ry + 4 * rDotV * vy);
          bj.az += factor * (coeffR * rz + 4 * rDotV * vz);
        }
      }
    }
  }

  public step(dtYears: number): void {
    this.simTimeYears += dtYears;
    if (this.solverMode !== 'nbody_verlet' || Math.abs(dtYears) < 1e-16) return;

    // Fine adaptive sub-stepping keeps Mercury (P=0.24 yr) and 1PN precession converged
    const maxSubStep = 0.001; // ~8.7 hours per sub-step
    const steps = Math.min(180, Math.max(1, Math.ceil(Math.abs(dtYears) / maxSubStep)));
    const h = dtYears / steps;
    const halfH = 0.5 * h;

    for (let s = 0; s < steps; s++) {
      // Drift + half kick
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        b.vx += b.ax * halfH;
        b.vy += b.ay * halfH;
        b.vz += b.az * halfH;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.z += b.vz * h;
      }

      this.computeAccelerations();

      // Second half kick
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        b.vx += b.ax * halfH;
        b.vy += b.ay * halfH;
        b.vz += b.az * halfH;
      }
    }
  }

  public getBodyStateAu(obj: CatalogObject): { pos: [number, number, number]; vel: [number, number, number] } {
    if (this.solverMode === 'nbody_verlet') {
      const idx = this.bodyIndex.get(obj.id);
      if (idx !== undefined) {
        const sun = this.bodies[0];
        const b = this.bodies[idx];
        return {
          pos: [b.x - sun.x, b.y - sun.y, b.z - sun.z],
          vel: [b.vx - sun.vx, b.vy - sun.vy, b.vz - sun.vz],
        };
      }
    }
    if (obj.orbit) {
      return computeKeplerianState3D(obj.orbit, this.simTimeYears, 1.0, this.relativity1PN && obj.parentId === 'sol-sun');
    }
    return { pos: [0, 0, 0], vel: [0, 0, 0] };
  }

  public getTelemetry(obj: CatalogObject): PhysicsBodyTelemetry | null {
    if (!obj.orbit || obj.parentId !== 'sol-sun') return null;
    const { pos, vel } = this.getBodyStateAu(obj);
    const r = Math.hypot(pos[0], pos[1], pos[2]);
    const vAuYr = Math.hypot(vel[0], vel[1], vel[2]);
    const specificEnergy = 0.5 * vAuYr * vAuYr - GM_SUN / Math.max(r, 1e-6);

    // L = r x v
    const lx = pos[1] * vel[2] - pos[2] * vel[1];
    const ly = pos[2] * vel[0] - pos[0] * vel[2];
    const lz = pos[0] * vel[1] - pos[1] * vel[0];
    const angularMomentum = Math.hypot(lx, ly, lz);
    const escapeVelocityKmS = Math.sqrt((2 * GM_SUN) / Math.max(r, 1e-6)) * AU_YR_TO_KM_S;

    return {
      id: obj.id,
      name: obj.name,
      distanceAu: r,
      speedKmS: vAuYr * AU_YR_TO_KM_S,
      specificEnergy,
      angularMomentum,
      escapeVelocityKmS,
      positionAu: pos,
      velocityAuYr: vel,
    };
  }

  private computeTotalEnergy(): number {
    let kinetic = 0;
    let potential = 0;
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      const bi = this.bodies[i];
      kinetic += 0.5 * bi.massSolar * (bi.vx * bi.vx + bi.vy * bi.vy + bi.vz * bi.vz);
      for (let j = i + 1; j < n; j++) {
        const bj = this.bodies[j];
        const r = Math.hypot(bj.x - bi.x, bj.y - bi.y, bj.z - bi.z);
        if (r > 1e-9) {
          potential -= (GM_SUN * bi.massSolar * bj.massSolar) / r;
        }
      }
    }
    return kinetic + potential;
  }

  public getDiagnostics(): SystemPhysicsDiagnostics {
    const totalEnergy = this.computeTotalEnergy();
    const energyDriftPct =
      this.initialEnergy !== 0 ? (Math.abs(totalEnergy - this.initialEnergy) / Math.abs(this.initialEnergy)) * 100 : 0;
    const mercuryObj = this.solarObjects.find((o) => o.id === 'sol-mercury');
    const mercury1PNRateArcsecCy =
      this.relativity1PN && mercuryObj?.orbit ? compute1PNPrecessionArcsecPerCy(mercuryObj.orbit, 1.0) : 0;

    return {
      solverMode: this.solverMode,
      simTimeYears: this.simTimeYears,
      totalEnergy,
      energyDriftPct,
      jupiterMassMultiplier: this.jupiterMassMultiplier,
      relativity1PN: this.relativity1PN,
      mercury1PNRateArcsecCy,
      bodyCount: this.bodies.length,
    };
  }

  /** Compute absolute 3D coordinates of any catalog object in unified J2000 Ecliptic light-years */
  public getObjectWorldPositionLy(obj: CatalogObject, catalogMap: Map<string, CatalogObject>): [number, number, number] {
    if (obj.id === 'sol-sun') return [0, 0, 0];
    if (obj.parentId === 'sol-sun' || obj.id === 'sol-earth') {
      const { pos } = this.getBodyStateAu(obj);
      return [pos[0] * AU_IN_LY, pos[1] * AU_IN_LY, pos[2] * AU_IN_LY];
    }
    if ((obj.category === 'moon' || obj.parentId === 'sol-earth') && obj.parentId) {
      const parent = catalogMap.get(obj.parentId);
      const parentPos = parent ? this.getObjectWorldPositionLy(parent, catalogMap) : [0, 0, 0];
      if (obj.orbit) {
        const { pos } =
          obj.id === 'sol-moon'
            ? computeLunarState3D(obj.orbit, this.simTimeYears)
            : computeKeplerianState3D(obj.orbit, this.simTimeYears, 1e-3);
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
      const hostPos = host?.coords ? coordsToThree(host.coords) : obj.coords ? coordsToThree(obj.coords) : [0, 0, 0];
      if (obj.orbit) {
        const { pos } = computeKeplerianState3D(obj.orbit, this.simTimeYears, host?.massValue || 1.0);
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
}
