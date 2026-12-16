import { GoogleGenAI, Type } from '@google/genai';
import type { AgentFocusDomain, CatalogCategory, CatalogObject } from '../src/types/astronomy.ts';

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to enable embeddings, RAG synthesis, and the catalog expansion agent.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

const VALID_CATEGORIES = new Set<CatalogCategory>([
  'planet',
  'dwarf_planet',
  'moon',
  'minor_body',
  'nearby_star',
  'exoplanet_host',
  'exoplanet',
  'black_hole',
  'quasar',
  'nebula',
  'gas_field',
  'pulsar',
  'supernova_remnant',
  'deep_sky',
  'extragalactic',
]);

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

/** Generate dense semantic vectors using gemini-embedding-2 */
export async function embedDocuments(texts: string[]): Promise<number[][]> {
  const ai = getGeminiClient();
  const vectors: number[][] = [];
  const batchSize = 20;

  for (let i = 0; i < texts.length; i += batchSize) {
    const chunk = texts.slice(i, i + batchSize);
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: chunk,
    });
    const embeddings = result.embeddings || [];
    if (embeddings.length !== chunk.length) {
      throw new Error(`Embedding count mismatch: expected ${chunk.length}, got ${embeddings.length}`);
    }
    for (const emb of embeddings) {
      vectors.push(Array.from(emb.values || []));
    }
  }

  return vectors;
}

/** Answer a scientific RAG question strictly grounded in retrieved IndexedDB catalog entries */
export async function synthesizeRagResponse(
  query: string,
  retrieved: Array<{
    id: string;
    name: string;
    category: CatalogCategory;
    score: number;
    document: string;
  }>
): Promise<{ answer: string; model: string }> {
  const contextBlock = retrieved
    .map(
      (r, idx) =>
        `[${idx + 1}] ${r.name} (category=${r.category}, similarity=${(r.score * 100).toFixed(1)}%): ${r.document}`
    )
    .join('\n');

  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `User question: ${query}\n\nRetrieved in-house IndexedDB catalog entries:\n${contextBlock}`,
      config: {
        systemInstruction:
          'You are an astrophysics research assistant attached to the Lighthouse Observable Universe Scale Explorer. Answer concisely (3-6 sentences) using exact numbers, coordinates, and physical parameters grounded strictly in the retrieved catalog entries. Cite object names inline and clearly note if a detail lies outside the retrieved records.',
      },
    });

    const answer = (response.text || '').trim();
    if (answer) {
      return { answer, model: 'gemini-4-hydrogen' };
    }
  } catch {
    // Fall back to deterministic synthesis grounded strictly in retrieved IndexedDB catalog records
  }

  const lead = retrieved.slice(0, 3);
  const summaryLines = lead.map(
    (r) => `${r.name} (${r.category.replace(/_/g, ' ')}, ${(r.score * 100).toFixed(0)}% match): ${r.document.slice(0, 220)}`
  );
  return {
    answer: `Grounded catalog retrieval for "${query}" matched ${retrieved.length} objects. ${summaryLines.join(' · ')}`,
    model: 'catalog-rag-deterministic',
  };
}

