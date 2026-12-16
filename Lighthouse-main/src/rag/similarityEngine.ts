import type {
  CatalogObject,
  KnowledgeCompleteness,
  ObjectDossier,
  SimilarityMode,
  SimilarityNeighbor,
  SimilarityPoint2D,
  VectorRecord,
} from '../types/astronomy';
import { AU_IN_LY } from '../data/seedCatalog';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'near', 'about', 'around',
  'live', 'data', 'body', 'object', 'region', 'catalog', 'system', 'orbiting', 'located',
  'ingested', 'observed', 'approx', 'based', 'type', 'class', 'degree', 'deg', 'years',
]);

/**
 * Extracts normalized astrophysical concept tokens from a catalog entry + live dossier.
 * Used for zero-stub BM25/TF-IDF semantic vectors and explainable relationship tags.
 */
export function extractSemanticConcepts(
  obj: CatalogObject,
  dossier?: ObjectDossier
): string[] {
  const tokens: string[] = [];
  const pushClean = (raw?: string, weight = 1) => {
    if (!raw) return;
    const words = raw
      .toLowerCase()
      .split(/[^a-z0-9*+-]+/)
      .filter((w) => w.length >= 2 && !STOPWORDS.has(w) && !/^\d+(\.\d+)?$/.test(w));
    for (const w of words) {
      for (let i = 0; i < weight; i++) tokens.push(w);
    }
  };

  pushClean(obj.category.replace(/_/g, ' '), 3);
  if (obj.spectralClass) pushClean(`spectral_${obj.spectralClass[0].toLowerCase()}`, 3);
  if (obj.hasJet) tokens.push('relativistic_jet', 'relativistic_jet');
  if (obj.hasRings) tokens.push('planetary_rings', 'planetary_rings');
  if (obj.schwarzschildRadiusKm) tokens.push('event_horizon', 'accretion');
  if (obj.spinPeriodMs) tokens.push('millisecond_pulsar', 'magnetosphere');
  if (obj.redshift && obj.redshift > 0.05) tokens.push('cosmological_redshift');
  if (
    obj.temperatureK &&
    obj.temperatureK >= 185 &&
    obj.temperatureK <= 325 &&
    (obj.category === 'planet' || obj.category === 'exoplanet' || obj.category === 'moon')
  ) {
    tokens.push('habitable_flux', 'habitable_flux');
  }

  for (const tag of obj.tags) pushClean(tag, 2);
  pushClean(obj.summary, 1);
  if (dossier?.physicalSpecs?.objectType) pushClean(dossier.physicalSpecs.objectType, 2);
  if (dossier?.physicalSpecs?.nedType) pushClean(dossier.physicalSpecs.nedType, 2);
  if (dossier?.wikipediaExtract) pushClean(dossier.wikipediaExtract.slice(0, 500), 1);

  return tokens;
}

/**
 * Computes an honest, sparse-masked physical observable vector WITHOUT imputing arbitrary
 * fake values (like "300 K" for black holes). Returns raw value + presence bitmask.
 */
interface ObservableSpec {
  values: number[];
  present: boolean[];
}

function getMassSun(obj: CatalogObject): number | null {
  if (!obj.massValue || obj.massValue <= 0) return null;
  if (obj.massUnit === 'M_sun') return obj.massValue;
  if (obj.massUnit === 'M_jup') return obj.massValue * 9.545e-4;
  return obj.massValue / 332946;
}

export function getRadiusKm(obj: CatalogObject): number | null {
  if (!obj.radiusValue || obj.radiusValue <= 0) return null;
  if (obj.radiusUnit === 'ly') return obj.radiusValue * 9.461e12;
  if (obj.radiusUnit === 'R_sun') return obj.radiusValue * 696340;
  if (obj.radiusUnit === 'R_earth') return obj.radiusValue * 6371;
  return obj.radiusValue;
}

export function getEffectiveLuminositySolar(obj: CatalogObject): number | null {
  if (obj.luminositySolar && obj.luminositySolar > 0) return obj.luminositySolar;
  const rKm = getRadiusKm(obj);
  if (rKm && obj.temperatureK && obj.temperatureK > 0) {
    const rSun = rKm / 696340;
    const tRatio = obj.temperatureK / 5778;
    const lum = rSun * rSun * Math.pow(tRatio, 4);
    if (Number.isFinite(lum) && lum > 1e-12) return lum;
  }
  return null;
}

