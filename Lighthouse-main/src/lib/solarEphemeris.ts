const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface SubSolarPoint {
  lat: number;
  lng: number;
  declinationDeg: number;
  equationOfTimeMin: number;
  gmstDeg: number;
  /** Sun ECEF unit vector: x -> (0°N, 0°E), y -> (0°N, 90°E), z -> North Pole */
  ecef: [number, number, number];
}

function normalizeDeg180(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

function normalizeRadPi(rad: number): number {
  let r = (rad + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

/**
 * Computes the exact subsolar geographic latitude & longitude and ECEF direction
 * for any UTC Date (NOAA / Astronomical Almanac low-error solar ephemeris).
 */
export function computeSubSolarPoint(date: Date): SubSolarPoint {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;

  const meanLonDeg = ((280.46 + 0.9856474 * n) % 360 + 360) % 360;
  const meanAnomRad = (((357.528 + 0.9856003 * n) % 360 + 360) % 360) * DEG2RAD;

  const eclipticLonRad =
    (meanLonDeg + 1.915 * Math.sin(meanAnomRad) + 0.02 * Math.sin(2 * meanAnomRad)) * DEG2RAD;
  const obliquityRad = (23.439 - 0.0000004 * n) * DEG2RAD;

  const sinDecl = Math.sin(obliquityRad) * Math.sin(eclipticLonRad);
  const declRad = Math.asin(Math.max(-1, Math.min(1, sinDecl)));

  const y = Math.cos(obliquityRad) * Math.sin(eclipticLonRad);
  const x = Math.cos(eclipticLonRad);
  const raDeg = ((Math.atan2(y, x) * RAD2DEG) % 360 + 360) % 360;

  const gmstDeg = ((280.46061837 + 360.98564736629 * n) % 360 + 360) % 360;
  const lng = normalizeDeg180(raDeg - gmstDeg);
  const lat = declRad * RAD2DEG;

  const eotDeg = normalizeDeg180(meanLonDeg - raDeg);
  const latRad = lat * DEG2RAD;
  const lngRad = lng * DEG2RAD;

  return {
    lat,
    lng,
    declinationDeg: lat,
    equationOfTimeMin: eotDeg * 4,
    gmstDeg,
    ecef: [
      Math.cos(latRad) * Math.cos(lngRad),
      Math.cos(latRad) * Math.sin(lngRad),
      Math.sin(latRad),
    ],
  };
}

/**
 * Returns local solar elevation angle in degrees (positive = daytime, negative = night).
 */
export function computeSolarElevationDeg(latDeg: number, lngDeg: number, sun: SubSolarPoint): number {
  const lat = latDeg * DEG2RAD;
  const sunLat = sun.lat * DEG2RAD;
  const dLng = (lngDeg - sun.lng) * DEG2RAD;
  const cosZ = Math.sin(lat) * Math.sin(sunLat) + Math.cos(lat) * Math.cos(sunLat) * Math.cos(dLng);
  return 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) * RAD2DEG;
}

/**
 * Constructs an antimeridian-safe GeoJSON Feature<MultiPolygon> covering all locations on Earth
 * where solar zenith angle >= minZenithDeg (within [-85.05°, +85.05°] Web/Globe bounds).
 * Never wraps across ±180°, so MapLibre `['within', ...]` works seamlessly at all hours of UTC.
 */
export function buildSolarNightMultiPolygon(
  sun: SubSolarPoint,
  minZenithDeg = 90.0
): GeoJSON.Feature<GeoJSON.MultiPolygon> {
  const MAX_LAT = 85.05;
  const MAX_LAT_RAD = MAX_LAT * DEG2RAD;
  const sunLatRad = sun.lat * DEG2RAD;
  const A = Math.sin(sunLatRad);
  const K = Math.cos(minZenithDeg * DEG2RAD);
  const STEP_DEG = 4;

  const lonCols: number[] = [];
  for (let lon = -180; lon <= 180; lon += STEP_DEG) {
    lonCols.push(lon);
  }

  // Extract vertical dark intervals [loDeg, hiDeg] for each longitude column
  const colIntervals: Array<Array<[number, number]>> = lonCols.map((lon) => {
    const B = Math.cos(sunLatRad) * Math.cos((lon - sun.lng) * DEG2RAD);
    const R = Math.hypot(A, B);
    if (R < 1e-8) {
      return A <= K ? [[-MAX_LAT, MAX_LAT]] : [];
    }
    if (K >= R - 1e-7) {
      return [[-MAX_LAT, MAX_LAT]];
    }
    if (K <= -R + 1e-7) {
      return [];
    }

    const delta = Math.acos(Math.max(-1, Math.min(1, K / R)));
    const halfNight = Math.PI - delta;
    const phiPeak = Math.atan2(A, B);
    const phiAnti = normalizeRadPi(phiPeak + Math.PI);

    const out: Array<[number, number]> = [];
    for (const shift of [-Math.PI * 2, 0, Math.PI * 2]) {
      const a = Math.max(-MAX_LAT_RAD, phiAnti - halfNight + shift);
      const b = Math.min(MAX_LAT_RAD, phiAnti + halfNight + shift);
      if (b - a > 1e-4) {
        out.push([a * RAD2DEG, b * RAD2DEG]);
      }
    }
    return out;
  });

  // Merge adjacent column slices into clean non-self-intersecting GeoJSON polygons
  const polygons: number[][][][] = [];

  for (let idx = 0; idx < 2; idx++) {
    let run: Array<{ lon: number; lo: number; hi: number }> = [];
    const flushRun = () => {
      if (run.length < 2) {
        run = [];
        return;
      }
      const ring: number[][] = [];
      for (let i = 0; i < run.length; i++) {
        ring.push([run[i].lon, Number(run[i].lo.toFixed(4))]);
      }
      for (let i = run.length - 1; i >= 0; i--) {
        ring.push([run[i].lon, Number(run[i].hi.toFixed(4))]);
      }
      ring.push(ring[0]);
      polygons.push([ring]);
      run = [];
    };

    for (let c = 0; c < lonCols.length; c++) {
      const interval = colIntervals[c][idx];
      if (!interval) {
        flushRun();
      } else {
        if (run.length > 0) {
          const prev = run[run.length - 1];
          // Check continuity with previous slice; if jumping wildly across a split polar gap, close & reopen
          if (Math.abs(prev.lo - interval[0]) > 45 && Math.abs(prev.hi - interval[1]) > 45) {
            flushRun();
          }
        }
        run.push({ lon: lonCols[c], lo: interval[0], hi: interval[1] });
      }
    }
    flushRun();
  }

  return {
    type: 'Feature',
    properties: { minZenithDeg },
    geometry: {
      type: 'MultiPolygon',
      coordinates: polygons.length > 0 ? polygons : [],
    },
  };
}

export function buildTerminatorBandsGeoJSON(sun: SubSolarPoint): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      {
        ...buildSolarNightMultiPolygon(sun, 86.0),
        properties: { band: 'golden_hour', opacity: 0.08 },
      },
      {
        ...buildSolarNightMultiPolygon(sun, 90.0),
        properties: { band: 'civil_twilight', opacity: 0.34 },
      },
      {
        ...buildSolarNightMultiPolygon(sun, 94.5),
        properties: { band: 'nautical_twilight', opacity: 0.54 },
      },
      {
        ...buildSolarNightMultiPolygon(sun, 99.0),
        properties: { band: 'astronomical_night', opacity: 0.72 },
      },
    ],
  };
}

