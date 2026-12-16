import type {
  CatalogCategory,
  CatalogObject,
  DossierMediaItem,
  ObjectDossier,
  OrbitalElements,
  SolarWeatherSnapshot,
  SurveyCutoutItem,
} from '../src/types/astronomy.ts';

const PARSEC_TO_LY = 3.26156;
const HUBBLE_DISTANCE_LY = 13.97e9; // c / H0 for H0 = 70 km/s/Mpc

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 52);
}

function spectralColorFromTemp(teff?: number): { spectral: string; color: string } {
  if (!teff || !Number.isFinite(teff)) return { spectral: 'G', color: '#ffe699' };
  if (teff >= 30000) return { spectral: 'O', color: '#9bb4ff' };
  if (teff >= 10000) return { spectral: 'B', color: '#a6c0ff' };
  if (teff >= 7500) return { spectral: 'A', color: '#d9e4ff' };
  if (teff >= 6000) return { spectral: 'F', color: '#fff7d9' };
  if (teff >= 5200) return { spectral: 'G', color: '#ffe699' };
  if (teff >= 3700) return { spectral: 'K', color: '#ffb366' };
  return { spectral: 'M', color: '#ff734d' };
}

/**
 * Flat Lambda-CDM comoving distance approximation from spectroscopic redshift z
 * (Omega_m = 0.30, Omega_L = 0.70, H0 = 70 km/s/Mpc) via 24-step Simpson integration.
 */
function comovingDistanceLyFromRedshift(z: number): number {
  const safeZ = Math.max(0.0001, Math.min(14, z));
  const steps = 24;
  const h = safeZ / steps;
  const invE = (u: number) => 1 / Math.sqrt(0.3 * Math.pow(1 + u, 3) + 0.7);
  let sum = invE(0) + invE(safeZ);
  for (let i = 1; i < steps; i++) {
    sum += (i % 2 === 0 ? 2 : 4) * invE(i * h);
  }
  return Math.round(HUBBLE_DISTANCE_LY * (h / 3) * sum);
}

function escapeAdqlString(input: string): string {
  return input.replace(/[^a-zA-Z0-9\s.+\-*_:/]/g, '').replace(/'/g, "''").trim().slice(0, 80);
}

function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface PaginatedCatalogResult<TCursor = Record<string, unknown>> {
  objects: CatalogObject[];
  nextCursor: TCursor;
  exhausted: boolean;
  cursorLabel: string;
}

/**
 * 1. ESA Gaia DR3 Archive (TAP ADQL) — Keyset-paginated outward parallax shells.
 * Progressively fills our 3D Milky Way star map with real astrometric stars (position, parallax,
 * proper motion, radial velocity, G magnitude, BP-RP color, Teff, luminosity).
 */
export interface GaiaCursor {
  sliceIndex: number;
  maxMag: number;
}

const GAIA_MAX_SOURCE_ID = 6920000000000000000n;
const GAIA_SLICE_STEP = 150000000000000000n; // ~46 HEALPix full-sky sectors per pass

export async function fetchGaiaDr3StarsPage(
  limit = 18,
  cursor: Partial<GaiaCursor> = { sliceIndex: 0, maxMag: 11.5 }
): Promise<PaginatedCatalogResult<GaiaCursor>> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 4), 40);
  const sliceIndex = Math.max(0, Math.floor(Number(cursor.sliceIndex ?? 0)));
  const maxMag = Number.isFinite(cursor.maxMag) ? Number(cursor.maxMag) : 11.5;

  const startId = BigInt(sliceIndex) * GAIA_SLICE_STEP;
  const endId = startId + GAIA_SLICE_STEP - 1n;

  if (startId >= GAIA_MAX_SOURCE_ID) {
    const nextMag = maxMag < 13.5 ? Number((maxMag + 1.0).toFixed(1)) : 11.5;
    return {
      objects: [],
      nextCursor: { sliceIndex: 0, maxMag: nextMag },
      exhausted: nextMag === 11.5,
      cursorLabel: `Full-sky pass complete -> deepening G < ${nextMag}`,
    };
  }

  const adql = [
    `SELECT TOP ${safeLimit} source_id, ra, dec, parallax, pmra, pmdec, radial_velocity, phot_g_mean_mag, bp_rp, teff_gspphot`,
    `FROM gaiadr3.gaia_source`,
    `WHERE source_id BETWEEN ${startId.toString()} AND ${endId.toString()}`,
    `AND parallax > 2.5 AND parallax_over_error > 10 AND phot_g_mean_mag < ${maxMag.toFixed(1)}`,
  ].join(' ');

  const url = `https://gea.esac.esa.int/tap-server/tap/sync?REQUEST=doQuery&LANG=ADQL&FORMAT=json&QUERY=${encodeURIComponent(
    adql
  )}`;

  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
    signal: AbortSignal.timeout(18000),
  });
  if (!res.ok) {
    throw new Error(`ESA Gaia DR3 TAP returned HTTP ${res.status}`);
  }

  const payload = (await res.json()) as { data?: Array<Array<string | number | null>> };
  const rows = payload.data || [];
  const nextSlice = sliceIndex + 1;
  const totalSlices = Number(GAIA_MAX_SOURCE_ID / GAIA_SLICE_STEP);

  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      objects: [],
      nextCursor: { sliceIndex: nextSlice, maxMag },
      exhausted: false,
      cursorLabel: `HEALPix sector ${nextSlice}/${totalSlices} (G < ${maxMag.toFixed(1)})`,
    };
  }

  const now = new Date().toISOString();
  const output: CatalogObject[] = [];

  for (const r of rows) {
    const sourceId = String(r[0] || '').trim();
    const raDeg = Number(r[1]);
    const decDeg = Number(r[2]);
    const plxMas = Number(r[3]);
    const pmra = r[4] !== null ? Number(r[4]) : NaN;
    const pmdec = r[5] !== null ? Number(r[5]) : NaN;
    const rv = r[6] !== null ? Number(r[6]) : NaN;
    const gMag = r[7] !== null ? Number(r[7]) : NaN;
    const bpRp = r[8] !== null ? Number(r[8]) : NaN;
    const teffRaw = r[9] !== null ? Number(r[9]) : NaN;

    if (!sourceId || !Number.isFinite(raDeg) || !Number.isFinite(decDeg) || !Number.isFinite(plxMas) || plxMas <= 0) {
      continue;
    }

    const distPc = 1000 / plxMas;
    const distLy = Number((distPc * PARSEC_TO_LY).toFixed(2));
    const raHours = Number((((raDeg / 15) % 24) + 24) % 24);

    // Ballesteros color-temperature relation fallback when GSP-Phot Teff is null
    let teff = Number.isFinite(teffRaw) && teffRaw > 1500 ? teffRaw : NaN;
    if (!Number.isFinite(teff) && Number.isFinite(bpRp)) {
      const c = Math.max(-0.4, Math.min(3.5, bpRp * 0.78));
      teff = 4600 * (1 / (0.92 * c + 1.7) + 1 / (0.92 * c + 0.62));
    }
    const safeTeff = Number.isFinite(teff) ? Math.round(teff) : 4800;
    const { spectral, color } = spectralColorFromTemp(safeTeff);

    // Absolute G magnitude -> approximate bolometric luminosity & stellar radius
    let lumSolar: number | undefined;
    let radSolar: number | undefined;
    if (Number.isFinite(gMag)) {
      const absG = gMag - 5 * Math.log10(Math.max(distPc, 0.5)) + 5;
      lumSolar = Number(Math.pow(10, (4.83 - absG) * 0.4).toFixed(4));
      const tRatio = 5778 / Math.max(safeTeff, 2200);
      radSolar = Number(Math.max(0.08, Math.min(250, Math.sqrt(lumSolar) * tRatio * tRatio)).toFixed(3));
    }

    const pmTotal =
      Number.isFinite(pmra) && Number.isFinite(pmdec) ? Math.hypot(pmra, pmdec) : undefined;

    output.push({
      id: `gaia-${sourceId}`,
      name: `Gaia DR3 ${sourceId}`,
      category: 'nearby_star',
      color,
      spectralClass: spectral,
      coords: { raHours, decDeg, distanceLy: distLy },
      radiusValue: radSolar,
      radiusUnit: radSolar ? 'R_sun' : undefined,
      temperatureK: safeTeff,
      luminositySolar: lumSolar,
      apparentMag: Number.isFinite(gMag) ? Number(gMag.toFixed(2)) : undefined,
      radialVelKmS: Number.isFinite(rv) ? Number(rv.toFixed(2)) : undefined,
      visualStyle: 'star',
      summary: `ESA Gaia DR3 star (${spectral}-type, T_eff ≈ ${safeTeff} K, G = ${
        Number.isFinite(gMag) ? gMag.toFixed(2) : '?'
      } mag) at ${distLy} ly (parallax ${plxMas.toFixed(2)} mas${
        pmTotal !== undefined ? `, μ = ${pmTotal.toFixed(1)} mas/yr` : ''
      }${Number.isFinite(rv) ? `, RV = ${rv.toFixed(1)} km/s` : ''}).`,
      tags: ['gaia dr3', 'astrometry', `spectral ${spectral.toLowerCase()}`, 'milky way'],
      provenance: 'ingested_api',
      source: 'ESA Gaia DR3 Archive (TAP)',
      ingestedAt: now,
    });
  }

  return {
    objects: output,
    nextCursor: { sliceIndex: nextSlice, maxMag },
    exhausted: false,
    cursorLabel: `HEALPix sector ${nextSlice}/${totalSlices} (G < ${maxMag.toFixed(1)})`,
  };
}

/**
 * 2. NASA Exoplanet Archive TAP Service — Keyset-paginated outward by distance (sy_dist).
 */
export interface NasaExoCursor {
  minDistPc: number;
}