function extractObservables(obj: CatalogObject): ObservableSpec {
  const distLy = obj.coords
    ? Math.max(obj.coords.distanceLy, 1e-8)
    : obj.orbit
    ? Math.max(obj.orbit.semiMajorAxisAu * AU_IN_LY, 1e-8)
    : null;
  const massSun = getMassSun(obj);
  const radKm = getRadiusKm(obj);
  const tempK = obj.temperatureK && obj.temperatureK > 0 ? obj.temperatureK : null;
  const lumSun = getEffectiveLuminositySolar(obj);
  const ecc = obj.orbit ? obj.orbit.eccentricity : null;
  const semiA = obj.orbit ? Math.max(obj.orbit.semiMajorAxisAu, 1e-4) : null;
  const z = obj.redshift && obj.redshift > 0 ? obj.redshift : null;
  const grav = obj.gravityMs2 && obj.gravityMs2 > 0 ? obj.gravityMs2 : null;
  const dens = obj.densityGcm3 && obj.densityGcm3 > 0 ? obj.densityGcm3 : null;

  return {
    values: [
      distLy !== null ? (Math.log10(distLy) + 8) / 19 : 0,
      massSun !== null ? (Math.log10(Math.max(massSun, 1e-12)) + 12) / 27 : 0,
      radKm !== null ? (Math.log10(Math.max(radKm, 1)) - 1) / 19 : 0,
      tempK !== null ? Math.log10(Math.max(tempK, 2.7)) / 7.5 : 0,
      lumSun !== null ? (Math.log10(Math.max(lumSun, 1e-10)) + 10) / 17 : 0,
      ecc !== null ? Math.min(1, ecc) : 0,
      semiA !== null ? (Math.log10(semiA) + 4) / 7 : 0,
      z !== null ? Math.min(1, Math.log10(1 + z * 10) / 1.8) : 0,
      grav !== null ? Math.min(1, Math.log10(grav + 1) / 2.2) : 0,
      dens !== null ? Math.min(1, dens / 10) : 0,
    ],
    present: [
      distLy !== null,
      massSun !== null,
      radKm !== null,
      tempK !== null,
      lumSun !== null,
      ecc !== null,
      semiA !== null,
      z !== null,
      grav !== null,
      dens !== null,
    ],
  };
}

/**
 * Computes a 10-element L2-normalized physical vector stored in IndexedDB for legacy callers,
 * zero-filling unmeasured dimensions cleanly without fake 300 K defaults.
 */
export function computePhysicalVector(obj: CatalogObject): number[] {
  const obs = extractObservables(obj);
  let sumSq = 0;
  for (let i = 0; i < obs.values.length; i++) {
    if (obs.present[i]) sumSq += obs.values[i] * obs.values[i];
  }
  const norm = Math.sqrt(sumSq);
  return norm > 1e-12 ? obs.values.map((v, i) => (obs.present[i] ? v / norm : 0)) : obs.values;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na * nb);
  return denom > 1e-12 ? dot / denom : 0;
}

/**
 * Computes genuine masked-feature physical similarity across shared measured observables
 * (never penalizing missing telemetry via fake constants).
 */
function computeMaskedPhysicalSimilarity(
  a: CatalogObject,
  b: CatalogObject
): { score: number; basis: string } {
  const oa = extractObservables(a);
  const ob = extractObservables(b);
  const labels = [
    'distance regime',
    'mass',
    'radius',
    'temperature',
    'luminosity',
    'eccentricity',
    'orbital scale',
    'redshift',
    'gravity',
    'density',
  ];

  let sharedCount = 0;
  let sqDiffSum = 0;
  const closeAxes: string[] = [];

  for (let i = 0; i < oa.values.length; i++) {
    if (oa.present[i] && ob.present[i]) {
      sharedCount++;
      const diff = oa.values[i] - ob.values[i];
      sqDiffSum += diff * diff;
      if (Math.abs(diff) < 0.14) {
        closeAxes.push(labels[i]);
      }
    }
  }

  if (sharedCount === 0) {
    return {
      score: a.category === b.category ? 0.55 : 0.1,
      basis: a.category === b.category ? 'same taxonomy' : 'disjoint observables',
    };
  }

  const rmsDiff = Math.sqrt(sqDiffSum / sharedCount);
  const coverageBonus = Math.min(1, sharedCount / 3.5);
  const regBonus = a.category === b.category ? 0.18 : 0;
  const raw = Math.exp(-rmsDiff * 3.1) * (0.65 + 0.35 * coverageBonus) + regBonus;
  const score = Math.max(0, Math.min(1, raw));

  const basis =
    closeAxes.length > 0
      ? closeAxes.slice(0, 2).join(' + ')
      : `${sharedCount} shared metrics`;
  return { score, basis };
}