const DOMAIN_INSTRUCTIONS: Record<AgentFocusDomain, string> = {
  auto_balance:
    'Select a balanced mix of real, scientifically notable astronomical objects missing from the existing catalog: 1 black hole or quasar, 1 volumetric nebula, molecular gas field, or pulsar/SNR inside the Milky Way, 1 confirmed exoplanet host star with its orbiting exoplanet, and 1 Sol System minor body or notable extragalactic system.',
  habitable_exoplanets:
    'Select real, confirmed exoplanet systems (e.g., Kepler-186, LHS 1140, TOI-700, GJ 667 C, K2-18, Ross 128, Teegarden’s Star, HR 8799). Return both the exoplanet_host star (with accurate RA/Dec/distance) AND its premier exoplanet (with parentName matching the host star name and accurate semiMajorAxisAu & periodDays).',
  black_holes_quasars:
    'Select real stellar-mass black holes, supermassive black holes, blazars, and quasars missing from the catalog (e.g., Cygnus X-3, V404 Cygni, GRS 1915+105, Holmberg 15A, IC 1101 Core, OJ 287, PKS 2155-304, APM 08279+5255, ULAS J1342+0928) using category "black_hole" or "quasar", with accurate J2000 RA/Dec/distanceLy, massValue in M_sun, optional redshift z, and hasJet boolean.',
  nebulae_pulsars:
    'Select real emission nebulae, planetary nebulae, dark molecular gas clouds, millisecond pulsars, magnetars, and supernova remnants missing from the catalog (e.g., Lagoon Nebula M8, Rosette Nebula, Cat’s Eye Nebula, Tarantula Nebula, Taurus Molecular Cloud, Pipe Nebula, PSR B1919+21, Geminga, SGR 1806-20, Tycho’s Supernova Remnant) using categories "nebula", "gas_field", "pulsar", or "supernova_remnant".',
  deep_sky_nebulae:
    'Select real Milky Way deep-sky objects missing from the catalog: emission nebulae, planetary nebulae, supernova remnants, globular clusters, pulsars, or molecular clouds with accurate J2000 RA (hours), Dec (deg), and distance in light-years.',
  extragalactic_clusters:
    'Select real extragalactic galaxies, active galactic nuclei, quasars, and galaxy superclusters missing from the catalog (e.g., Triangulum Galaxy M33, Sombrero Galaxy M104, Whirlpool Galaxy M51, Centaurus A, Perseus Cluster, Shapley Supercluster, Bullet Cluster) with accurate J2000 RA (hours), Dec (deg), and distance in light-years.',
  solar_minor_bodies:
    'Select real Sol System dwarf planets, major main-belt asteroids, centaurs, comets, or trans-Neptunian objects missing from the catalog (e.g., Ceres, Vesta, Pallas, Eris, Makemake, Haumea, Sedna, Halley’s Comet, Bennu, Apophis, Quaoar) with accurate 3D J2000 Keplerian orbital elements (semiMajorAxisAu, eccentricity, periodYears, inclinationDeg, ascendingNodeDeg, argPeriapsisDeg).',
};