export async function fetchNasaExoplanetPage(
  limit = 14,
  cursor: NasaExoCursor = { minDistPc: 0 }
): Promise<PaginatedCatalogResult<NasaExoCursor>> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 30);
  const minDist = Number.isFinite(cursor.minDistPc) ? cursor.minDistPc : 0;

  const query = [
    `SELECT TOP ${safeLimit} pl_name,hostname,ra,dec,sy_dist,pl_orbper,pl_orbsmax,pl_orbeccen,pl_rade,pl_bmasse,pl_eqt,st_teff,st_rad,st_mass,disc_year,disc_facility`,
    `FROM pscomppars`,
    `WHERE sy_dist > ${minDist.toFixed(4)} AND sy_dist < 1500 AND pl_orbsmax IS NOT NULL AND pl_orbper IS NOT NULL AND ra IS NOT NULL AND dec IS NOT NULL`,
    `ORDER BY sy_dist ASC`,
  ].join(' ');

  const url = `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=${encodeURIComponent(query)}&format=json`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
    signal: AbortSignal.timeout(14000),
  });

  if (!res.ok) {
    throw new Error(`NASA Exoplanet Archive TAP returned HTTP ${res.status}`);
  }

  const rows = (await res.json()) as Array<Record<string, unknown>>;
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      objects: [],
      nextCursor: { minDistPc: 0 },
      exhausted: true,
      cursorLabel: 'All exoplanet shells scanned (reset)',
    };
  }

  const now = new Date().toISOString();
  const output: CatalogObject[] = [];
  const emittedHosts = new Set<string>();
  let maxDistSeen = minDist;

  for (const row of rows) {
    const plName = String(row.pl_name || '').trim();
    const hostName = String(row.hostname || '').trim();
    const raDeg = Number(row.ra);
    const decDeg = Number(row.dec);
    const distPc = Number(row.sy_dist);
    const aAu = Number(row.pl_orbsmax);
    const periodDays = Number(row.pl_orbper);

    if (!plName || !hostName || !Number.isFinite(raDeg) || !Number.isFinite(decDeg) || !Number.isFinite(distPc)) {
      continue;
    }

    if (distPc > maxDistSeen) maxDistSeen = distPc;
    const hostId = `star-${slugify(hostName)}`;
    const distLy = Number((distPc * PARSEC_TO_LY).toFixed(2));
    const raHours = Number((((raDeg / 15) % 24) + 24) % 24);
    const stTeff = Number(row.st_teff) || 4500;
    const stRad = Number(row.st_rad) || 0.6;
    const stMass = Number(row.st_mass) || 0.6;
    const { spectral, color } = spectralColorFromTemp(stTeff);

    if (!emittedHosts.has(hostId)) {
      emittedHosts.add(hostId);
      output.push({
        id: hostId,
        name: hostName,
        category: 'exoplanet_host',
        color,
        spectralClass: spectral,
        coords: { raHours, decDeg, distanceLy: distLy },
        massValue: Number(stMass.toFixed(3)),
        massUnit: 'M_sun',
        radiusValue: Number(stRad.toFixed(3)),
        radiusUnit: 'R_sun',
        temperatureK: Math.round(stTeff),
        luminositySolar: Number((stRad * stRad * Math.pow(stTeff / 5778, 4)).toFixed(5)),
        visualStyle: 'star',
        summary: `Confirmed exoplanet host star (${spectral}-type, T_eff ≈ ${Math.round(stTeff)} K) located ${distLy} light-years from Sol, ingested live from NASA Exoplanet Archive.`,
        tags: ['exoplanet host', `spectral ${spectral.toLowerCase()}`, 'nasa tap', 'observed'],
        provenance: 'ingested_api',
        source: 'NASA Exoplanet Archive TAP',
        ingestedAt: now,
      });
    }

    const radEarth = Number(row.pl_rade) || 1.4;
    const massEarth = Number(row.pl_bmasse) || undefined;
    const eqTemp = Number(row.pl_eqt) || undefined;
    const ecc = Math.max(0, Math.min(0.92, Number(row.pl_orbeccen) || 0.02));
    const discYear = Number(row.disc_year) || undefined;
    const facility = String(row.disc_facility || 'NASA Archive').trim();
    const isHabitable = eqTemp !== undefined && eqTemp >= 185 && eqTemp <= 315 && radEarth <= 2.4;

    output.push({
      id: `exo-${slugify(plName)}`,
      name: plName,
      category: 'exoplanet',
      parentId: hostId,
      color: isHabitable ? '#38bdf8' : eqTemp && eqTemp > 900 ? '#fb923c' : '#94a3b8',
      coords: { raHours, decDeg, distanceLy: distLy },
      orbit: {
        semiMajorAxisAu: Number(aAu.toFixed(5)),
        eccentricity: Number(ecc.toFixed(4)),
        periodYears: Number((periodDays / 365.25).toFixed(5)),
        periodDays: Number(periodDays.toFixed(3)),
        inclinationDeg: 0.6,
        ascendingNodeDeg: (output.length * 37) % 360,
        argPeriapsisDeg: (output.length * 53) % 360,
        meanAnomalyRad: (output.length * 1.1) % (Math.PI * 2),
      },
      massValue: massEarth ? Number(massEarth.toFixed(2)) : undefined,
      massUnit: massEarth ? 'M_earth' : undefined,
      radiusValue: Number(radEarth.toFixed(2)),
      radiusUnit: 'R_earth',
      temperatureK: eqTemp ? Math.round(eqTemp) : undefined,
      visualStyle: radEarth > 5 ? 'jovian' : isHabitable ? 'terrestrial' : 'rocky',
      discoveryYear: discYear,
      summary: `Confirmed exoplanet orbiting ${hostName} at ${aAu.toFixed(4)} AU (P = ${periodDays.toFixed(2)} d, R ≈ ${radEarth.toFixed(2)} R⊕), discovered ${discYear || 'via survey'} with ${facility}.`,
      tags: ['exoplanet', hostName.toLowerCase(), isHabitable ? 'habitable zone' : 'confirmed planet', 'nasa tap'],
      provenance: 'ingested_api',
      source: `NASA Exoplanet Archive (${facility})`,
      ingestedAt: now,
    });
  }

  return {
    objects: output,
    nextCursor: { minDistPc: maxDistSeen + 0.0001 },
    exhausted: false,
    cursorLabel: `d > ${(maxDistSeen * PARSEC_TO_LY).toFixed(1)} ly`,
  };
}

export async function fetchNasaExoplanetCatalog(limit = 12): Promise<CatalogObject[]> {
  const page = await fetchNasaExoplanetPage(limit, { minDistPc: 0 });
  return page.objects;
}

/**
 * 3. NASA JPL Small-Body Database Query API — Paginated via limit-from offset across
 * main-belt asteroids, Trojans, Centaurs, comets, and TNOs.
 */
export interface JplSbdbCursor {
  offset: number;
}

const HORIZONS_SMALL_BODY_TARGETS: Array<{
  cmd: string;
  name: string;
  sbClass: string;
  diamKm: number;
  isTno?: boolean;
}> = [
  { cmd: '2;', name: '2 Pallas', sbClass: 'MBA', diamKm: 512 },
  { cmd: '3;', name: '3 Juno', sbClass: 'MBA', diamKm: 246 },
  { cmd: '10;', name: '10 Hygiea', sbClass: 'MBA', diamKm: 434 },
  { cmd: '16;', name: '16 Psyche', sbClass: 'MBA', diamKm: 222 },
  { cmd: '511;', name: '511 Davida', sbClass: 'MBA', diamKm: 289 },
  { cmd: '704;', name: '704 Interamnia', sbClass: 'MBA', diamKm: 332 },
  { cmd: '624;', name: '624 Hektor', sbClass: 'Jupiter Trojan', diamKm: 225 },
  { cmd: '2060;', name: '2060 Chiron', sbClass: 'Centaur', diamKm: 218 },
  { cmd: '50000;', name: '50000 Quaoar', sbClass: 'TNO', diamKm: 1090, isTno: true },
  { cmd: '90377;', name: '90377 Sedna', sbClass: 'TNO', diamKm: 995, isTno: true },
  { cmd: '90482;', name: '90482 Orcus', sbClass: 'TNO', diamKm: 910, isTno: true },
  { cmd: '136108;', name: '136108 Haumea', sbClass: 'TNO', diamKm: 1560, isTno: true },
  { cmd: '136472;', name: '136472 Makemake', sbClass: 'TNO', diamKm: 1430, isTno: true },
  { cmd: '225088;', name: '225088 Gonggong', sbClass: 'TNO', diamKm: 1230, isTno: true },
  { cmd: '433;', name: '433 Eros', sbClass: 'Amor NEO', diamKm: 16.8 },
  { cmd: '3200;', name: '3200 Phaethon', sbClass: 'Apollo NEO', diamKm: 5.8 },
];

export async function fetchJplSmallBodiesPage(
  limit = 12,
  cursor: JplSbdbCursor = { offset: 0 }
): Promise<PaginatedCatalogResult<JplSbdbCursor>> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 25);
  const offset = Math.max(0, Math.floor(cursor.offset || 0));
  const fields = 'full_name,pdes,class,a,e,i,om,w,ma,per_y,diameter,albedo,H';
  const url = `https://ssd-api.jpl.nasa.gov/sbdb_query.api?fields=${encodeURIComponent(
    fields
  )}&sb-cdata=${encodeURIComponent(JSON.stringify({ AND: ['H|LT|10.5', 'a|LT|90'] }))}&limit=${safeLimit}&limit-from=${offset}`;

  const now = new Date().toISOString();
  const output: CatalogObject[] = [];

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
      signal: AbortSignal.timeout(7000),
    });

    if (res.ok) {
      const payload = (await res.json()) as { fields?: string[]; data?: Array<Array<string | number | null>> };
      const rows = payload.data || [];
      if (Array.isArray(rows) && rows.length > 0) {
        for (const r of rows) {
          const fullName = String(r[0] || '').trim().replace(/^\d+\s+/, '');
          const sbClass = String(r[2] || 'MBA');
          const a = Number(r[3]);
          const e = Number(r[4]);
          const inc = Number(r[5]);
          const om = Number(r[6]);
          const w = Number(r[7]);
          const maDeg = Number(r[8]);
          const perY = Number(r[9]);
          const diamKm = Number(r[10]);

          if (!fullName || !Number.isFinite(a) || !Number.isFinite(e) || a <= 0) continue;
          if (fullName.toLowerCase().includes('pluto')) continue;

          const isTno = a > 30;
          const category = diamKm > 700 || isTno ? 'dwarf_planet' : 'minor_body';

          output.push({
            id: `sol-${slugify(fullName)}`,
            name: fullName,
            category,
            parentId: 'sol-sun',
            color: isTno ? '#93c5fd' : '#cbd5e1',
            orbit: {
              semiMajorAxisAu: Number(a.toFixed(5)),
              eccentricity: Math.max(0, Math.min(0.96, Number(e.toFixed(5)))),
              periodYears: Number((perY > 0 ? perY : Math.sqrt(a * a * a)).toFixed(4)),
              inclinationDeg: Number((Number.isFinite(inc) ? inc : 5).toFixed(3)),
              ascendingNodeDeg: Number((Number.isFinite(om) ? om : 0).toFixed(3)),
              argPeriapsisDeg: Number((Number.isFinite(w) ? w : 0).toFixed(3)),
              meanAnomalyRad: ((Number.isFinite(maDeg) ? maDeg : 0) * Math.PI) / 180,
            },
            radiusValue: diamKm > 0 ? Number((diamKm / 2).toFixed(1)) : undefined,
            radiusUnit: diamKm > 0 ? 'km' : undefined,
            temperatureK: Math.round(278 / Math.sqrt(Math.max(a, 0.2))),
            visualStyle: isTno ? 'icy' : 'rocky',
            summary: `Sol System ${sbClass} body orbiting at a = ${a.toFixed(3)} AU (e = ${e.toFixed(3)}, i = ${
              Number.isFinite(inc) ? inc.toFixed(1) : '0.0'
            }°, P = ${(perY || Math.sqrt(a ** 3)).toFixed(2)} yr)${
              diamKm > 0 ? `, mean diameter ${diamKm.toFixed(0)} km` : ''
            }, ingested live from NASA JPL SBDB.`,
            tags: ['sol system', sbClass.toLowerCase(), isTno ? 'trans-neptunian' : 'asteroid belt', 'jpl sbdb'],
            provenance: 'ingested_api',
            source: 'NASA JPL Small-Body Database',
            ingestedAt: now,
          });
        }

        return {
          objects: output,
          nextCursor: { offset: offset + rows.length },
          exhausted: rows.length < safeLimit,
          cursorLabel: `offset ${offset + rows.length}`,
        };
      }
    }
  } catch {
    // Fall through to live JPL Horizons osculating elements fallback
  }

  // Live JPL Horizons fallback when ssd-api.jpl.nasa.gov/sbdb_query.api returns 500/502
  const batchCount = Math.min(safeLimit, 6);
  const startIdx = offset % HORIZONS_SMALL_BODY_TARGETS.length;
  const targets: typeof HORIZONS_SMALL_BODY_TARGETS = [];
  for (let i = 0; i < batchCount; i++) {
    targets.push(HORIZONS_SMALL_BODY_TARGETS[(startIdx + i) % HORIZONS_SMALL_BODY_TARGETS.length]);
  }
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10);

  await Promise.allSettled(
    targets.map(async (t) => {
      const hUrl = `https://ssd.jpl.nasa.gov/api/horizons.api?format=json&COMMAND=${encodeURIComponent(
        `'${t.cmd}'`
      )}&OBJ_DATA='NO'&MAKE_EPHEM='YES'&EPHEM_TYPE='ELEMENTS'&CENTER='500@10'&START_TIME='${today}'&STOP_TIME='${tomorrow}'&STEP_SIZE='1d'&OUT_UNITS='AU-D'`;
      const hRes = await fetch(hUrl, {
        headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!hRes.ok) return;
      const hJson = (await hRes.json()) as { result?: string };
      if (!hJson.result) return;
      const orbit = parseHorizonsElements(hJson.result);
      if (!orbit) return;
      const isTno = Boolean(t.isTno || orbit.semiMajorAxisAu > 30);
      const category: CatalogCategory = t.diamKm > 700 || isTno ? 'dwarf_planet' : 'minor_body';

      output.push({
        id: `sol-${slugify(t.name)}`,
        name: t.name,
        category,
        parentId: 'sol-sun',
        color: isTno ? '#93c5fd' : '#cbd5e1',
        orbit,
        radiusValue: Number((t.diamKm / 2).toFixed(1)),
        radiusUnit: 'km',
        temperatureK: Math.round(278 / Math.sqrt(Math.max(orbit.semiMajorAxisAu, 0.2))),
        visualStyle: isTno ? 'icy' : 'rocky',
        summary: `Sol System ${t.sbClass} body orbiting at a = ${orbit.semiMajorAxisAu.toFixed(3)} AU (e = ${orbit.eccentricity.toFixed(3)}, i = ${orbit.inclinationDeg.toFixed(1)}°, P = ${orbit.periodYears.toFixed(2)} yr), diameter ${t.diamKm} km; live epoch ${today} from NASA JPL Horizons.`,
        tags: ['sol system', t.sbClass.toLowerCase(), isTno ? 'trans-neptunian' : 'asteroid belt', 'jpl horizons'],
        provenance: 'ingested_api',
        source: 'NASA JPL Horizons / Small-Body Catalog',
        ingestedAt: now,
      });
    })
  );

  if (output.length === 0) {
    throw new Error('JPL Small-Body & Horizons endpoints returned no orbital rows.');
  }

  const nextOffset = (startIdx + batchCount) % HORIZONS_SMALL_BODY_TARGETS.length;
  return {
    objects: output,
    nextCursor: { offset: nextOffset },
    exhausted: nextOffset === 0,
    cursorLabel: `Horizons queue ${nextOffset}/${HORIZONS_SMALL_BODY_TARGETS.length}`,
  };
}