// Major global metropolitan clusters for orbital night lights (rendered strictly inside shaded hemisphere via `['within', nightMask]`)
const MAJOR_CITIES: Array<[string, number, number, number]> = [
  ['Tokyo', 139.77, 35.68, 1.0],
  ['Osaka', 135.5, 34.69, 0.92],
  ['Nagoya', 136.91, 35.18, 0.85],
  ['Seoul', 126.98, 37.57, 0.96],
  ['Busan', 129.07, 35.18, 0.78],
  ['Beijing', 116.4, 39.9, 0.98],
  ['Tianjin', 117.2, 39.13, 0.86],
  ['Shanghai', 121.47, 31.23, 1.0],
  ['Nanjing', 118.8, 32.06, 0.82],
  ['Hangzhou', 120.15, 30.27, 0.82],
  ['Wuhan', 114.3, 30.59, 0.84],
  ['Chengdu', 104.07, 30.67, 0.85],
  ['Chongqing', 106.55, 29.56, 0.86],
  ['Guangzhou', 113.26, 23.13, 0.95],
  ['Shenzhen', 114.06, 22.54, 0.94],
  ['Hong Kong', 114.17, 22.32, 0.92],
  ['Taipei', 121.56, 25.03, 0.88],
  ['Manila', 120.98, 14.6, 0.9],
  ['Bangkok', 100.5, 13.75, 0.92],
  ['Ho Chi Minh City', 106.63, 10.82, 0.85],
  ['Hanoi', 105.83, 21.03, 0.78],
  ['Singapore', 103.82, 1.35, 0.94],
  ['Kuala Lumpur', 101.69, 3.14, 0.86],
  ['Jakarta', 106.85, -6.21, 0.94],
  ['Surabaya', 112.75, -7.25, 0.76],
  ['Delhi', 77.21, 28.61, 0.98],
  ['Mumbai', 72.88, 19.08, 0.96],
  ['Bengaluru', 77.59, 12.97, 0.88],
  ['Hyderabad', 78.49, 17.39, 0.84],
  ['Chennai', 80.27, 13.08, 0.82],
  ['Kolkata', 88.36, 22.57, 0.88],
  ['Ahmedabad', 72.57, 23.02, 0.82],
  ['Pune', 73.86, 18.52, 0.78],
  ['Karachi', 67.01, 24.86, 0.9],
  ['Lahore', 74.36, 31.55, 0.88],
  ['Islamabad', 73.05, 33.68, 0.76],
  ['Dhaka', 90.41, 23.81, 0.9],
  ['Tehran', 51.39, 35.69, 0.92],
  ['Baghdad', 44.37, 33.31, 0.84],
  ['Riyadh', 46.68, 24.71, 0.94],
  ['Jeddah', 39.17, 21.49, 0.84],
  ['Dubai', 55.27, 25.2, 0.96],
  ['Abu Dhabi', 54.37, 24.45, 0.86],
  ['Doha', 51.53, 25.29, 0.85],
  ['Kuwait City', 47.98, 29.38, 0.84],
  ['Tel Aviv', 34.78, 32.09, 0.88],
  ['Cairo', 31.24, 30.04, 0.98],
  ['Alexandria', 29.92, 31.2, 0.84],
  ['Istanbul', 28.98, 41.01, 0.94],
  ['Ankara', 32.86, 39.93, 0.8],
  ['Athens', 23.73, 37.98, 0.82],
  ['Moscow', 37.62, 55.76, 0.98],
  ['Saint Petersburg', 30.34, 59.93, 0.88],
  ['Kyiv', 30.52, 50.45, 0.8],
  ['Warsaw', 21.01, 52.23, 0.84],
  ['Bucharest', 26.1, 44.43, 0.76],
  ['Berlin', 13.4, 52.52, 0.92],
  ['Munich', 11.58, 48.14, 0.85],
  ['Frankfurt', 8.68, 50.11, 0.86],
  ['Hamburg', 9.99, 53.55, 0.82],
  ['Vienna', 16.37, 48.21, 0.84],
  ['Prague', 14.44, 50.08, 0.8],
  ['Zurich', 8.54, 47.37, 0.82],
  ['Milan', 9.19, 45.46, 0.92],
  ['Rome', 12.5, 41.9, 0.88],
  ['Naples', 14.27, 40.85, 0.78],
  ['Amsterdam', 4.9, 52.37, 0.92],
  ['Brussels', 4.35, 50.85, 0.9],
  ['Paris', 2.35, 48.86, 0.98],
  ['Lyon', 4.83, 45.76, 0.78],
  ['Madrid', -3.7, 40.42, 0.92],
  ['Barcelona', 2.17, 41.39, 0.88],
  ['Lisbon', -9.14, 38.72, 0.8],
  ['London', -0.13, 51.51, 1.0],
  ['Manchester', -2.24, 53.48, 0.86],
  ['Birmingham', -1.9, 52.49, 0.84],
  ['Dublin', -6.26, 53.35, 0.76],
  ['Stockholm', 18.07, 59.33, 0.8],
  ['Copenhagen', 12.57, 55.68, 0.78],
  ['Oslo', 10.75, 59.91, 0.72],
  ['New York', -74.01, 40.71, 1.0],
  ['Boston', -71.06, 42.36, 0.9],
  ['Philadelphia', -75.17, 39.95, 0.88],
  ['Washington DC', -77.04, 38.91, 0.9],
  ['Atlanta', -84.39, 33.75, 0.9],
  ['Miami', -80.19, 25.76, 0.9],
  ['Chicago', -87.63, 41.88, 0.94],
  ['Detroit', -83.05, 42.33, 0.84],
  ['Toronto', -79.38, 43.65, 0.92],
  ['Montreal', -73.57, 45.5, 0.84],
  ['Dallas', -96.8, 32.78, 0.92],
  ['Houston', -95.37, 29.76, 0.92],
  ['Minneapolis', -93.27, 44.98, 0.8],
  ['Denver', -104.99, 39.74, 0.82],
  ['Phoenix', -112.07, 33.45, 0.88],
  ['Los Angeles', -118.24, 34.05, 1.0],
  ['San Francisco', -122.42, 37.77, 0.92],
  ['Seattle', -122.33, 47.61, 0.86],
  ['Vancouver', -123.12, 49.28, 0.82],
  ['Mexico City', -99.13, 19.43, 0.96],
  ['Guadalajara', -103.35, 20.66, 0.8],
  ['Monterrey', -100.32, 25.69, 0.82],
  ['Bogota', -74.07, 4.71, 0.88],
  ['Lima', -77.04, -12.05, 0.86],
  ['Santiago', -70.67, -33.45, 0.86],
  ['Buenos Aires', -58.38, -34.6, 0.94],
  ['Sao Paulo', -46.63, -23.55, 0.98],
  ['Rio de Janeiro', -43.17, -22.91, 0.9],
  ['Belo Horizonte', -43.94, -19.92, 0.78],
  ['Caracas', -66.9, 10.48, 0.76],
  ['Lagos', 3.38, 6.52, 0.9],
  ['Casablanca', -7.59, 33.57, 0.84],
  ['Algiers', 3.06, 36.75, 0.8],
  ['Nairobi', 36.82, -1.29, 0.78],
  ['Addis Ababa', 38.75, 9.03, 0.72],
  ['Johannesburg', 28.05, -26.2, 0.92],
  ['Cape Town', 18.42, -33.92, 0.82],
  ['Sydney', 151.21, -33.87, 0.92],
  ['Melbourne', 144.96, -37.81, 0.9],
  ['Brisbane', 153.03, -27.47, 0.8],
  ['Perth', 115.86, -31.95, 0.76],
  ['Auckland', 174.76, -36.85, 0.76],
];