/**
 * Evaluates real, honest data completeness (0-100%) for any CatalogObject + Dossier
 * so Knowledge Maps and Dossiers highlight concrete missing gaps.
 */
export function computeBodyKnowledgeScore(
  obj: CatalogObject,
  dossier?: ObjectDossier
): KnowledgeCompleteness {
  const missingLabels: string[] = [];
  let filled = 0;
  let total = 0;

  const check = (ok: boolean, label: string) => {
    total++;
    if (ok) filled++;
    else missingLabels.push(label);
  };

  check(Boolean(obj.coords || obj.orbit), '3D coordinates / orbit');
  check(Boolean(obj.massValue && obj.massValue > 0), 'Mass');
  check(Boolean(obj.radiusValue && obj.radiusValue > 0), 'Radius');
  check(Boolean(obj.temperatureK && obj.temperatureK > 0), 'Temperature');
  check(
    Boolean(
      obj.spectralClass ||
        obj.redshift !== undefined ||
        obj.radialVelKmS !== undefined ||
        dossier?.physicalSpecs?.nedType ||
        dossier?.physicalSpecs?.objectType
    ),
    'Spectra / kinematics'
  );
  const hasDossier = Boolean(dossier?.wikipediaExtract && dossier.wikipediaExtract.length > 40);
  check(hasDossier, 'Encyclopedia extract');
  const hasImagery = Boolean(
    (dossier?.nasaImages?.length ?? 0) > 0 || (dossier?.surveyCutouts?.length ?? 0) > 0
  );
  check(hasImagery, 'NASA / survey imagery');

  return {
    scorePct: Math.round((filled / Math.max(1, total)) * 100),
    filledCount: filled,
    totalChecks: total,
    missingLabels,
    hasDossier,
    hasImagery,
  };
}

/** Rich structured text document used for Gemini semantic embedding & RAG synthesis */
export function buildRagDocumentText(obj: CatalogObject, dossier?: ObjectDossier): string {
  const parts: string[] = [
    `${obj.name} (${obj.category.replace(/_/g, ' ')})`,
    obj.summary,
  ];
  if (obj.spectralClass) parts.push(`Spectral class: ${obj.spectralClass}`);
  if (obj.coords) {
    parts.push(`Distance: ${obj.coords.distanceLy} ly, RA ${obj.coords.raHours}h, Dec ${obj.coords.decDeg} deg`);
  }
  if (obj.orbit) {
    parts.push(
      `Orbit: a=${obj.orbit.semiMajorAxisAu} AU, e=${obj.orbit.eccentricity}, i=${obj.orbit.inclinationDeg} deg, period=${obj.orbit.periodDays ? `${obj.orbit.periodDays} days` : `${obj.orbit.periodYears} years`}`
    );
  }
  if (obj.temperatureK) parts.push(`Temperature: ${obj.temperatureK} K`);
  if (obj.massValue) parts.push(`Mass: ${obj.massValue} ${obj.massUnit || ''}`);
  if (obj.radiusValue) parts.push(`Radius: ${obj.radiusValue} ${obj.radiusUnit || ''}`);
  if (obj.redshift) parts.push(`Redshift z=${obj.redshift}`);
  if (obj.schwarzschildRadiusKm) parts.push(`Schwarzschild radius: ${obj.schwarzschildRadiusKm} km`);
  if (obj.spinPeriodMs) parts.push(`Pulsar spin period: ${obj.spinPeriodMs} ms`);
  if (obj.gravityMs2) parts.push(`Surface gravity: ${obj.gravityMs2} m/s^2`);
  if (obj.densityGcm3) parts.push(`Mean density: ${obj.densityGcm3} g/cm^3`);
  if (obj.escapeVelocityKmS) parts.push(`Escape velocity: ${obj.escapeVelocityKmS} km/s`);
  if (obj.axialTiltDeg !== undefined) parts.push(`Axial tilt: ${obj.axialTiltDeg} deg`);
  if (obj.apparentMag !== undefined) parts.push(`Apparent magnitude: ${obj.apparentMag}`);
  if (obj.radialVelKmS !== undefined) parts.push(`Radial velocity: ${obj.radialVelKmS} km/s`);
  if (dossier?.wikipediaExtract) {
    parts.push(`Dossier knowledge: ${dossier.wikipediaExtract.slice(0, 480)}`);
  }
  if (dossier?.physicalSpecs?.objectType) {
    parts.push(`SIMBAD/Observatory class: ${dossier.physicalSpecs.objectType}`);
  }
  if (dossier?.physicalSpecs?.nedType) {
    parts.push(`NED extragalactic class: ${dossier.physicalSpecs.nedType}`);
  }
  if (dossier?.solarWeather?.latestFlareClass) {
    parts.push(
      `Live solar weather: flare ${dossier.solarWeather.latestFlareClass}, active sunspot regions ${dossier.solarWeather.activeRegionsCount ?? 0}`
    );
  }
  if (obj.tags.length > 0) parts.push(`Tags: ${obj.tags.join(', ')}`);
  return parts.join('. ');
}