export async function fetchJplSmallBodiesCatalog(limit = 10): Promise<CatalogObject[]> {
  const page = await fetchJplSmallBodiesPage(limit, { offset: 0 });
  return page.objects;
}

/**
 * 4. NASA JPL CNEOS Close Approach Data (CAD) + SBDB Orbital Element Lookup.
 * Fetches live Near-Earth Object close approaches and enriches each with full 3D Keplerian orbit.
 */
export interface JplCneosCursor {
  offset: number;
}

export async function fetchJplCneosPage(
  limit = 6,
  cursor: JplCneosCursor = { offset: 0 }
): Promise<PaginatedCatalogResult<JplCneosCursor>> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 2), 10);
  const offset = Math.max(0, Math.floor(cursor.offset || 0));
  const now = new Date().toISOString();

  // Primary: NASA JPL CNEOS Close Approach Data + SBDB
  try {
    const cadUrl = `https://ssd-api.jpl.nasa.gov/cad.api?dist-max=0.08&sort=date&limit=60`;
    const res = await fetch(cadUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const payload = (await res.json()) as { fields?: string[]; data?: Array<Array<string | null>> };
      const allRows = payload.data || [];
      const slice = allRows.slice(offset, offset + safeLimit);
      const output: CatalogObject[] = [];
      const seenDes = new Set<string>();

      for (const row of slice) {
        const des = String(row[0] || '').trim();
        const closeDate = String(row[3] || '').trim();
        const distAu = Number(row[4]);
        const vRelKmS = Number(row[7]);
        const hMag = row[10] ? Number(row[10]) : NaN;
        if (!des || seenDes.has(des)) continue;
        seenDes.add(des);

        try {
          const sbdbUrl = `https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=${encodeURIComponent(des)}`;
          const sRes = await fetch(sbdbUrl, {
            headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
            signal: AbortSignal.timeout(6000),
          });
          if (!sRes.ok) continue;
          const sJson = (await sRes.json()) as {
            object?: { fullname?: string; orbit_class?: { name?: string }; neo?: boolean };
            orbit?: { elements?: Array<{ name: string; value: string }> };
          };
          const els = new Map<string, number>();
          for (const el of sJson.orbit?.elements || []) {
            const val = Number(el.value);
            if (Number.isFinite(val)) els.set(el.name, val);
          }
          const a = els.get('a');
          const e = els.get('e');
          if (!a || e === undefined) continue;

          const inc = els.get('i') ?? 5;
          const om = els.get('om') ?? 0;
          const w = els.get('w') ?? 0;
          const maDeg = els.get('ma') ?? 0;
          const perDays = els.get('per') ?? Math.sqrt(a ** 3) * 365.25;
          const fullname = (sJson.object?.fullname || des).replace(/\s+/g, ' ').trim();
          const orbitClass = sJson.object?.orbit_class?.name || 'NEO';
          const estDiamKm = Number.isFinite(hMag) ? (1329 / Math.sqrt(0.14)) * Math.pow(10, -0.2 * hMag) : 0.4;

          output.push({
            id: `neo-${slugify(des)}`,
            name: fullname,
            category: 'minor_body',
            parentId: 'sol-sun',
            color: '#fbbf24',
            orbit: {
              semiMajorAxisAu: Number(a.toFixed(5)),
              eccentricity: Math.max(0, Math.min(0.96, Number(e.toFixed(5)))),
              periodYears: Number((perDays / 365.25).toFixed(4)),
              inclinationDeg: Number(inc.toFixed(3)),
              ascendingNodeDeg: Number(om.toFixed(3)),
              argPeriapsisDeg: Number(w.toFixed(3)),
              meanAnomalyRad: (maDeg * Math.PI) / 180,
            },
            radiusValue: Number((estDiamKm * 0.5).toFixed(2)),
            radiusUnit: 'km',
            temperatureK: Math.round(278 / Math.sqrt(Math.max(a, 0.25))),
            apparentMag: Number.isFinite(hMag) ? Number(hMag.toFixed(2)) : undefined,
            visualStyle: 'rocky',
            summary: `Near-Earth ${orbitClass} (${fullname}) with CNEOS close approach on ${closeDate} at ${
              Number.isFinite(distAu) ? distAu.toFixed(4) : '?'
            } AU (${Number.isFinite(vRelKmS) ? vRelKmS.toFixed(1) : '?'} km/s). Orbit: a=${a.toFixed(3)} AU, e=${e.toFixed(3)}.`,
            tags: ['neo', 'cneos', 'close approach', orbitClass.toLowerCase(), 'sol system'],
            provenance: 'ingested_api',
            source: 'NASA JPL CNEOS / SBDB',
            ingestedAt: now,
          });
        } catch {
          // Skip transient single NEO lookup failure
        }
      }

      if (output.length > 0) {
        const nextOffset = offset + slice.length >= allRows.length ? 0 : offset + slice.length;
        return {
          objects: output,
          nextCursor: { offset: nextOffset },
          exhausted: nextOffset === 0,
          cursorLabel: `CNEOS queue ${offset + slice.length}/${allRows.length}`,
        };
      }
    }
  } catch {
    // Fall through to ESA NEOCC Risk List + JPL Horizons live orbital lookup
  }

  // Fallback: ESA NEOCC live NEO list + JPL Horizons live osculating elements
  const neoccRes = await fetch('https://neo.ssa.esa.int/PSDB-portlet/download?file=esa_risk_list', {
    headers: { Accept: 'text/plain', 'User-Agent': 'Lighthouse-Observatory/1.0' },
    signal: AbortSignal.timeout(9000),
  });
  if (!neoccRes.ok) {
    throw new Error(`JPL CNEOS CAD & ESA NEOCC unavailable (HTTP ${neoccRes.status})`);
  }

  const rawText = await neoccRes.text();
  const parsedEntries: Array<{ des: string; diamM: number; closeDate: string; velKmS: number }> = [];
  for (const line of rawText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('Last ') || trimmed.startsWith('Object') || trimmed.startsWith('Num/') || trimmed.startsWith('AAAA')) {
      continue;
    }
    const cols = trimmed.split('|').map((c) => c.trim());
    if (cols.length < 8) continue;
    const rawDes = cols[0].replace(/\s+/g, ' ').trim();
    if (!rawDes) continue;
    const diamM = Number(cols[1]) || 30;
    const closeDate = cols[3].slice(0, 10) || '';
    const velKmS = Number(cols[7]) || 14;
    parsedEntries.push({ des: rawDes, diamM, closeDate, velKmS });
  }

  if (parsedEntries.length === 0) {
    return {
      objects: [],
      nextCursor: { offset: 0 },
      exhausted: true,
      cursorLabel: 'No NEO approaches returned',
    };
  }

  const startIdx = offset % parsedEntries.length;
  const batchSlice: typeof parsedEntries = [];
  for (let i = 0; i < Math.min(safeLimit, 5); i++) {
    batchSlice.push(parsedEntries[(startIdx + i) % parsedEntries.length]);
  }

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10);
  const output: CatalogObject[] = [];

  await Promise.allSettled(
    batchSlice.map(async (entry) => {
      // Convert compact NEOCC designation like 2008JL3 -> "2008 JL3" for Horizons DES= lookup
      const spaced = entry.des.replace(/^(\d{4})([A-Za-z].*)$/, '$1 $2');
      const cmd = /^\d+$/.test(entry.des) ? `${entry.des};` : `DES=${spaced};`;
      const hUrl = `https://ssd.jpl.nasa.gov/api/horizons.api?format=json&COMMAND=${encodeURIComponent(
        `'${cmd}'`
      )}&OBJ_DATA='NO'&MAKE_EPHEM='YES'&EPHEM_TYPE='ELEMENTS'&CENTER='500@10'&START_TIME='${today}'&STOP_TIME='${tomorrow}'&STEP_SIZE='1d'&OUT_UNITS='AU-D'`;

      const hRes = await fetch(hUrl, {
        headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (!hRes.ok) return;
      const hJson = (await hRes.json()) as { result?: string };
      if (!hJson.result) return;
      const orbit = parseHorizonsElements(hJson.result);
      if (!orbit) return;

      const radKm = Math.max(0.005, (entry.diamM / 1000) * 0.5);
      output.push({
        id: `neo-${slugify(entry.des)}`,
        name: spaced,
        category: 'minor_body',
        parentId: 'sol-sun',
        color: '#fbbf24',
        orbit,
        radiusValue: Number(radKm.toFixed(3)),
        radiusUnit: 'km',
        temperatureK: Math.round(278 / Math.sqrt(Math.max(orbit.semiMajorAxisAu, 0.25))),
        visualStyle: 'rocky',
        summary: `Near-Earth Asteroid (${spaced}, diameter ~${entry.diamM} m) tracked by ESA NEOCC (${entry.closeDate}, v_rel ${entry.velKmS.toFixed(1)} km/s). Live JPL Horizons epoch ${today}: a=${orbit.semiMajorAxisAu.toFixed(3)} AU, e=${orbit.eccentricity.toFixed(3)}.`,
        tags: ['neo', 'cneos', 'esa neocc', 'close approach', 'sol system'],
        provenance: 'ingested_api',
        source: 'ESA NEOCC / NASA JPL Horizons',
        ingestedAt: now,
      });
    })
  );

  const nextOffset = (startIdx + batchSlice.length) % parsedEntries.length;
  return {
    objects: output,
    nextCursor: { offset: nextOffset },
    exhausted: nextOffset === 0,
    cursorLabel: `NEOCC/Horizons ${nextOffset}/${parsedEntries.length}`,
  };
}

/**
 * 5. NASA JPL Horizons Ephemeris API — Fetches live current-epoch osculating orbital elements
 * for Sol System planets, moons, and key dwarf planets/comets, plus fills missing dwarf planets
 * like Ceres & Vesta if absent.
 */
const HORIZONS_BODIES: Array<{
  solId: string;
  command: string;
  center: string;
  name: string;
  category: CatalogCategory;
  parentId: string;
  color: string;
  radiusKm?: number;
  visualStyle?: CatalogObject['visualStyle'];
  summary?: string;
}> = [
  { solId: 'sol-mercury', command: '199', center: '500@10', name: 'Mercury', category: 'planet', parentId: 'sol-sun', color: '#a8a29e' },
  { solId: 'sol-venus', command: '299', center: '500@10', name: 'Venus', category: 'planet', parentId: 'sol-sun', color: '#f5d08a' },
  { solId: 'sol-earth', command: '399', center: '500@10', name: 'Earth', category: 'planet', parentId: 'sol-sun', color: '#38bdf8' },
  { solId: 'sol-mars', command: '499', center: '500@10', name: 'Mars', category: 'planet', parentId: 'sol-sun', color: '#ea580c' },
  { solId: 'sol-jupiter', command: '599', center: '500@10', name: 'Jupiter', category: 'planet', parentId: 'sol-sun', color: '#fb923c' },
  { solId: 'sol-saturn', command: '699', center: '500@10', name: 'Saturn', category: 'planet', parentId: 'sol-sun', color: '#fcd34d' },
  { solId: 'sol-uranus', command: '799', center: '500@10', name: 'Uranus', category: 'planet', parentId: 'sol-sun', color: '#67e8f9' },
  { solId: 'sol-neptune', command: '899', center: '500@10', name: 'Neptune', category: 'planet', parentId: 'sol-sun', color: '#3b82f6' },
  { solId: 'sol-pluto', command: '999', center: '500@10', name: 'Pluto', category: 'dwarf_planet', parentId: 'sol-sun', color: '#d6bcfa' },
  { solId: 'sol-ceres', command: '1;', center: '500@10', name: '1 Ceres', category: 'dwarf_planet', parentId: 'sol-sun', color: '#94a3b8', radiusKm: 469.7, visualStyle: 'rocky', summary: 'Largest object and sole dwarf planet in the main asteroid belt between Mars and Jupiter, containing ~1/3 of the belt’s total mass.' },
  { solId: 'sol-vesta', command: '4;', center: '500@10', name: '4 Vesta', category: 'minor_body', parentId: 'sol-sun', color: '#cbd5e1', radiusKm: 262.7, visualStyle: 'rocky', summary: 'Second-most-massive asteroid-belt body with a differentiated iron core, giant Rheasilvia impact basin, and visited by NASA’s Dawn spacecraft.' },
  { solId: 'sol-eris', command: '136199;', center: '500@10', name: '136199 Eris', category: 'dwarf_planet', parentId: 'sol-sun', color: '#e2e8f0', radiusKm: 1163, visualStyle: 'icy', summary: 'Most massive known scattered-disk dwarf planet in the Solar System, whose discovery in 2005 prompted the IAU formal definition of a planet.' },
  { solId: 'sol-halley', command: '1P', center: '500@10', name: '1P/Halley', category: 'minor_body', parentId: 'sol-sun', color: '#7dd3fc', radiusKm: 5.5, visualStyle: 'icy', summary: 'Archetypal short-period retrograde comet returning to the inner Solar System every ~75–76 years; ingested live from JPL Horizons.' },
];

export interface HorizonsCursor {
  index: number;
}

export interface HorizonsPatchItem {
  id: string;
  orbit: OrbitalElements;
  epochIso: string;
  missingCandidate?: CatalogObject;
}

function parseHorizonsElements(resultText: string): OrbitalElements | null {
  const soe = resultText.match(/\$\$SOE([\s\S]*?)\$\$EOE/);
  if (!soe) return null;
  const block = soe[1];
  const grab = (key: string) => {
    const m = block.match(new RegExp(`\\b${key}\\s*=\\s*([+-]?\\d+\\.\\d+(?:[Ee][+-]?\\d+)?)`));
    return m ? Number(m[1]) : NaN;
  };
  const ec = grab('EC');
  const a = grab('A');
  const inc = grab('IN');
  const om = grab('OM');
  const w = grab('W');
  const maDeg = grab('MA');
  const prDays = grab('PR');

  if (!Number.isFinite(a) || !Number.isFinite(ec) || a <= 0) return null;
  return {
    semiMajorAxisAu: Number(a.toFixed(6)),
    eccentricity: Math.max(0, Math.min(0.98, Number(ec.toFixed(6)))),
    periodYears: Number(((Number.isFinite(prDays) && prDays > 0 ? prDays : Math.sqrt(a ** 3) * 365.25) / 365.25).toFixed(6)),
    inclinationDeg: Number((Number.isFinite(inc) ? inc : 0).toFixed(4)),
    ascendingNodeDeg: Number((Number.isFinite(om) ? om : 0).toFixed(4)),
    argPeriapsisDeg: Number((Number.isFinite(w) ? w : 0).toFixed(4)),
    meanAnomalyRad: Number((((Number.isFinite(maDeg) ? maDeg : 0) * Math.PI) / 180).toFixed(6)),
  };
}

export async function fetchJplHorizonsSolPage(
  batchSize = 4,
  cursor: HorizonsCursor = { index: 0 }
): Promise<{
  patches: HorizonsPatchItem[];
  nextCursor: HorizonsCursor;
  cursorLabel: string;
}> {
  const safeBatch = Math.min(Math.max(Math.floor(batchSize), 1), 6);
  const startIdx = Math.max(0, cursor.index || 0) % HORIZONS_BODIES.length;
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400 * 1000).toISOString().slice(0, 10);

  const selected: typeof HORIZONS_BODIES = [];
  for (let i = 0; i < safeBatch; i++) {
    selected.push(HORIZONS_BODIES[(startIdx + i) % HORIZONS_BODIES.length]);
  }

  const patches: HorizonsPatchItem[] = [];
  const now = new Date().toISOString();

  await Promise.allSettled(
    selected.map(async (b) => {
      const url = `https://ssd.jpl.nasa.gov/api/horizons.api?format=json&COMMAND=${encodeURIComponent(
        `'${b.command}'`
      )}&OBJ_DATA='NO'&MAKE_EPHEM='YES'&EPHEM_TYPE='ELEMENTS'&CENTER=${encodeURIComponent(
        `'${b.center}'`
      )}&START_TIME='${today}'&STOP_TIME='${tomorrow}'&STEP_SIZE='1d'&OUT_UNITS='AU-D'`;

      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) return;
      const json = (await res.json()) as { result?: string };
      if (!json.result) return;
      const orbit = parseHorizonsElements(json.result);
      if (!orbit) return;

      const missingCandidate: CatalogObject | undefined = b.summary
        ? {
            id: b.solId,
            name: b.name,
            category: b.category,
            parentId: b.parentId,
            color: b.color,
            orbit,
            radiusValue: b.radiusKm,
            radiusUnit: b.radiusKm ? 'km' : undefined,
            temperatureK: Math.round(278 / Math.sqrt(Math.max(orbit.semiMajorAxisAu, 0.25))),
            visualStyle: b.visualStyle || 'rocky',
            summary: b.summary,
            tags: ['sol system', 'jpl horizons', b.category.replace(/_/g, ' '), 'live ephemeris'],
            provenance: 'ingested_api',
            source: 'NASA JPL Horizons Ephemeris API',
            ingestedAt: now,
          }
        : undefined;

      patches.push({
        id: b.solId,
        orbit,
        epochIso: today,
        missingCandidate,
      });
    })
  );

  const nextIndex = (startIdx + safeBatch) % HORIZONS_BODIES.length;
  return {
    patches,
    nextCursor: { index: nextIndex },
    cursorLabel: `${selected.map((s) => s.name).join(', ')} (${today})`,
  };
}