/** Autonomous Gemini agent cycle that discovers scientifically verified objects to expand the catalog */
export async function runGeminiCatalogExpansion(
  existingNames: string[],
  domain: AgentFocusDomain,
  batchCount = 4
): Promise<CatalogObject[]> {
  const ai = getGeminiClient();
  const safeCount = Math.min(Math.max(batchCount, 1), 6);
  const existingPreview = existingNames.slice(-140).join(', ');

  const prompt = `Expand the Lighthouse in-house astronomical catalog with ${safeCount} real, empirically observed astronomical objects that are NOT already in the catalog.

Focus strategy: ${DOMAIN_INSTRUCTIONS[domain]}

Existing catalog names to AVOID duplicating:
${existingPreview}

Rules:
- Every object MUST be a real astronomical object from established catalogs (IAU, Gaia DR3, NASA Exoplanet Archive, JPL SBDB, Messier, NGC, NED).
- Use realistic J2000 equatorial coordinates (raHours 0..24, decDeg -90..90, distanceLy > 0) for stars, exoplanet_host, deep_sky, and extragalactic entries.
- Use realistic 3D Keplerian orbital elements for minor_body, dwarf_planet, and exoplanet entries.
- If emitting an exoplanet, also include its exoplanet_host star in the same batch (unless the host is already in the existing catalog), and set parentName to the exact host star name.
- Provide concise, high-precision astrophysical summaries and relevant lowercase tags.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are an autonomous astronomical catalog curator. Output strictly valid JSON matching the schema containing only real, empirically documented celestial objects.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            category: {
              type: Type.STRING,
              description:
                'One of: minor_body, dwarf_planet, nearby_star, exoplanet_host, exoplanet, black_hole, quasar, nebula, gas_field, pulsar, supernova_remnant, deep_sky, extragalactic',
            },
            parentName: {
              type: Type.STRING,
              description: 'Exact name of parent host star for exoplanet, or "Sol" for minor_body/dwarf_planet',
            },
            color: { type: Type.STRING, description: 'Hex color string like #88c0ff' },
            secondaryColor: { type: Type.STRING, description: 'Optional secondary emission hex color' },
            spectralClass: { type: Type.STRING },
            raHours: { type: Type.NUMBER },
            decDeg: { type: Type.NUMBER },
            distanceLy: { type: Type.NUMBER },
            semiMajorAxisAu: { type: Type.NUMBER },
            eccentricity: { type: Type.NUMBER },
            periodYears: { type: Type.NUMBER },
            periodDays: { type: Type.NUMBER },
            inclinationDeg: { type: Type.NUMBER },
            ascendingNodeDeg: { type: Type.NUMBER },
            argPeriapsisDeg: { type: Type.NUMBER },
            massValue: { type: Type.NUMBER },
            massUnit: { type: Type.STRING, description: 'M_earth, M_sun, or M_jup' },
            radiusValue: { type: Type.NUMBER },
            radiusUnit: { type: Type.STRING, description: 'km, R_earth, R_sun, or ly' },
            temperatureK: { type: Type.NUMBER },
            luminositySolar: { type: Type.NUMBER },
            redshift: { type: Type.NUMBER },
            hasJet: { type: Type.BOOLEAN },
            spinPeriodMs: { type: Type.NUMBER },
            discoveryYear: { type: Type.INTEGER },
            summary: { type: Type.STRING },
            tags: { type: Type.ARRAY, items: { type: Type.STRING } },
            source: { type: Type.STRING },
          },
          required: ['name', 'category', 'color', 'summary', 'tags', 'source'],
        },
      },
    },
  });

  const rawText = (response.text || '[]').trim();
  const parsed = JSON.parse(rawText) as Array<Record<string, unknown>>;
  if (!Array.isArray(parsed)) {
    throw new Error('Gemini expansion agent returned malformed JSON payload.');
  }

  const existingLower = new Set(existingNames.map((n) => n.toLowerCase()));
  const now = new Date().toISOString();
  const created: CatalogObject[] = [];
  const createdNameToId = new Map<string, string>();

  // First pass: instantiate IDs
  for (const row of parsed) {
    const name = String(row.name || '').trim();
    if (!name || existingLower.has(name.toLowerCase())) continue;

    const rawCat = String(row.category || 'deep_sky') as CatalogCategory;
    const category: CatalogCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'deep_sky';

    const prefix =
      category === 'exoplanet'
        ? 'exo'
        : category === 'minor_body' || category === 'dwarf_planet'
        ? 'sol'
        : category === 'black_hole'
        ? 'bh'
        : category === 'quasar'
        ? 'qso'
        : category === 'nebula'
        ? 'neb'
        : category === 'gas_field'
        ? 'gas'
        : category === 'pulsar'
        ? 'psr'
        : category === 'supernova_remnant'
        ? 'snr'
        : category === 'extragalactic'
        ? 'gal'
        : category === 'deep_sky'
        ? 'dso'
        : 'star';
    const id = `${prefix}-${slugify(name)}`;
    createdNameToId.set(name.toLowerCase(), id);

    const hasCoords =
      typeof row.raHours === 'number' &&
      typeof row.decDeg === 'number' &&
      typeof row.distanceLy === 'number' &&
      Number.isFinite(row.distanceLy) &&
      row.distanceLy > 0;

    const hasOrbit =
      typeof row.semiMajorAxisAu === 'number' &&
      Number.isFinite(row.semiMajorAxisAu) &&
      row.semiMajorAxisAu > 0;

    const visualStyle: CatalogObject['visualStyle'] =
      category === 'black_hole'
        ? 'black_hole'
        : category === 'quasar'
        ? 'quasar'
        : category === 'nebula'
        ? 'nebula'
        : category === 'gas_field'
        ? 'gas_cloud'
        : category === 'pulsar'
        ? 'pulsar'
        : category === 'supernova_remnant'
        ? 'snr'
        : category === 'extragalactic'
        ? 'galaxy'
        : category === 'deep_sky'
        ? 'nebula'
        : category === 'nearby_star' || category === 'exoplanet_host'
        ? 'star'
        : category === 'minor_body' || category === 'dwarf_planet'
        ? 'icy'
        : 'terrestrial';

    const color =
      typeof row.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(row.color) ? row.color : '#7dd3fc';
    const secondaryColor =
      typeof row.secondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(row.secondaryColor)
        ? row.secondaryColor
        : undefined;

    const massUnit =
      row.massUnit === 'M_sun' || row.massUnit === 'M_jup' || row.massUnit === 'M_earth'
        ? row.massUnit
        : undefined;
    const radiusUnit =
      row.radiusUnit === 'km' || row.radiusUnit === 'R_earth' || row.radiusUnit === 'R_sun' || row.radiusUnit === 'ly'
        ? row.radiusUnit
        : undefined;

    const periodDays =
      typeof row.periodDays === 'number' && row.periodDays > 0 ? row.periodDays : undefined;
    const periodYears =
      typeof row.periodYears === 'number' && row.periodYears > 0
        ? row.periodYears
        : periodDays
        ? periodDays / 365.25
        : hasOrbit
        ? Math.sqrt(Math.pow(Number(row.semiMajorAxisAu), 3))
        : 1;

    const item: CatalogObject = {
      id,
      name,
      category,
      parentId:
        category === 'minor_body' || category === 'dwarf_planet'
          ? 'sol-sun'
          : undefined,
      color,
      secondaryColor,
      spectralClass: typeof row.spectralClass === 'string' ? row.spectralClass : undefined,
      coords: hasCoords
        ? {
            raHours: ((Number(row.raHours) % 24) + 24) % 24,
            decDeg: Math.max(-90, Math.min(90, Number(row.decDeg))),
            distanceLy: Number(row.distanceLy),
          }
        : undefined,
      orbit: hasOrbit
        ? {
            semiMajorAxisAu: Number(row.semiMajorAxisAu),
            eccentricity: Math.max(0, Math.min(0.95, Number(row.eccentricity) || 0.05)),
            periodYears,
            periodDays,
            inclinationDeg: Math.max(0, Math.min(180, Number(row.inclinationDeg) || 1.5)),
            ascendingNodeDeg: Number(row.ascendingNodeDeg) || 45,
            argPeriapsisDeg: Number(row.argPeriapsisDeg) || 90,
            meanAnomalyRad: Math.random() * Math.PI * 2,
          }
        : undefined,
      massValue: typeof row.massValue === 'number' && row.massValue > 0 ? row.massValue : undefined,
      massUnit,
      radiusValue: typeof row.radiusValue === 'number' && row.radiusValue > 0 ? row.radiusValue : undefined,
      radiusUnit,
      temperatureK: typeof row.temperatureK === 'number' && row.temperatureK > 0 ? row.temperatureK : undefined,
      luminositySolar:
        typeof row.luminositySolar === 'number' && row.luminositySolar > 0 ? row.luminositySolar : undefined,
      redshift: typeof row.redshift === 'number' && row.redshift > 0 ? Number(row.redshift.toFixed(4)) : undefined,
      hasJet: typeof row.hasJet === 'boolean' ? row.hasJet : category === 'quasar' || category === 'pulsar',
      spinPeriodMs: typeof row.spinPeriodMs === 'number' && row.spinPeriodMs > 0 ? row.spinPeriodMs : undefined,
      visualStyle,
      discoveryYear: typeof row.discoveryYear === 'number' ? row.discoveryYear : undefined,
      summary: String(row.summary || '').slice(0, 420),
      tags: Array.isArray(row.tags)
        ? row.tags.slice(0, 8).map((t) => String(t).toLowerCase().trim()).filter(Boolean)
        : [category],
      provenance: 'gemini_agent',
      source: `Gemini Agent · ${String(row.source || 'IAU / Astrophysics Reference')}`,
      ingestedAt: now,
    };

    // Resolve exoplanet parentId if host was generated in this batch
    if (category === 'exoplanet' && typeof row.parentName === 'string' && row.parentName.trim()) {
      const pLower = row.parentName.trim().toLowerCase();
      item.parentId = createdNameToId.get(pLower) || `star-${slugify(row.parentName)}`;
    }

    existingLower.add(name.toLowerCase());
    created.push(item);
  }

  // Second pass: ensure exoplanets link cleanly if host came after planet in array
  for (const item of created) {
    if (item.category === 'exoplanet' && item.parentId) {
      const host = created.find((c) => c.id === item.parentId);
      if (host && host.coords && !item.coords) {
        item.coords = host.coords;
      }
    }
  }

  return created;
}