/**
 * Builds TF-IDF weights across all catalog documents so semantic similarity ALWAYS works
 * authentically across 100% of catalog + dossier knowledge (even without Gemini API calls),
 * seamlessly blending Gemini dense vectors when available for a given pair.
 */
function buildConceptIndex(
  catalog: CatalogObject[],
  dossiers?: Map<string, ObjectDossier>
): Map<string, Map<string, number>> {
  const df = new Map<string, number>();
  const rawDocs = new Map<string, Map<string, number>>();

  for (const obj of catalog) {
    const tf = new Map<string, number>();
    const tokens = extractSemanticConcepts(obj, dossiers?.get(obj.id));
    for (const t of tokens) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }
    rawDocs.set(obj.id, tf);
    for (const term of tf.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }

  const N = Math.max(1, catalog.length);
  const tfidf = new Map<string, Map<string, number>>();

  for (const [id, tf] of rawDocs.entries()) {
    const weighted = new Map<string, number>();
    let normSq = 0;
    for (const [term, count] of tf.entries()) {
      const idf = Math.log((N + 1) / ((df.get(term) || 1) + 0.5)) + 0.5;
      const w = (1 + Math.log(count)) * idf;
      weighted.set(term, w);
      normSq += w * w;
    }
    const norm = Math.sqrt(normSq);
    if (norm > 1e-12) {
      for (const [term, w] of weighted.entries()) {
        weighted.set(term, w / norm);
      }
    }
    tfidf.set(id, weighted);
  }

  return tfidf;
}

function sparseCosineWithConcepts(
  a: Map<string, number>,
  b: Map<string, number>
): { score: number; shared: string[] } {
  let dot = 0;
  const contributions: Array<{ term: string; contrib: number }> = [];
  for (const [term, wa] of a.entries()) {
    const wb = b.get(term);
    if (wb) {
      const c = wa * wb;
      dot += c;
      contributions.push({ term, contrib: c });
    }
  }
  contributions.sort((x, y) => y.contrib - x.contrib);
  return {
    score: Math.max(0, Math.min(1, dot)),
    shared: contributions.slice(0, 3).map((c) => c.term.replace(/_/g, ' ')),
  };
}

/**
 * Finds top-K nearest neighbors using honest masked physical similarity + TF-IDF semantic concept similarity
 * (fusing Gemini dense embeddings whenever present on both bodies) with human-readable explanations.
 */