/**
 * 6. CDS SIMBAD TAP Service (Harvard CfA mirror) — Keyset-paginated by nbref descending.
 * Progressively pulls black holes, quasars, AGN, H-II nebulae, planetary nebulae, SNRs,
 * pulsars, molecular clouds, globular clusters, open clusters, and galaxies.
 */
export interface SimbadCursor {
  maxNbref: number;
}

export async function fetchSimbadExoticPage(
  limit = 14,
  cursor: SimbadCursor = { maxNbref: 1000000 }
): Promise<PaginatedCatalogResult<SimbadCursor>> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 3), 25);
  const maxNbref = Number.isFinite(cursor.maxNbref) ? cursor.maxNbref : 1000000;

  const adql = [
    `SELECT TOP ${safeLimit} main_id, otype, otype_txt, ra, dec, plx_value, rvz_redshift, sp_type, nbref`,
    `FROM basic`,
    `WHERE otype IN ('BH', 'QSO', 'AGN', 'HII', 'PN', 'GNe', 'SNR', 'PSR', 'MoC', 'GlC', 'OpC', 'G', 'ClG')`,
    `AND nbref < ${Math.max(1, Math.floor(maxNbref))}`,
    `AND ra IS NOT NULL AND dec IS NOT NULL`,
    `AND (plx_value > 0.03 OR (rvz_redshift > 0.005 AND rvz_redshift < 6.5))`,
    `ORDER BY nbref DESC`,
  ].join(' ');

  const body = new URLSearchParams({
    request: 'doQuery',
    lang: 'ADQL',
    format: 'json',
    query: adql,
  });

  const res = await fetch('https://simbad.harvard.edu/simbad/sim-tap/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': 'Lighthouse-Observatory/1.0',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(14000),
  });

  if (!res.ok) {
    throw new Error(`SIMBAD TAP service returned HTTP ${res.status}`);
  }

  const payload = (await res.json()) as { data?: Array<Array<string | number | null>> };
  const rows = payload.data || [];
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      objects: [],
      nextCursor: { maxNbref: 1000000 },
      exhausted: true,
      cursorLabel: 'SIMBAD cycle complete (reset)',
    };
  }

  const now = new Date().toISOString();
  const output: CatalogObject[] = [];
  const seen = new Set<string>();
  let minNbrefSeen = maxNbref;

  for (const row of rows) {
    const rawName = String(row[0] || '').replace(/\s+/g, ' ').trim();
    const otype = String(row[1] || '').trim();
    const otypeTxt = String(row[2] || otype).trim();
    const raDeg = Number(row[3]);
    const decDeg = Number(row[4]);
    const plxMas = row[5] !== null ? Number(row[5]) : NaN;
    const zVal = row[6] !== null ? Number(row[6]) : NaN;
    const spType = row[7] ? String(row[7]).trim() : undefined;
    const nbref = row[8] !== null ? Number(row[8]) : NaN;

    if (Number.isFinite(nbref) && nbref < minNbrefSeen) minNbrefSeen = nbref;
    if (!rawName || !Number.isFinite(raDeg) || !Number.isFinite(decDeg)) continue;

    let category: CatalogCategory = 'nebula';
    let visualStyle: CatalogObject['visualStyle'] = 'nebula';
    let color = '#fb7185';
    let secondaryColor = '#38bdf8';
    let prefix = 'neb';
    let hasJet = false;
    let defaultDistLy = 3200;
    let defaultRadiusLy = 12;

    if (otype === 'BH') {
      category = 'black_hole';
      visualStyle = 'black_hole';
      color = '#ff8c42';
      secondaryColor = '#fff0d4';
      prefix = 'bh';
      defaultDistLy = 8500;
      defaultRadiusLy = 0.002;
    } else if (otype === 'QSO' || otype === 'AGN') {
      category = 'quasar';
      visualStyle = 'quasar';
      color = '#7dd3fc';
      secondaryColor = '#c084fc';
      prefix = 'qso';
      hasJet = true;
      defaultDistLy = 1.8e9;
      defaultRadiusLy = 6500;
    } else if (otype === 'SNR') {
      category = 'supernova_remnant';
      visualStyle = 'snr';
      color = '#38bdf8';
      secondaryColor = '#fb7185';
      prefix = 'snr';
      defaultDistLy = 6500;
      defaultRadiusLy = 18;
    } else if (otype === 'PSR') {
      category = 'pulsar';
      visualStyle = 'pulsar';
      color = '#38bdf8';
      secondaryColor = '#818cf8';
      prefix = 'psr';
      hasJet = true;
      defaultDistLy = 3800;
      defaultRadiusLy = 1.5;
    } else if (otype === 'MoC') {
      category = 'gas_field';
      visualStyle = 'gas_cloud';
      color = '#d97706';
      secondaryColor = '#431407';
      prefix = 'gas';
      defaultDistLy = 2400;
      defaultRadiusLy = 45;
    } else if (otype === 'GlC' || otype === 'OpC') {
      category = 'deep_sky';
      visualStyle = 'star';
      color = otype === 'GlC' ? '#fde68a' : '#93c5fd';
      prefix = 'clu';
      defaultDistLy = otype === 'GlC' ? 24000 : 2800;
      defaultRadiusLy = 35;
    } else if (otype === 'G' || otype === 'ClG') {
      category = 'extragalactic';
      visualStyle = 'galaxy';
      color = otype === 'ClG' ? '#f59e0b' : '#c4b5fd';
      prefix = 'gal';
      defaultDistLy = 8.5e7;
      defaultRadiusLy = 55000;
    } else {
      category = 'nebula';
      visualStyle = 'nebula';
      color = otype === 'PN' ? '#2dd4bf' : '#f43f5e';
      secondaryColor = otype === 'PN' ? '#fb923c' : '#38bdf8';
      prefix = 'neb';
      defaultDistLy = otype === 'PN' ? 2100 : 4800;
      defaultRadiusLy = otype === 'PN' ? 1.8 : 24;
    }

    let distanceLy = defaultDistLy;
    if (
      Number.isFinite(zVal) &&
      zVal > 0.002 &&
      (category === 'quasar' || category === 'black_hole' || category === 'extragalactic')
    ) {
      distanceLy = comovingDistanceLyFromRedshift(zVal);
    } else if (Number.isFinite(plxMas) && plxMas > 0.03) {
      distanceLy = Number(((1000 / plxMas) * PARSEC_TO_LY).toFixed(1));
    }

    const id = `${prefix}-simbad-${slugify(rawName)}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const raHours = Number((((raDeg / 15) % 24) + 24) % 24);
    const redshift = Number.isFinite(zVal) && zVal > 0 ? Number(zVal.toFixed(4)) : undefined;

    output.push({
      id,
      name: rawName,
      category,
      color,
      secondaryColor,
      spectralClass: spType,
      coords: { raHours, decDeg, distanceLy },
      radiusValue: defaultRadiusLy,
      radiusUnit: 'ly',
      redshift,
      hasJet,
      visualStyle,
      summary: `SIMBAD cataloged ${otypeTxt} (${otype}) at RA ${raHours.toFixed(2)}h, Dec ${decDeg.toFixed(2)}°${
        redshift ? `, redshift z = ${redshift}` : ''
      }${Number.isFinite(plxMas) && plxMas > 0 ? `, parallax ${plxMas.toFixed(2)} mas` : ''}. Ingested live from CDS SIMBAD TAP.`,
      tags: ['simbad tap', otype.toLowerCase(), category.replace(/_/g, ' '), 'observed'],
      provenance: 'ingested_api',
      source: 'CDS SIMBAD Astronomical Database (TAP)',
      ingestedAt: now,
    });
  }

  return {
    objects: output,
    nextCursor: { maxNbref: Math.max(1, minNbrefSeen) },
    exhausted: rows.length < safeLimit,
    cursorLabel: `nbref < ${minNbrefSeen}`,
  };
}

export async function fetchSimbadExoticCatalog(limit = 14): Promise<CatalogObject[]> {
  const page = await fetchSimbadExoticPage(limit, { maxNbref: 1000000 });
  return page.objects;
}

/**
 * 7. Direct SDSS DR18 SkyServer SQL Survey — Keyset-paginated by specObjID for BOTH
 * spectroscopic Quasars (QSO) and Galaxies (GALAXY), with fallback to GAVO/SIMBAD.
 */
export interface SdssDr18Cursor {
  lastSpecObjId: string;
  mode: 'QSO' | 'GALAXY';
}

export async function fetchSdssDr18Page(
  limit = 12,
  cursor: SdssDr18Cursor = { lastSpecObjId: '0', mode: 'QSO' }
): Promise<PaginatedCatalogResult<SdssDr18Cursor>> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 2), 25);
  const mode = cursor.mode === 'GALAXY' ? 'GALAXY' : 'QSO';
  const lastId = /^\d+$/.test(String(cursor.lastSpecObjId || '0')) ? String(cursor.lastSpecObjId) : '0';

  const zClause = mode === 'QSO' ? 'z > 0.25 AND z < 5.0' : 'z > 0.015 AND z < 0.85';
  const sql = `SELECT TOP ${safeLimit} specObjID, ra, dec, z, zErr, class, subClass FROM SpecObj WHERE class = '${mode}' AND zWarning = 0 AND ${zClause} AND specObjID > ${lastId} ORDER BY specObjID ASC`;

  const url = `https://skyserver.sdss.org/dr18/SkyServerWS/SearchTools/SqlSearch?cmd=${encodeURIComponent(
    sql
  )}&format=json`;

  const rows: Array<{ idStr: string; ra: number; dec: number; z: number; subClass?: string }> = [];

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
      signal: AbortSignal.timeout(5500),
    });
    if (res.ok) {
      const payload = (await res.json()) as Array<{
        Rows?: Array<{
          specObjID?: string | number;
          ra?: number;
          dec?: number;
          z?: number;
          subClass?: string;
        }>;
      }>;
      const rawRows = payload?.[0]?.Rows || [];
      for (const r of rawRows) {
        const idStr = String(r.specObjID || '').trim();
        const ra = Number(r.ra);
        const dec = Number(r.dec);
        const z = Number(r.z);
        if (idStr && Number.isFinite(ra) && Number.isFinite(dec) && Number.isFinite(z) && z > 0) {
          rows.push({
            idStr,
            ra,
            dec,
            z,
            subClass: r.subClass ? String(r.subClass).trim() : undefined,
          });
        }
      }
    }
  } catch {
    // Fallback below if DR18 SkyServer is briefly throttled
  }

  if (rows.length === 0) {
    const simbadWhere =
      mode === 'GALAXY'
        ? `otype IN ('G', 'ClG', 'AGN') AND rvz_redshift > 0.015 AND rvz_redshift < 0.85`
        : `otype = 'QSO' AND rvz_redshift > 0.3 AND rvz_redshift < 5.5`;
    const fallbackParams = new URLSearchParams({
      request: 'doQuery',
      lang: 'ADQL',
      format: 'json',
      query: `SELECT TOP ${safeLimit} main_id, ra, dec, rvz_redshift FROM basic WHERE ${simbadWhere} AND ra IS NOT NULL AND dec IS NOT NULL ORDER BY nbref DESC`,
    });
    const res = await fetch('https://simbad.harvard.edu/simbad/sim-tap/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': 'Lighthouse-Observatory/1.0',
      },
      body: fallbackParams.toString(),
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) {
      const payload = (await res.json()) as { data?: Array<Array<string | number | null>> };
      for (const r of payload.data || []) {
        const idStr = String(r[0] || '').replace(/\s+/g, ' ').trim();
        const ra = Number(r[1]);
        const dec = Number(r[2]);
        const z = Number(r[3]);
        if (idStr && Number.isFinite(ra) && Number.isFinite(dec) && Number.isFinite(z) && z > 0) {
          rows.push({ idStr, ra, dec, z });
        }
      }
    }
  }

  const now = new Date().toISOString();
  const output: CatalogObject[] = [];
  let maxSpecId = lastId;

  for (const r of rows) {
    if (/^\d+$/.test(r.idStr)) maxSpecId = r.idStr;
    const raHours = Number((((r.ra / 15) % 24) + 24) % 24);
    const distanceLy = comovingDistanceLyFromRedshift(r.z);
    const isSdssNumeric = /^\d+$/.test(r.idStr);
    const isGalaxy = mode === 'GALAXY';
    const shortId = isSdssNumeric ? r.idStr.slice(-8) : r.idStr;
    const displayName = isSdssNumeric ? (isGalaxy ? `SDSS Gal ${shortId}` : `SDSS QSO ${shortId}`) : r.idStr;
    const isHighZ = r.z > 2.0;

    output.push({
      id: `${isGalaxy ? 'gal' : 'qso'}-sdss-${slugify(r.idStr)}`,
      name: displayName,
      category: isGalaxy ? 'extragalactic' : 'quasar',
      color: isGalaxy ? '#c4b5fd' : isHighZ ? '#f59e0b' : '#7dd3fc',
      secondaryColor: isGalaxy ? '#38bdf8' : isHighZ ? '#ec4899' : '#a855f7',
      coords: { raHours, decDeg: r.dec, distanceLy },
      massValue: isGalaxy ? Math.round((2 + r.z * 6) * 1e11) : Math.round((0.8 + r.z * 1.4) * 1e9),
      massUnit: 'M_sun',
      radiusValue: isGalaxy ? 48000 : 5500,
      radiusUnit: 'ly',
      redshift: Number(r.z.toFixed(4)),
      hasJet: !isGalaxy,
      visualStyle: isGalaxy ? 'galaxy' : 'quasar',
      summary: isGalaxy
        ? `SDSS DR18 spectroscopic galaxy (${displayName}${
            r.subClass ? `, ${r.subClass}` : ''
          }) at redshift z = ${r.z.toFixed(4)} (comoving distance ≈ ${(distanceLy / 1e9).toFixed(2)} Gly).`
        : `SDSS DR18 spectroscopically confirmed quasar (${displayName}) at redshift z = ${r.z.toFixed(4)} (comoving distance ≈ ${(
            distanceLy / 1e9
          ).toFixed(2)} Gly), powered by an accreting supermassive black hole.`,
      tags: isGalaxy
        ? ['sdss dr18', 'galaxy', 'extragalactic', 'spectroscopic']
        : ['sdss dr18', 'quasar', 'agn', isHighZ ? 'high redshift' : 'active galactic nucleus'],
      provenance: 'ingested_api',
      source: isSdssNumeric ? 'SDSS DR18 SkyServer (SpecObj)' : 'CDS SIMBAD Quasar Catalog (TAP)',
      ingestedAt: now,
    });
  }

  // Alternate QSO <-> GALAXY on consecutive cycles while advancing specObjID
  const nextMode: 'QSO' | 'GALAXY' = mode === 'QSO' ? 'GALAXY' : 'QSO';
  const nextId = mode === 'GALAXY' ? maxSpecId : lastId;

  return {
    objects: output,
    nextCursor: { lastSpecObjId: rows.length > 0 ? nextId : '0', mode: nextMode },
    exhausted: rows.length === 0,
    cursorLabel: `${mode} > ${lastId.slice(-8)}`,
  };
}

export async function fetchSdssQuasarsCatalog(limit = 10): Promise<CatalogObject[]> {
  const page = await fetchSdssDr18Page(limit, { lastSpecObjId: '0', mode: 'QSO' });
  return page.objects;
}

/**
 * 8. GAVO OpenNGC TAP Service — Keyset-paginated descending by angular major axis (maj_ax_deg)
 * covering nebulae, dark molecular clouds, SNRs, star clusters, galaxies, and galaxy clusters.
 */
export interface OpenNgcCursor {
  maxMajAxDeg: number;
}

export async function fetchOpenNgcDeepSkyPage(
  limit = 14,
  cursor: OpenNgcCursor = { maxMajAxDeg: 90 }
): Promise<PaginatedCatalogResult<OpenNgcCursor>> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 3), 30);
  const maxMaj = Number.isFinite(cursor.maxMajAxDeg) ? cursor.maxMajAxDeg : 90;

  const adql = [
    `SELECT TOP ${safeLimit} name, obj_type, raj2000, dej2000, maj_ax_deg, comname, mag_b, mag_v, rv, z, hubble_type`,
    `FROM openngc.data`,
    `WHERE obj_type IN ('HII', 'PN', 'SNR', 'Neb', 'EmN', 'RfN', 'DrkN', 'G', 'ClG', 'GGroup', 'OCl', 'GCl')`,
    `AND maj_ax_deg < ${maxMaj.toFixed(5)}`,
    `AND raj2000 IS NOT NULL AND dej2000 IS NOT NULL AND maj_ax_deg IS NOT NULL`,
    `ORDER BY maj_ax_deg DESC`,
  ].join(' ');

  const params = new URLSearchParams({
    request: 'doQuery',
    lang: 'ADQL',
    format: 'json',
    query: adql,
  });

  const res = await fetch('https://dc.g-vo.org/tap/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': 'Lighthouse-Observatory/1.0',
    },
    body: params.toString(),
    signal: AbortSignal.timeout(13000),
  });

  if (!res.ok) {
    throw new Error(`OpenNGC TAP returned HTTP ${res.status}`);
  }

  const payload = (await res.json()) as { data?: Array<Array<string | number | null>> };
  const rows = payload?.data || [];
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      objects: [],
      nextCursor: { maxMajAxDeg: 90 },
      exhausted: true,
      cursorLabel: 'OpenNGC full catalog scanned (reset)',
    };
  }

  const now = new Date().toISOString();
  const output: CatalogObject[] = [];
  let minMajSeen = maxMaj;

  for (const row of rows) {
    const ngcCode = String(row[0] || '').trim();
    const objType = String(row[1] || 'Neb').trim();
    const raDeg = Number(row[2]);
    const decDeg = Number(row[3]);
    const majAxDeg = Number(row[4]) || 0.25;
    const commonRaw = row[5] ? String(row[5]).split(',')[0].trim() : '';
    const magB = row[6] !== null ? Number(row[6]) : NaN;
    const magV = row[7] !== null ? Number(row[7]) : NaN;
    const rvKmS = row[8] !== null ? Number(row[8]) : NaN;
    const zVal = row[9] !== null ? Number(row[9]) : NaN;
    const hubbleType = row[10] ? String(row[10]).trim() : '';
    const appMag = Number.isFinite(magV) ? magV : magB;

    if (majAxDeg < minMajSeen) minMajSeen = majAxDeg;
    if (!ngcCode || !Number.isFinite(raDeg) || !Number.isFinite(decDeg)) continue;

    const displayName = commonRaw ? `${commonRaw} (${ngcCode})` : ngcCode;
    const isSnr = objType === 'SNR';
    const isDark = objType === 'DrkN';
    const isPn = objType === 'PN';
    const isGalaxy = objType === 'G' || objType === 'ClG' || objType === 'GGroup';
    const isCluster = objType === 'OCl' || objType === 'GCl';

    let category: CatalogCategory = 'nebula';
    let visualStyle: CatalogObject['visualStyle'] = 'nebula';
    let distanceLy = 4200;
    let color = '#f43f5e';
    let secondaryColor = '#60a5fa';
    let prefix = 'neb';

    if (isSnr) {
      category = 'supernova_remnant';
      visualStyle = 'snr';
      distanceLy = 5400;
      color = '#38bdf8';
      secondaryColor = '#f97316';
      prefix = 'snr';
    } else if (isDark) {
      category = 'gas_field';
      visualStyle = 'gas_cloud';
      distanceLy = 1900;
      color = '#d97706';
      secondaryColor = '#78350f';
      prefix = 'gas';
    } else if (isPn) {
      category = 'nebula';
      visualStyle = 'nebula';
      distanceLy = 2600;
      color = '#2dd4bf';
      secondaryColor = '#fb923c';
      prefix = 'neb';
    } else if (isGalaxy) {
      category = 'extragalactic';
      visualStyle = 'galaxy';
      if (Number.isFinite(zVal) && zVal > 0.0005) {
        distanceLy = comovingDistanceLyFromRedshift(zVal);
      } else if (Number.isFinite(rvKmS) && rvKmS > 150) {
        distanceLy = Math.round((rvKmS / 70) * 3.26156e6);
      } else {
        distanceLy = Math.round(Math.max(2.2e6, Math.min(4.5e8, 1.8e7 / Math.max(majAxDeg, 0.03))));
      }
      color = objType === 'ClG' ? '#f59e0b' : '#a78bfa';
      secondaryColor = '#38bdf8';
      prefix = 'gal';
    } else if (isCluster) {
      category = 'deep_sky';
      visualStyle = 'star';
      distanceLy = objType === 'GCl' ? 22000 : 3100;
      color = objType === 'GCl' ? '#fde68a' : '#7dd3fc';
      prefix = 'clu';
    }

    const estRadiusLy = isGalaxy
      ? Math.round(Math.max(12000, Math.min(180000, majAxDeg * (Math.PI / 180) * distanceLy * 0.5)))
      : Number(Math.max(1.2, Math.min(180, majAxDeg * (Math.PI / 180) * distanceLy * 0.5)).toFixed(1));
    const raHours = Number((((raDeg / 15) % 24) + 24) % 24);
    const majAxArcmin = majAxDeg * 60;

    output.push({
      id: `${prefix}-ongc-${slugify(ngcCode)}`,
      name: displayName,
      category,
      color,
      secondaryColor,
      coords: { raHours, decDeg, distanceLy },
      radiusValue: estRadiusLy,
      radiusUnit: 'ly',
      apparentMag: Number.isFinite(appMag) ? Number(appMag.toFixed(2)) : undefined,
      radialVelKmS: Number.isFinite(rvKmS) ? Number(rvKmS.toFixed(1)) : undefined,
      redshift: Number.isFinite(zVal) && zVal > 0 ? Number(zVal.toFixed(5)) : undefined,
      visualStyle,
      summary: `OpenNGC deep-sky ${objType}${hubbleType ? ` (${hubbleType})` : ''} region (${ngcCode}) spanning ~${majAxArcmin.toFixed(
        1
      )} arcmin at RA ${raHours.toFixed(2)}h, Dec ${decDeg.toFixed(2)}°. Ingested live from GAVO OpenNGC TAP.`,
      tags: ['openngc', ngcCode.toLowerCase(), objType.toLowerCase(), category.replace(/_/g, ' ')],
      provenance: 'ingested_api',
      source: 'GAVO OpenNGC Catalog (TAP)',
      ingestedAt: now,
    });
  }

  return {
    objects: output,
    nextCursor: { maxMajAxDeg: Math.max(0.005, minMajSeen - 1e-5) },
    exhausted: rows.length < safeLimit,
    cursorLabel: `ang_size < ${(minMajSeen * 60).toFixed(1)}'`,
  };
}