// Dense illuminated highway & urban corridor arcs segmented into short links so each segment sits cleanly inside `['within', nightPolygon]`
const CORRIDOR_POLYLINES: Array<Array<[number, number]>> = [
  // US Northeast I-95 Corridor
  [[-77.04, 38.91], [-76.61, 39.29], [-75.17, 39.95], [-74.01, 40.71], [-72.92, 41.31], [-71.06, 42.36]],
  // US Midwest - East
  [[-87.63, 41.88], [-85.14, 41.08], [-83.05, 42.33], [-81.69, 41.5], [-79.99, 40.44], [-75.17, 39.95]],
  // US Southeast
  [[-80.19, 25.76], [-81.38, 28.54], [-81.66, 30.33], [-84.39, 33.75], [-80.84, 35.23], [-77.04, 38.91]],
  // Texas Triangle
  [[-96.8, 32.78], [-97.74, 30.27], [-98.49, 29.42], [-95.37, 29.76], [-96.8, 32.78]],
  // California Coast
  [[-122.42, 37.77], [-121.89, 37.34], [-119.78, 36.74], [-118.24, 34.05], [-117.16, 32.72]],
  // Blue Banana & Western Europe
  [[-0.13, 51.51], [-1.9, 52.49], [-2.24, 53.48]],
  [[2.35, 48.86], [4.35, 50.85], [4.9, 52.37], [6.77, 51.23], [8.68, 50.11], [9.19, 45.46], [12.5, 41.9]],
  [[2.35, 48.86], [4.83, 45.76], [2.17, 41.39], [-3.7, 40.42]],
  [[8.68, 50.11], [11.58, 48.14], [13.4, 52.52], [21.01, 52.23]],
  // Po Valley & Alpine-Adriatic
  [[7.69, 45.07], [9.19, 45.46], [11.34, 44.49], [12.32, 45.44]],
  // Moscow Spoke & Volga
  [[30.34, 59.93], [35.9, 56.86], [37.62, 55.76], [44.0, 56.33], [49.12, 55.79]],
  // Nile Valley Corridor
  [[29.92, 31.2], [31.24, 30.04], [31.18, 27.18], [32.64, 25.69], [32.9, 24.09]],
  // Indo-Gangetic Plain
  [[74.36, 31.55], [77.21, 28.61], [80.95, 26.85], [82.97, 25.32], [85.14, 25.59], [88.36, 22.57]],
  // Indian West Coast
  [[72.57, 23.02], [72.83, 21.17], [72.88, 19.08], [73.86, 18.52], [77.59, 12.97]],
  // Tokaido Japan
  [[135.5, 34.69], [136.91, 35.18], [138.38, 34.98], [139.77, 35.68]],
  // Eastern China Spine
  [[116.4, 39.9], [117.2, 39.13], [117.0, 36.65], [118.8, 32.06], [121.47, 31.23], [120.15, 30.27]],
  // Pearl River & Taiwan Strait
  [[113.26, 23.13], [114.06, 22.54], [114.17, 22.32]],
  // Java Corridor
  [[106.85, -6.21], [107.62, -6.91], [110.42, -6.97], [112.75, -7.25]],
  // Southeastern Brazil
  [[-43.17, -22.91], [-45.9, -23.19], [-46.63, -23.55], [-47.06, -22.91], [-49.27, -25.43]],
];

function subdivideSegments(line: Array<[number, number]>): GeoJSON.Feature<GeoJSON.LineString>[] {
  const out: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [x1, y1] = line[i];
    const [x2, y2] = line[i + 1];
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.ceil(dist / 1.4));
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      out.push({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [Number((x1 + (x2 - x1) * t0).toFixed(4)), Number((y1 + (y2 - y1) * t0).toFixed(4))],
            [Number((x1 + (x2 - x1) * t1).toFixed(4)), Number((y1 + (y2 - y1) * t1).toFixed(4))],
          ],
        },
      });
    }
  }
  return out;
}

export const WORLD_NIGHT_CITIES_GEOJSON: GeoJSON.FeatureCollection<GeoJSON.Point> = {
  type: 'FeatureCollection',
  features: MAJOR_CITIES.map(([name, lng, lat, intensity]) => ({
    type: 'Feature',
    properties: { name, intensity },
    geometry: {
      type: 'Point',
      coordinates: [lng, lat],
    },
  })),
};

export const WORLD_NIGHT_CORRIDORS_GEOJSON: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
  type: 'FeatureCollection',
  features: CORRIDOR_POLYLINES.flatMap(subdivideSegments),
};