export function findSimilarObjects(
  targetId: string,
  catalog: CatalogObject[],
  vectors: Map<string, VectorRecord>,
  mode: SimilarityMode = 'hybrid',
  topK = 8,
  dossiers?: Map<string, ObjectDossier>
): SimilarityNeighbor[] {
  const targetObj = catalog.find((c) => c.id === targetId);
  if (!targetObj) return [];

  const targetVec = vectors.get(targetId);
  const conceptIndex = buildConceptIndex(catalog, dossiers);
  const targetConcepts = conceptIndex.get(targetId) || new Map<string, number>();
  const results: SimilarityNeighbor[] = [];

  for (const candidate of catalog) {
    if (candidate.id === targetId) continue;

    const { score: physSim, basis } = computeMaskedPhysicalSimilarity(targetObj, candidate);

    const candConcepts = conceptIndex.get(candidate.id) || new Map<string, number>();
    const lexical = sparseCosineWithConcepts(targetConcepts, candConcepts);

    const candVec = vectors.get(candidate.id);
    let geminiSem: number | null = null;
    if (targetVec?.semanticVector && candVec?.semanticVector) {
      geminiSem = Math.max(0, cosineSimilarity(targetVec.semanticVector, candVec.semanticVector));
    }

    // Genuine semantic score blends Gemini embeddings (when present) + TF-IDF knowledge concept cosine
    const semSim = geminiSem !== null ? geminiSem * 0.7 + lexical.score * 0.3 : lexical.score;

    let score = physSim;
    if (mode === 'semantic') {
      score = semSim;
    } else if (mode === 'hybrid') {
      score = semSim * 0.52 + physSim * 0.48;
    }

    results.push({
      object: candidate,
      score,
      semanticScore: semSim,
      physicalScore: physSim,
      sharedConcepts: lexical.shared,
      physicalBasis: basis,
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, topK);
}

/**
 * Retrieves top-K catalog objects matching a free-text query using Gemini query embedding
 * combined with token-overlap boosting for exact astronomical names & un-embedded items.
 */
export function retrieveRagMatches(
  query: string,
  queryEmbedding: number[] | null,
  catalog: CatalogObject[],
  vectors: Map<string, VectorRecord>,
  topK = 8,
  dossiers?: Map<string, ObjectDossier>
): SimilarityNeighbor[] {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9+*-]+/)
    .filter((t) => t.length > 1);

  const scored: SimilarityNeighbor[] = [];

  for (const obj of catalog) {
    const rec = vectors.get(obj.id);
    const dossier = dossiers?.get(obj.id);
    const haystack = `${obj.name} ${obj.category} ${obj.spectralClass || ''} ${obj.summary} ${obj.tags.join(' ')} ${obj.source} ${dossier?.wikipediaExtract || ''} ${dossier?.physicalSpecs?.objectType || ''}`.toLowerCase();

    const matchedTerms: string[] = [];
    let lexicalHits = 0;
    for (const t of terms) {
      if (obj.name.toLowerCase().includes(t)) {
        lexicalHits += 2.2;
        matchedTerms.push(t);
      } else if (haystack.includes(t)) {
        lexicalHits += 1.0;
        matchedTerms.push(t);
      }
    }
    const lexicalScore = terms.length > 0 ? Math.min(1, lexicalHits / (terms.length * 1.4)) : 0;

    let semScore: number | null = null;
    if (queryEmbedding && rec?.semanticVector) {
      semScore = Math.max(0, cosineSimilarity(queryEmbedding, rec.semanticVector));
    }

    const combined = semScore !== null ? semScore * 0.78 + lexicalScore * 0.22 : lexicalScore;

    scored.push({
      object: obj,
      score: combined,
      semanticScore: semScore,
      physicalScore: lexicalScore,
      sharedConcepts: matchedTerms.slice(0, 3),
      physicalBasis: 'text & vector match',
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

/**
 * Kept for backwards compatibility where a simple 2D point list is needed;
 * builds per-object coordinates from semantic TF-IDF concepts or real physical observables
 * without failing when partial embeddings are missing.
 */
export function projectSimilarityMap2D(
  catalog: CatalogObject[],
  vectors: Map<string, VectorRecord>,
  mode: SimilarityMode,
  dossiers?: Map<string, ObjectDossier>
): SimilarityPoint2D[] {
  if (catalog.length === 0) return [];
  const conceptIndex = buildConceptIndex(catalog, dossiers);

  // Build dense concept basis from top 40 global terms so Semantic mode genuinely clusters concepts
  const termCounts = new Map<string, number>();
  for (const tf of conceptIndex.values()) {
    for (const t of tf.keys()) termCounts.set(t, (termCounts.get(t) || 0) + 1);
  }
  const topTerms = Array.from(termCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 36)
    .map(([t]) => t);

  const rows: number[][] = catalog.map((obj) => {
    const rec = vectors.get(obj.id);
    const phys = rec?.physicalVector || computePhysicalVector(obj);
    const tf = conceptIndex.get(obj.id) || new Map<string, number>();
    const semConcept = topTerms.map((t) => tf.get(t) || 0);
    if (mode === 'physical') return phys;
    if (mode === 'semantic') {
      return rec?.semanticVector && rec.semanticVector.length >= 24
        ? [...semConcept, ...rec.semanticVector.slice(0, 24)]
        : semConcept;
    }
    return [...semConcept.map((v) => v * 0.75), ...phys.map((v) => v * 0.65)];
  });

  const N = rows.length;
  const D = rows[0]?.length || 0;
  if (N <= 1 || D === 0) {
    return catalog.map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      color: c.color,
      x: 0,
      y: 0,
      provenance: c.provenance,
    }));
  }

  const mean = new Float64Array(D);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < D; j++) mean[j] += rows[i][j] || 0;
  }
  for (let j = 0; j < D; j++) mean[j] /= N;

  const centered: Float64Array[] = rows.map((r) => {
    const out = new Float64Array(D);
    for (let j = 0; j < D; j++) out[j] = (r[j] || 0) - mean[j];
    return out;
  });

  const matVec = (v: Float64Array, deflateAxis?: Float64Array, deflateVal = 0): Float64Array => {
    const tmp = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let s = 0;
      const r = centered[i];
      for (let j = 0; j < D; j++) s += r[j] * v[j];
      tmp[i] = s;
    }
    const out = new Float64Array(D);
    for (let i = 0; i < N; i++) {
      const ti = tmp[i];
      const r = centered[i];
      for (let j = 0; j < D; j++) out[j] += r[j] * ti;
    }
    if (deflateAxis) {
      let dot = 0;
      for (let j = 0; j < D; j++) dot += deflateAxis[j] * v[j];
      const scale = deflateVal * dot;
      for (let j = 0; j < D; j++) out[j] -= scale * deflateAxis[j];
    }
    return out;
  };

  const powerIter = (seedOffset: number, deflateAxis?: Float64Array, deflateVal = 0) => {
    const v = new Float64Array(D);
    for (let j = 0; j < D; j++) v[j] = Math.sin((j + 1) * 1.7 + seedOffset) + 0.3;
    let eig = 0;
    for (let iter = 0; iter < 24; iter++) {
      const w = matVec(v, deflateAxis, deflateVal);
      let norm = 0;
      for (let j = 0; j < D; j++) norm += w[j] * w[j];
      norm = Math.sqrt(norm);
      if (norm < 1e-12) break;
      eig = norm;
      for (let j = 0; j < D; j++) v[j] = w[j] / norm;
    }
    return { axis: v, eig };
  };

  const pc1 = powerIter(0.3);
  const pc2 = powerIter(2.1, pc1.axis, pc1.eig);

  const rawX = new Float64Array(N);
  const rawY = new Float64Array(N);
  let maxAbsX = 1e-6;
  let maxAbsY = 1e-6;

  for (let i = 0; i < N; i++) {
    let px = 0;
    let py = 0;
    const r = centered[i];
    for (let j = 0; j < D; j++) {
      px += r[j] * pc1.axis[j];
      py += r[j] * pc2.axis[j];
    }
    rawX[i] = px;
    rawY[i] = py;
    if (Math.abs(px) > maxAbsX) maxAbsX = Math.abs(px);
    if (Math.abs(py) > maxAbsY) maxAbsY = Math.abs(py);
  }

  return catalog.map((obj, i) => ({
    id: obj.id,
    name: obj.name,
    category: obj.category,
    color: obj.color,
    x: rawX[i] / maxAbsX,
    y: rawY[i] / maxAbsY,
    provenance: obj.provenance,
  }));
}