export async function fetchOpenNgcNebulaeCatalog(limit = 12): Promise<CatalogObject[]> {
  const page = await fetchOpenNgcDeepSkyPage(limit, { maxMajAxDeg: 90 });
  return page.objects;
}

/**
 * 9. Wikidata Astronomical OpenData (SPARQL) — Sol System planets, dwarf planets, moons & asteroids.
 */
const SOL_ID_TO_WIKIDATA_QID: Record<string, string> = {
  'sol-sun': 'Q525',
  'sol-mercury': 'Q308',
  'sol-venus': 'Q313',
  'sol-earth': 'Q2',
  'sol-moon': 'Q405',
  'sol-mars': 'Q111',
  'sol-jupiter': 'Q319',
  'sol-io': 'Q3123',
  'sol-europa': 'Q3143',
  'sol-ganymede': 'Q3169',
  'sol-callisto': 'Q3134',
  'sol-saturn': 'Q193',
  'sol-titan': 'Q2565',
  'sol-enceladus': 'Q3303',
  'sol-uranus': 'Q324',
  'sol-neptune': 'Q332',
  'sol-triton': 'Q3359',
  'sol-pluto': 'Q339',
  'sol-charon': 'Q6604',
  'sol-ceres': 'Q596',
  'sol-vesta': 'Q3030',
  'sol-eris': 'Q611',
};

const WIKIDATA_QID_TO_SOL_ID: Record<string, string> = Object.fromEntries(
  Object.entries(SOL_ID_TO_WIKIDATA_QID).map(([solId, qid]) => [qid, solId])
);

export interface SolBodyEnrichmentPatch {
  id: string;
  gravityMs2?: number;
  densityGcm3?: number;
  escapeVelocityKmS?: number;
  axialTiltDeg?: number;
  temperatureK?: number;
  discoveryYear?: number;
  source: string;
}

export async function fetchSolarSystemOpenDataEnrichment(): Promise<SolBodyEnrichmentPatch[]> {
  const qids = Object.values(SOL_ID_TO_WIKIDATA_QID)
    .map((q) => `wd:${q}`)
    .join(' ');
  const sparql = `SELECT ?item (SAMPLE(?grav) AS ?gravity) (SAMPLE(?dens) AS ?density) (SAMPLE(?tilt) AS ?axialTilt) (SAMPLE(?esc) AS ?escapeVel) (SAMPLE(?disc) AS ?discDate) WHERE {
    VALUES ?item { ${qids} }
    OPTIONAL { ?item wdt:P7015 ?grav. }
    OPTIONAL { ?item wdt:P2054 ?dens. }
    OPTIONAL { ?item wdt:P2361 ?tilt. }
    OPTIONAL { ?item wdt:P7016 ?esc. }
    OPTIONAL { ?item wdt:P575 ?disc. }
  } GROUP BY ?item`;

  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': 'Lighthouse-Observatory/1.0 (https://lighthouse.local; astronomy research)',
    },
    signal: AbortSignal.timeout(11000),
  });

  if (!res.ok) {
    throw new Error(`Wikidata Planetary OpenData returned HTTP ${res.status}`);
  }

  const payload = (await res.json()) as {
    results?: { bindings?: Array<Record<string, { value?: string }>> };
  };

  const bindings = payload.results?.bindings || [];
  const patches: SolBodyEnrichmentPatch[] = [];

  for (const row of bindings) {
    const uri = row.item?.value || '';
    const qid = uri.split('/').pop() || '';
    const targetId = WIKIDATA_QID_TO_SOL_ID[qid];
    if (!targetId) continue;

    const grav = row.gravity?.value ? Number(row.gravity.value) : NaN;
    const dens = row.density?.value ? Number(row.density.value) : NaN;
    const tilt = row.axialTilt?.value ? Number(row.axialTilt.value) : NaN;
    const esc = row.escapeVel?.value ? Number(row.escapeVel.value) : NaN;
    let discYear: number | undefined;
    if (row.discDate?.value) {
      const m = row.discDate.value.match(/^(\d{4})-/);
      if (m) discYear = Number(m[1]);
    }

    patches.push({
      id: targetId,
      gravityMs2: Number.isFinite(grav) && grav > 0 ? Number(grav.toFixed(2)) : undefined,
      densityGcm3: Number.isFinite(dens) && dens > 0 ? Number(dens.toFixed(2)) : undefined,
      escapeVelocityKmS: Number.isFinite(esc) && esc > 0 ? Number(esc.toFixed(2)) : undefined,
      axialTiltDeg: Number.isFinite(tilt) ? Number(tilt.toFixed(2)) : undefined,
      discoveryYear: discYear,
      source: 'Wikidata Astronomical OpenData (SPARQL)',
    });
  }

  return patches;
}

/**
 * 10. NOAA Space Weather Prediction Center (SWPC) — Live Solar X-ray flares & active sunspot regions.
 */
export async function fetchNoaaSolarWeather(): Promise<SolarWeatherSnapshot | null> {
  const [flareRes, regionsRes] = await Promise.allSettled([
    fetch('https://services.swpc.noaa.gov/json/goes/primary/xray-flares-latest.json', {
      headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
      signal: AbortSignal.timeout(7000),
    }),
    fetch('https://services.swpc.noaa.gov/json/solar_regions.json', {
      headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
      signal: AbortSignal.timeout(7000),
    }),
  ]);

  let latestFlareClass: string | undefined;
  let latestFlareTime: string | undefined;
  let activeRegionsCount: number | undefined;
  let maxSpotClass: string | undefined;
  let observedDate: string | undefined;

  if (flareRes.status === 'fulfilled' && flareRes.value.ok) {
    const flares = (await flareRes.value.json()) as Array<{
      current_class?: string;
      max_class?: string;
      time_tag?: string;
    }>;
    const f = flares?.[0];
    if (f) {
      latestFlareClass = String(f.max_class || f.current_class || '').trim() || undefined;
      latestFlareTime = f.time_tag ? String(f.time_tag).slice(0, 16).replace('T', ' ') + 'Z' : undefined;
    }
  }

  if (regionsRes.status === 'fulfilled' && regionsRes.value.ok) {
    const regs = (await regionsRes.value.json()) as Array<{
      observed_date?: string;
      spot_class?: string;
      area?: number;
    }>;
    if (Array.isArray(regs) && regs.length > 0) {
      observedDate = regs[0].observed_date;
      const latestDay = regs.filter((r) => r.observed_date === observedDate);
      activeRegionsCount = latestDay.length;
      const top = [...latestDay].sort((a, b) => (b.area || 0) - (a.area || 0))[0];
      if (top?.spot_class) maxSpotClass = String(top.spot_class);
    }
  }

  if (!latestFlareClass && activeRegionsCount === undefined) return null;
  return {
    latestFlareClass,
    latestFlareTime,
    activeRegionsCount,
    maxSpotClass,
    observedDate,
  };
}

/**
 * 11. NASA/IPAC Extragalactic Database (NED) ObjectLookup for galaxies, quasars, and AGN.
 */
async function fetchNedObjectLookup(
  name: string
): Promise<{ nedType?: string; redshift?: number; nedVelocityKmS?: number } | null> {
  const parenMatch = name.match(/\(([^)]+)\)/);
  const candidate = (parenMatch ? parenMatch[1] : name.replace(/\s*\([^)]*\)/g, '')).replace(/\*/g, '').trim();
  if (!candidate || candidate.length < 2) return null;

  const url = `https://ned.ipac.caltech.edu/srs/ObjectLookup?name=${encodeURIComponent(candidate)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    ResultCode?: number;
    Preferred?: {
      Name?: string;
      Type?: string;
      Redshift?: { Value?: number | null };
      Velocity?: { Value?: number | null };
    };
  };
  if (data.ResultCode !== 3 || !data.Preferred) return null;

  const z = data.Preferred.Redshift?.Value;
  const vel = data.Preferred.Velocity?.Value;
  return {
    nedType: data.Preferred.Type ? String(data.Preferred.Type).trim() : undefined,
    redshift: typeof z === 'number' && Number.isFinite(z) && z > 0 ? Number(z.toFixed(5)) : undefined,
    nedVelocityKmS: typeof vel === 'number' && Number.isFinite(vel) ? Math.round(vel) : undefined,
  };
}

/**
 * 12. Multi-Wavelength Sky Survey Cutouts via CDS Aladin HiPS2FITS + SDSS DR18 Optical Cutout.
 */
function buildSurveyCutouts(
  coords: { raHours: number; decDeg: number; distanceLy: number },
  category: CatalogCategory
): SurveyCutoutItem[] {
  const raDeg = ((coords.raHours * 15) % 360 + 360) % 360;
  const decDeg = Math.max(-89.9, Math.min(89.9, coords.decDeg));
  const fovDeg =
    category === 'nebula' || category === 'gas_field' || category === 'supernova_remnant'
      ? 0.65
      : category === 'extragalactic'
      ? 0.25
      : 0.12;

  const hipsBase = 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits';
  const cutouts: SurveyCutoutItem[] = [
    {
      survey: 'DSS2 Optical',
      band: 'Optical',
      imageUrl: `${hipsBase}?hips=CDS/P/DSS2/color&ra=${raDeg.toFixed(4)}&dec=${decDeg.toFixed(
        4
      )}&fov=${fovDeg}&width=240&height=240&format=jpg`,
      fovDeg,
      source: 'CDS Aladin HiPS2FITS',
    },
    {
      survey: 'AllWISE Infrared',
      band: 'Infrared',
      imageUrl: `${hipsBase}?hips=CDS/P/allWISE/color&ra=${raDeg.toFixed(4)}&dec=${decDeg.toFixed(
        4
      )}&fov=${fovDeg}&width=240&height=240&format=jpg`,
      fovDeg,
      source: 'CDS Aladin HiPS2FITS',
    },
    {
      survey: 'ROSAT X-Ray',
      band: 'X-Ray',
      imageUrl: `${hipsBase}?hips=CDS/P/RASS&ra=${raDeg.toFixed(4)}&dec=${decDeg.toFixed(
        4
      )}&fov=${Math.max(fovDeg * 2.5, 1.2)}&width=240&height=240&format=jpg`,
      fovDeg: Math.max(fovDeg * 2.5, 1.2),
      source: 'CDS Aladin HiPS2FITS',
    },
  ];

  if (decDeg > -35) {
    cutouts.push({
      survey: 'NVSS Radio',
      band: 'Radio',
      imageUrl: `${hipsBase}?hips=CDS/P/NVSS&ra=${raDeg.toFixed(4)}&dec=${decDeg.toFixed(
        4
      )}&fov=${Math.max(fovDeg, 0.35)}&width=240&height=240&format=jpg`,
      fovDeg: Math.max(fovDeg, 0.35),
      source: 'CDS Aladin HiPS2FITS',
    });
  }

  cutouts.push({
    survey: '2MASS Near-IR',
    band: 'Near-Infrared',
    imageUrl: `${hipsBase}?hips=CDS/P/2MASS/color&ra=${raDeg.toFixed(4)}&dec=${decDeg.toFixed(
      4
    )}&fov=${Math.max(fovDeg, 0.12)}&width=240&height=240&format=jpg`,
    fovDeg: Math.max(fovDeg, 0.12),
    source: 'CDS Aladin HiPS2FITS (2MASS)',
  });

  return cutouts;
}

function resolveWikipediaQuery(name: string, category: CatalogCategory): string {
  const lower = name.toLowerCase().trim();
  if (lower === 'sol') return 'Sun';
  if (lower === 'luna') return 'Moon';
  if (lower === 'm87*' || lower.startsWith('m87*')) return 'Messier 87';
  if (lower === 'sagittarius a*') return 'Sagittarius A*';
  if (lower.startsWith('horsehead molecular cloud')) return 'Horsehead Nebula';
  if (lower.startsWith('eagle nebula')) return 'Eagle Nebula';
  if (lower.startsWith('orion nebula')) return 'Orion Nebula';
  if (lower.startsWith('crab nebula')) return 'Crab Nebula';
  if (lower.startsWith('carina nebula')) return 'Carina Nebula';
  if (lower.startsWith('ring nebula')) return 'Ring Nebula';
  if (lower.startsWith('helix nebula')) return 'Helix Nebula';
  if (lower.startsWith('veil nebula')) return 'Veil Nebula';
  if (lower.startsWith('andromeda galaxy')) return 'Andromeda Galaxy';
  if (lower.startsWith('coma cluster')) return 'Coma Cluster';
  if (lower.startsWith('virgo supercluster')) return 'Virgo Supercluster';
  if (lower.startsWith('europa')) return 'Europa (moon)';
  if (lower.startsWith('io')) return 'Io (moon)';
  if (lower.startsWith('titan')) return 'Titan (moon)';
  if (lower.startsWith('ganymede')) return 'Ganymede (moon)';
  if (lower.startsWith('callisto')) return 'Callisto (moon)';
  if (lower.startsWith('charon')) return 'Charon (moon)';
  if (lower.startsWith('mercury')) return 'Mercury (planet)';
  if (lower === '1 ceres') return 'Ceres (dwarf planet)';
  if (lower === '4 vesta') return '4 Vesta';
  if (lower === '136199 eris') return 'Eris (dwarf planet)';
  if (lower === '1p/halley') return "Halley's Comet";
  if (category === 'moon') return `${name} (moon)`;
  if (category === 'planet' && ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'].includes(lower)) {
    return `${name} (planet)`;
  }
  return name.replace(/\s*\([^)]*\)\s*/g, '').trim() || name;
}

async function fetchWikipediaSummary(
  name: string,
  category: CatalogCategory
): Promise<{
  title: string;
  extract: string;
  pageUrl?: string;
  thumbnailUrl?: string;
} | null> {
  // Skip wasted Wikipedia lookups for raw Gaia DR3 / SDSS numeric IDs
  if (/^(Gaia DR3 |SDSS (QSO|Gal) )/i.test(name)) return null;

  const candidate = resolveWikipediaQuery(name, category);
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'Lighthouse-Observatory/1.0 (https://lighthouse.local; astronomy research)',
  };

  const fetchByTitle = async (title: string) => {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(7000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      type?: string;
      title?: string;
      extract?: string;
      content_urls?: { desktop?: { page?: string } };
      thumbnail?: { source?: string };
    };
    if (!data.extract || data.type === 'disambiguation') return null;
    return {
      title: data.title || title,
      extract: data.extract.slice(0, 1100),
      pageUrl: isSafeHttpsUrl(data.content_urls?.desktop?.page) ? data.content_urls!.desktop!.page : undefined,
      thumbnailUrl: isSafeHttpsUrl(data.thumbnail?.source) ? data.thumbnail!.source : undefined,
    };
  };

  const direct = await fetchByTitle(candidate);
  if (direct) return direct;

  const searchTerm = `${candidate} astronomy`;
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    searchTerm
  )}&format=json&srlimit=1`;
  const sRes = await fetch(searchUrl, { headers, signal: AbortSignal.timeout(6500) });
  if (!sRes.ok) return null;
  const sData = (await sRes.json()) as {
    query?: { search?: Array<{ title?: string }> };
  };
  const topTitle = sData.query?.search?.[0]?.title;
  if (!topTitle) return null;
  return fetchByTitle(topTitle);
}

async function fetchNasaMediaLibrary(name: string, category: CatalogCategory): Promise<DossierMediaItem[]> {
  if (/^(Gaia DR3 |SDSS (QSO|Gal) )/i.test(name)) return [];

  const cleanQuery = resolveWikipediaQuery(name, category)
    .replace(/\s*\((planet|moon|dwarf planet)\)$/i, '')
    .replace(/\*/g, '')
    .trim();
  const query = cleanQuery.length < 3 ? `${cleanQuery} space` : cleanQuery;
  const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=6`;

  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'Lighthouse-Observatory/1.0' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return [];

  const payload = (await res.json()) as {
    collection?: {
      items?: Array<{
        links?: Array<{ href?: string; rel?: string }>;
        data?: Array<{
          title?: string;
          center?: string;
          date_created?: string;
          description?: string;
        }>;
      }>;
    };
  };

  const items = payload.collection?.items || [];
  const media: DossierMediaItem[] = [];

  for (const item of items) {
    const thumb = item.links?.find((l) => l.rel === 'preview')?.href || item.links?.[0]?.href;
    const meta = item.data?.[0];
    if (!thumb || !meta?.title) continue;
    const httpsThumb = thumb.replace(/^http:\/\//i, 'https://');
    if (!isSafeHttpsUrl(httpsThumb)) continue;

    media.push({
      title: String(meta.title).slice(0, 120),
      thumbUrl: httpsThumb,
      credit: meta.center ? `NASA / ${String(meta.center)}` : 'NASA Image Library',
      dateCreated: meta.date_created ? String(meta.date_created).slice(0, 10) : undefined,
      description: meta.description ? String(meta.description).slice(0, 220) : undefined,
    });
    if (media.length >= 4) break;
  }

  return media;
}

async function fetchSingleSolOpenDataSpecs(
  id: string
): Promise<ObjectDossier['physicalSpecs'] | null> {
  const qid = SOL_ID_TO_WIKIDATA_QID[id];
  if (!qid) return null;

  const sparql = `SELECT (SAMPLE(?grav) AS ?gravity) (SAMPLE(?dens) AS ?density) (SAMPLE(?tilt) AS ?axialTilt) (SAMPLE(?esc) AS ?escapeVel) (SAMPLE(?disc) AS ?discDate) (SAMPLE(?discByLabel) AS ?discoveredBy) WHERE {
    BIND(wd:${qid} AS ?item)
    OPTIONAL { ?item wdt:P7015 ?grav. }
    OPTIONAL { ?item wdt:P2054 ?dens. }
    OPTIONAL { ?item wdt:P2361 ?tilt. }
    OPTIONAL { ?item wdt:P7016 ?esc. }
    OPTIONAL { ?item wdt:P575 ?disc. }
    OPTIONAL { ?item wdt:P61 ?discBy. ?discBy rdfs:label ?discByLabel. FILTER(LANG(?discByLabel) = "en") }
  }`;

  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': 'Lighthouse-Observatory/1.0 (https://lighthouse.local; astronomy research)',
    },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return null;

  const payload = (await res.json()) as {
    results?: { bindings?: Array<Record<string, { value?: string }>> };
  };
  const b = payload.results?.bindings?.[0];
  if (!b) return null;

  const grav = b.gravity?.value ? Number(b.gravity.value) : NaN;
  const dens = b.density?.value ? Number(b.density.value) : NaN;
  const tilt = b.axialTilt?.value ? Number(b.axialTilt.value) : NaN;
  const esc = b.escapeVel?.value ? Number(b.escapeVel.value) : NaN;

  const rawDisc = b.discDate?.value ? String(b.discDate.value) : '';
  const safeDiscDate = /^\d{4}-\d{2}-\d{2}/.test(rawDisc) ? rawDisc.slice(0, 10) : undefined;

  return {
    gravityMs2: Number.isFinite(grav) && grav > 0 ? Number(grav.toFixed(2)) : undefined,
    densityGcm3: Number.isFinite(dens) && dens > 0 ? Number(dens.toFixed(2)) : undefined,
    escapeVelocityKmS: Number.isFinite(esc) && esc > 0 ? Number(esc.toFixed(2)) : undefined,
    axialTiltDeg: Number.isFinite(tilt) ? Number(tilt.toFixed(2)) : undefined,
    discoveredBy: b.discoveredBy?.value ? String(b.discoveredBy.value).slice(0, 80) : undefined,
    discoveryDate: safeDiscDate,
  };
}

async function fetchSingleSimbadSpecs(name: string): Promise<ObjectDossier['physicalSpecs'] | null> {
  const parenMatch = name.match(/\(([^)]+)\)/);
  const lookupName = escapeAdqlString(
    parenMatch && /^(M\s?\d+|NGC\s?\d+|IC\s?\d+|PSR|Barnard|Abell)/i.test(parenMatch[1])
      ? parenMatch[1]
      : name.replace(/\s*\([^)]*\)/g, '')
  );
  if (!lookupName) return null;

  const adql = `SELECT TOP 1 b.main_id, b.otype_txt, b.sp_type, b.rvz_redshift FROM basic AS b JOIN ident AS i ON b.oid = i.oidref WHERE i.id = '${lookupName}'`;
  const params = new URLSearchParams({
    request: 'doQuery',
    lang: 'ADQL',
    format: 'json',
    query: adql,
  });

  const res = await fetch('https://simbad.harvard.edu/simbad/sim-tap/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': 'Lighthouse-Observatory/1.0',
    },
    body: params.toString(),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;

  const payload = (await res.json()) as { data?: Array<Array<string | number | null>> };
  const row = payload.data?.[0];
  if (!row) return null;

  const otypeTxt = row[1] ? String(row[1]).trim() : undefined;
  const spType = row[2] ? String(row[2]).trim() : undefined;
  const zVal = row[3] !== null && row[3] !== undefined ? Number(row[3]) : NaN;

  return {
    objectType: otypeTxt,
    spectralType: spType,
    redshift: Number.isFinite(zVal) && zVal > 0 ? Number(zVal.toFixed(5)) : undefined,
  };
}

const SOL_SYSTEM_CATEGORIES = new Set<CatalogCategory>([
  'star_solar',
  'planet',
  'dwarf_planet',
  'moon',
  'minor_body',
]);

const EXTRAGALACTIC_CATEGORIES = new Set<CatalogCategory>(['quasar', 'extragalactic', 'black_hole']);

/**
 * Live per-object observatory dossier aggregator.
 * Concurrently queries Wikipedia REST, NASA Image & Video Library, SIMBAD TAP / Wikidata SPARQL,
 * NASA/IPAC NED (for extragalactic targets), NOAA SWPC (for Sol), and generates CDS Aladin
 * Multi-Wavelength Sky Survey Cutouts (Optical DSS2, Infrared AllWISE, X-Ray ROSAT, Radio NVSS).
 */
export async function fetchLiveObjectDossier(params: {
  id: string;
  name: string;
  category: CatalogCategory;
  coords?: { raHours: number; decDeg: number; distanceLy: number };
}): Promise<ObjectDossier> {
  const { id, name, category, coords } = params;
  const isSolBody = SOL_SYSTEM_CATEGORIES.has(category);
  const isExtragalactic = EXTRAGALACTIC_CATEGORIES.has(category);
  const isSolStar = id === 'sol-sun' || category === 'star_solar';

  const [wikiRes, nasaRes, specsRes, nedRes, solarRes] = await Promise.allSettled([
    fetchWikipediaSummary(name, category),
    fetchNasaMediaLibrary(name, category),
    isSolBody ? fetchSingleSolOpenDataSpecs(id) : fetchSingleSimbadSpecs(name),
    isExtragalactic ? fetchNedObjectLookup(name) : Promise.resolve(null),
    isSolStar ? fetchNoaaSolarWeather() : Promise.resolve(null),
  ]);

  const sources: string[] = [];
  const wiki = wikiRes.status === 'fulfilled' ? wikiRes.value : null;
  const nasaImages = nasaRes.status === 'fulfilled' ? nasaRes.value : [];
  const baseSpecs = specsRes.status === 'fulfilled' ? specsRes.value : null;
  const ned = nedRes.status === 'fulfilled' ? nedRes.value : null;
  const solarWeather = solarRes.status === 'fulfilled' ? solarRes.value : null;

  const surveyCutouts = coords ? buildSurveyCutouts(coords, category) : undefined;

  const mergedSpecs: ObjectDossier['physicalSpecs'] | undefined =
    baseSpecs || ned
      ? {
          ...(baseSpecs || {}),
          nedType: ned?.nedType,
          nedVelocityKmS: ned?.nedVelocityKmS,
          redshift: baseSpecs?.redshift ?? ned?.redshift,
        }
      : undefined;

  if (wiki) sources.push('Wikipedia REST Summary');
  if (nasaImages.length > 0) sources.push('NASA Image & Video Library');
  if (baseSpecs && Object.values(baseSpecs).some((v) => v !== undefined)) {
    sources.push(isSolBody ? 'Wikidata Planetary OpenData' : 'CDS SIMBAD TAP');
  }
  if (ned && (ned.nedType || ned.redshift !== undefined)) {
    sources.push('NASA/IPAC NED');
  }
  if (solarWeather) {
    sources.push('NOAA SWPC Live Solar');
  }
  if (surveyCutouts && surveyCutouts.length > 0) {
    sources.push('CDS Aladin HiPS2FITS');
  }

  return {
    id,
    objectName: name,
    wikipediaTitle: wiki?.title,
    wikipediaUrl: wiki?.pageUrl,
    wikipediaExtract: wiki?.extract,
    thumbnailUrl: wiki?.thumbnailUrl || nasaImages[0]?.thumbUrl || surveyCutouts?.[0]?.imageUrl,
    nasaImages,
    surveyCutouts,
    solarWeather: solarWeather || undefined,
    physicalSpecs: mergedSpecs,
    sources,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Progressive single-body metadata gap-filler: fetches live dossier & derives missing fields
 * (gravity, density, escape velocity, tilt, spectral class, redshift) to patch into catalog.
 */
export async function enrichCatalogBodyMetadata(obj: CatalogObject): Promise<{
  patch: Partial<CatalogObject> & { id: string };
  dossier: ObjectDossier;
}> {
  const dossier = await fetchLiveObjectDossier({
    id: obj.id,
    name: obj.name,
    category: obj.category,
    coords: obj.coords,
  });

  const patch: Partial<CatalogObject> & { id: string } = { id: obj.id };
  const specs = dossier.physicalSpecs;
  if (specs) {
    if (obj.gravityMs2 === undefined && specs.gravityMs2 !== undefined) patch.gravityMs2 = specs.gravityMs2;
    if (obj.densityGcm3 === undefined && specs.densityGcm3 !== undefined) patch.densityGcm3 = specs.densityGcm3;
    if (obj.escapeVelocityKmS === undefined && specs.escapeVelocityKmS !== undefined) {
      patch.escapeVelocityKmS = specs.escapeVelocityKmS;
    }
    if (obj.axialTiltDeg === undefined && specs.axialTiltDeg !== undefined) patch.axialTiltDeg = specs.axialTiltDeg;
    if (obj.redshift === undefined && specs.redshift !== undefined) patch.redshift = specs.redshift;
    if (!obj.spectralClass && specs.spectralType) patch.spectralClass = specs.spectralType;
  }

  return { patch, dossier };
}
