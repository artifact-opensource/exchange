import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  CatalogObject,
  HarvesterCycleRecord,
  HarvesterSourceId,
  HarvesterSourceProgress,
  HarvesterStatus,
  ObjectDossier,
} from '../src/types/astronomy.ts';
import {
  enrichCatalogBodyMetadata,
  fetchGaiaDr3StarsPage,
  fetchJplCneosPage,
  fetchJplHorizonsSolPage,
  fetchJplSmallBodiesPage,
  fetchLiveObjectDossier,
  fetchNasaExoplanetPage,
  fetchNoaaSolarWeather,
  fetchOpenNgcDeepSkyPage,
  fetchSdssDr18Page,
  fetchSimbadExoticPage,
  fetchSolarSystemOpenDataEnrichment,
  type GaiaCursor,
  type HorizonsCursor,
  type JplCneosCursor,
  type JplSbdbCursor,
  type NasaExoCursor,
  type OpenNgcCursor,
  type SdssDr18Cursor,
  type SimbadCursor,
} from './astronomyIngestion.ts';

const DATA_DIR = path.join(process.cwd(), '.lighthouse-data');
if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {}
}
const STATE_FILE = path.join(DATA_DIR, 'progressive-harvester.json');


interface InternalSourceState {
  id: HarvesterSourceId;
  label: string;
  description: string;
  enabled: boolean;
  cooldownMinutes: number;
  cursor: Record<string, unknown>;
  cursorLabel: string;
  totalFetched: number;
  totalCycles: number;
  lastRunAt: string | null;
  nextEligibleAt: string | null;
  consecutiveErrors: number;
  lastStatus: 'idle' | 'success' | 'error' | 'exhausted';
  lastMessage?: string;
}

interface PersistedHarvesterBlob {
  enabled: boolean;
  intervalMinutes: number;
  roundRobinIndex: number;
  lastRunAt: string | null;
  totalCycles: number;
  totalHarvestedObjects: number;
  totalEnrichedPatches: number;
  totalHarvestedDossiers: number;
  sources: Record<HarvesterSourceId, InternalSourceState>;
  harvestedObjects: CatalogObject[];
  bodyPatches: Array<Partial<CatalogObject> & { id: string }>;
  harvestedDossiers: ObjectDossier[];
  recentCycles: HarvesterCycleRecord[];
}

function defaultSources(): Record<HarvesterSourceId, InternalSourceState> {
  return {
    gaia_dr3: {
      id: 'gaia_dr3',
      label: 'ESA Gaia DR3',
      description: '3D astrometric Milky Way stars (HEALPix full-sky sectors)',
      enabled: true,
      cooldownMinutes: 5,
      cursor: { sliceIndex: 0, maxMag: 11.5 },
      cursorLabel: 'HEALPix sector 0/46 (G < 11.5)',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    openngc_deepsky: {
      id: 'openngc_deepsky',
      label: 'GAVO OpenNGC',
      description: 'Nebulae, dark molecular dust clouds, SNRs, clusters & galaxies',
      enabled: true,
      cooldownMinutes: 5,
      cursor: { maxMajAxDeg: 90 },
      cursorLabel: 'Largest angular structures first',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    simbad_exotic: {
      id: 'simbad_exotic',
      label: 'CDS SIMBAD TAP',
      description: 'Black holes, quasars, H-II nebulae, pulsars & clusters',
      enabled: true,
      cooldownMinutes: 5,
      cursor: { maxNbref: 1000000 },
      cursorLabel: 'Most-cited objects first',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    sdss_dr18: {
      id: 'sdss_dr18',
      label: 'SDSS DR18 SkyServer',
      description: 'Spectroscopic high-z quasars (QSO) & cosmic-web galaxies',
      enabled: true,
      cooldownMinutes: 5,
      cursor: { lastSpecObjId: '0', mode: 'QSO' },
      cursorLabel: 'QSO & Galaxy cursor 0',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    nasa_exoplanets: {
      id: 'nasa_exoplanets',
      label: 'NASA Exoplanet Archive',
      description: 'Confirmed exoplanets & host stars (outward distance shells)',
      enabled: true,
      cooldownMinutes: 10,
      cursor: { minDistPc: 0 },
      cursorLabel: 'd > 0 ly',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    jpl_sbdb: {
      id: 'jpl_sbdb',
      label: 'NASA JPL SBDB',
      description: 'Main-belt asteroids, Trojans, Centaurs & TNOs',
      enabled: true,
      cooldownMinutes: 10,
      cursor: { offset: 0 },
      cursorLabel: 'offset 0',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    jpl_cneos: {
      id: 'jpl_cneos',
      label: 'NASA JPL CNEOS',
      description: 'Live Near-Earth Object close approaches + 3D Keplerian orbits',
      enabled: true,
      cooldownMinutes: 15,
      cursor: { offset: 0 },
      cursorLabel: 'queue 0',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    jpl_horizons: {
      id: 'jpl_horizons',
      label: 'NASA JPL Horizons',
      description: 'Current-epoch Sol System ephemerides + Ceres, Vesta, Eris & Halley',
      enabled: true,
      cooldownMinutes: 20,
      cursor: { index: 0 },
      cursorLabel: 'Sol planets & dwarf planets',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    wikidata_sol: {
      id: 'wikidata_sol',
      label: 'Wikidata OpenData',
      description: 'Surface gravity, density, escape velocity & axial tilt for Sol bodies',
      enabled: true,
      cooldownMinutes: 30,
      cursor: {},
      cursorLabel: '22 Sol bodies mapped',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    noaa_swpc: {
      id: 'noaa_swpc',
      label: 'NOAA SWPC Solar',
      description: 'Live GOES X-ray solar flares & active sunspot regions on Sol',
      enabled: true,
      cooldownMinutes: 15,
      cursor: {},
      cursorLabel: 'Live GOES telemetry',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
    body_enrichment: {
      id: 'body_enrichment',
      label: 'Body Gap-Filler',
      description: 'Fills missing per-body specs, Wikipedia, NASA images, NED & HiPS cutouts',
      enabled: true,
      cooldownMinutes: 5,
      cursor: { pointer: 0 },
      cursorLabel: 'Progressive body queue',
      totalFetched: 0,
      totalCycles: 0,
      lastRunAt: null,
      nextEligibleAt: null,
      consecutiveErrors: 0,
      lastStatus: 'idle',
    },
  };
}

const CATALOG_HARVEST_ORDER: HarvesterSourceId[] = [
  'gaia_dr3',
  'openngc_deepsky',
  'simbad_exotic',
  'sdss_dr18',
  'nasa_exoplanets',
  'jpl_sbdb',
  'jpl_cneos',
  'jpl_horizons',
  'wikidata_sol',
  'noaa_swpc',
];

export class ProgressiveAstronomyHarvester {
  private enabled = true;
  private intervalMinutes = 15;
  private roundRobinIndex = 0;
  private isRunning = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastRunAt: string | null = null;
  private nextRunAt: string | null = null;
  private totalCycles = 0;
  private totalHarvestedObjects = 0;
  private totalEnrichedPatches = 0;
  private totalHarvestedDossiers = 0;

  private sources: Record<HarvesterSourceId, InternalSourceState> = defaultSources();
  private harvestedObjects = new Map<string, CatalogObject>();
  private bodyPatches = new Map<string, Partial<CatalogObject> & { id: string }>();
  private harvestedDossiers = new Map<string, ObjectDossier>();
  private knownBodies = new Map<string, CatalogObject>();
  private recentCycles: HarvesterCycleRecord[] = [];

  constructor() {
    this.loadFromDisk();
    this.rescheduleTimer();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(STATE_FILE)) return;
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedHarvesterBlob>;
      if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
      if (typeof parsed.intervalMinutes === 'number' && Number.isFinite(parsed.intervalMinutes)) {
        this.intervalMinutes = Math.max(5, Math.min(240, parsed.intervalMinutes));
      }
      if (typeof parsed.roundRobinIndex === 'number') this.roundRobinIndex = parsed.roundRobinIndex;
      if (parsed.lastRunAt) this.lastRunAt = parsed.lastRunAt;
      if (typeof parsed.totalCycles === 'number') this.totalCycles = parsed.totalCycles;
      if (typeof parsed.totalHarvestedObjects === 'number') {
        this.totalHarvestedObjects = parsed.totalHarvestedObjects;
      }
      if (typeof parsed.totalEnrichedPatches === 'number') {
        this.totalEnrichedPatches = parsed.totalEnrichedPatches;
      }
      if (typeof parsed.totalHarvestedDossiers === 'number') {
        this.totalHarvestedDossiers = parsed.totalHarvestedDossiers;
      }
      if (parsed.sources) {
        const defs = defaultSources();
        for (const key of Object.keys(defs) as HarvesterSourceId[]) {
          if (parsed.sources[key]) {
            this.sources[key] = { ...defs[key], ...parsed.sources[key] };
          }
        }
      }
      for (const obj of parsed.harvestedObjects || []) {
        if (obj?.id) {
          this.harvestedObjects.set(obj.id, obj);
          this.knownBodies.set(obj.id, obj);
        }
      }
      for (const patch of parsed.bodyPatches || []) {
        if (patch?.id) this.bodyPatches.set(patch.id, patch);
      }
      for (const dos of parsed.harvestedDossiers || []) {
        if (dos?.id) {
          // Discard partial stub dossiers (e.g. legacy NOAA-only sol-sun without NASA images/Wikipedia extract)
          if (dos.id === 'sol-sun' && !dos.wikipediaExtract && (!dos.nasaImages || dos.nasaImages.length === 0)) {
            continue;
          }
          this.harvestedDossiers.set(dos.id, dos);
        }
      }
      if (Array.isArray(parsed.recentCycles)) {
        this.recentCycles = parsed.recentCycles.slice(0, 30);
      }
    } catch {
      // Start fresh if cached JSON is absent or malformed
    }
  }

  private saveToDisk(): void {
    try {
      const blob: PersistedHarvesterBlob = {
        enabled: this.enabled,
        intervalMinutes: this.intervalMinutes,
        roundRobinIndex: this.roundRobinIndex,
        lastRunAt: this.lastRunAt,
        totalCycles: this.totalCycles,
        totalHarvestedObjects: this.totalHarvestedObjects,
        totalEnrichedPatches: this.totalEnrichedPatches,
        totalHarvestedDossiers: this.totalHarvestedDossiers,
        sources: this.sources,
        harvestedObjects: Array.from(this.harvestedObjects.values()).slice(-2500),
        bodyPatches: Array.from(this.bodyPatches.values()),
        harvestedDossiers: Array.from(this.harvestedDossiers.values()).slice(-300),
        recentCycles: this.recentCycles.slice(0, 30),
      };
      const tmpPath = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(blob), 'utf-8');
      fs.renameSync(tmpPath, STATE_FILE);
    } catch {
      // Non-fatal cache write failure
    }
  }

  public registerClientCatalog(objects: CatalogObject[]): void {
    for (const obj of objects) {
      if (obj?.id && !this.knownBodies.has(obj.id)) {
        this.knownBodies.set(obj.id, obj);
      }
    }
  }

  public configure(opts: {
    enabled?: boolean;
    intervalMinutes?: number;
    sourceEnabled?: Partial<Record<HarvesterSourceId, boolean>>;
  }): HarvesterStatus {
    if (typeof opts.enabled === 'boolean') this.enabled = opts.enabled;
    if (typeof opts.intervalMinutes === 'number' && Number.isFinite(opts.intervalMinutes)) {
      this.intervalMinutes = Math.max(5, Math.min(240, Math.round(opts.intervalMinutes)));
    }
    if (opts.sourceEnabled) {
      for (const [k, v] of Object.entries(opts.sourceEnabled)) {
        const src = this.sources[k as HarvesterSourceId];
        if (src && typeof v === 'boolean') {
          src.enabled = v;
        }
      }
    }
    this.rescheduleTimer();
    this.saveToDisk();
    return this.getStatus();
  }

  private rescheduleTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.enabled) {
      this.nextRunAt = null;
      return;
    }
    const intervalMs = this.intervalMinutes * 60 * 1000;
    this.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
    this.timer = setInterval(() => {
      this.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
      void this.runProgressiveBatch('scheduled');
    }, intervalMs);
  }

  private isEligible(src: InternalSourceState, ignoreCooldown = false): boolean {
    if (!src.enabled) return false;
    if (ignoreCooldown || !src.nextEligibleAt) return true;
    return Date.now() >= new Date(src.nextEligibleAt).getTime();
  }

  private recordObjectAddition(obj: CatalogObject): boolean {
    const existed = this.harvestedObjects.has(obj.id) || this.knownBodies.has(obj.id);
    this.harvestedObjects.set(obj.id, obj);
    this.knownBodies.set(obj.id, obj);
    return !existed;
  }

  private mergePatch(patch: Partial<CatalogObject> & { id: string }): void {
    const prev = this.bodyPatches.get(patch.id) || { id: patch.id };
    const merged = { ...prev, ...patch };
    this.bodyPatches.set(patch.id, merged);

    const existingBody = this.knownBodies.get(patch.id);
    if (existingBody) {
      this.knownBodies.set(patch.id, { ...existingBody, ...patch });
    }
    const existingHarvested = this.harvestedObjects.get(patch.id);
    if (existingHarvested) {
      this.harvestedObjects.set(patch.id, { ...existingHarvested, ...patch });
    }
  }

  public async runSourceStep(
    sourceId: HarvesterSourceId,
    trigger: 'scheduled' | 'manual' = 'manual'
  ): Promise<{
    addedObjects: CatalogObject[];
    patches: Array<Partial<CatalogObject> & { id: string }>;
    dossiers: ObjectDossier[];
    record: HarvesterCycleRecord;
  }> {
    const src = this.sources[sourceId];
    if (!src) throw new Error(`Unknown harvester source: ${sourceId}`);

    const started = Date.now();
    const nowIso = new Date().toISOString();
    const addedObjects: CatalogObject[] = [];
    const patches: Array<Partial<CatalogObject> & { id: string }> = [];
    const dossiers: ObjectDossier[] = [];
    let message = '';

    try {
      if (sourceId === 'gaia_dr3') {
        const res = await fetchGaiaDr3StarsPage(18, src.cursor as unknown as GaiaCursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const o of res.objects) {
          if (this.recordObjectAddition(o)) addedObjects.push(o);
        }
        src.lastStatus = res.exhausted ? 'exhausted' : 'success';
        message = `Gaia DR3: +${addedObjects.length} new 3D stars (${res.cursorLabel})`;
      } else if (sourceId === 'openngc_deepsky') {
        const res = await fetchOpenNgcDeepSkyPage(14, src.cursor as unknown as OpenNgcCursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const o of res.objects) {
          if (this.recordObjectAddition(o)) addedObjects.push(o);
        }
        src.lastStatus = res.exhausted ? 'exhausted' : 'success';
        message = `OpenNGC: +${addedObjects.length} nebulae/clouds/galaxies (${res.cursorLabel})`;
      } else if (sourceId === 'simbad_exotic') {
        const res = await fetchSimbadExoticPage(14, src.cursor as unknown as SimbadCursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const o of res.objects) {
          if (this.recordObjectAddition(o)) addedObjects.push(o);
        }
        src.lastStatus = res.exhausted ? 'exhausted' : 'success';
        message = `SIMBAD TAP: +${addedObjects.length} exotic & deep-sky objects (${res.cursorLabel})`;
      } else if (sourceId === 'sdss_dr18') {
        const res = await fetchSdssDr18Page(12, src.cursor as unknown as SdssDr18Cursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const o of res.objects) {
          if (this.recordObjectAddition(o)) addedObjects.push(o);
        }
        src.lastStatus = res.exhausted ? 'exhausted' : 'success';
        message = `SDSS DR18: +${addedObjects.length} quasars & galaxies (${res.cursorLabel})`;
      } else if (sourceId === 'nasa_exoplanets') {
        const res = await fetchNasaExoplanetPage(14, src.cursor as unknown as NasaExoCursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const o of res.objects) {
          if (this.recordObjectAddition(o)) addedObjects.push(o);
        }
        src.lastStatus = res.exhausted ? 'exhausted' : 'success';
        message = `NASA Exoplanet Archive: +${addedObjects.length} hosts & planets (${res.cursorLabel})`;
      } else if (sourceId === 'jpl_sbdb') {
        const res = await fetchJplSmallBodiesPage(12, src.cursor as unknown as JplSbdbCursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const o of res.objects) {
          if (this.recordObjectAddition(o)) addedObjects.push(o);
        }
        src.lastStatus = res.exhausted ? 'exhausted' : 'success';
        message = `JPL SBDB: +${addedObjects.length} asteroids/TNOs (${res.cursorLabel})`;
      } else if (sourceId === 'jpl_cneos') {
        const res = await fetchJplCneosPage(5, src.cursor as unknown as JplCneosCursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const o of res.objects) {
          if (this.recordObjectAddition(o)) addedObjects.push(o);
        }
        src.lastStatus = res.exhausted ? 'exhausted' : 'success';
        message = `JPL CNEOS: +${addedObjects.length} live NEO close-approach orbits (${res.cursorLabel})`;
      } else if (sourceId === 'jpl_horizons') {
        const res = await fetchJplHorizonsSolPage(4, src.cursor as unknown as HorizonsCursor);
        src.cursor = res.nextCursor as unknown as Record<string, unknown>;
        src.cursorLabel = res.cursorLabel;
        for (const item of res.patches) {
          const patch: Partial<CatalogObject> & { id: string } = {
            id: item.id,
            orbit: item.orbit,
          };
          this.mergePatch(patch);
          patches.push(patch);
          if (item.missingCandidate && this.recordObjectAddition(item.missingCandidate)) {
            addedObjects.push(item.missingCandidate);
          }
        }
        src.lastStatus = 'success';
        message = `JPL Horizons: updated ${patches.length} Sol ephemerides (+${addedObjects.length} bodies)`;
      } else if (sourceId === 'wikidata_sol') {
        const wdPatches = await fetchSolarSystemOpenDataEnrichment();
        for (const wp of wdPatches) {
          const patch: Partial<CatalogObject> & { id: string } = {
            id: wp.id,
            gravityMs2: wp.gravityMs2,
            densityGcm3: wp.densityGcm3,
            escapeVelocityKmS: wp.escapeVelocityKmS,
            axialTiltDeg: wp.axialTiltDeg,
            discoveryYear: wp.discoveryYear,
          };
          this.mergePatch(patch);
          patches.push(patch);
        }
        src.cursorLabel = `${wdPatches.length} bodies synced`;
        src.lastStatus = 'success';
        message = `Wikidata OpenData: enriched ${patches.length} Sol planets/moons`;
      } else if (sourceId === 'noaa_swpc') {
        const weather = await fetchNoaaSolarWeather();
        if (weather) {
          const existingSol = this.harvestedDossiers.get('sol-sun');
          const needsFullHydration =
            !existingSol || !existingSol.wikipediaExtract || !existingSol.nasaImages || existingSol.nasaImages.length === 0;
          const baseSol = needsFullHydration
            ? await fetchLiveObjectDossier({ id: 'sol-sun', name: 'Sol', category: 'star_solar' }).catch(() => null)
            : existingSol;
          const solDossier: ObjectDossier = {
            ...(baseSol || {
              id: 'sol-sun',
              objectName: 'Sol',
              nasaImages: [],
              sources: ['NOAA SWPC Live Solar'],
            }),
            solarWeather: weather,
            sources: Array.from(new Set([...(baseSol?.sources || []), 'NOAA SWPC Live Solar'])),
            fetchedAt: nowIso,
          };
          this.harvestedDossiers.set('sol-sun', solDossier);
          dossiers.push(solDossier);
          src.cursorLabel = `Flare ${weather.latestFlareClass || 'Quiet'} · ${
            weather.activeRegionsCount ?? 0
          } ARs`;
          message = `NOAA SWPC: Sol flare ${weather.latestFlareClass || 'calm'}, ${
            weather.activeRegionsCount ?? 0
          } sunspot regions`;
        } else {
          message = 'NOAA SWPC: no active solar telemetry returned';
        }
        src.lastStatus = 'success';
      } else if (sourceId === 'body_enrichment') {
        // Pick up to 2 known bodies missing dossiers or missing physical specs (prioritizing named non-generic bodies first)
        const candidates = Array.from(this.knownBodies.values()).filter((obj) => {
          const hasDossier = this.harvestedDossiers.has(obj.id);
          const missingPhys =
            (obj.category === 'planet' || obj.category === 'moon' || obj.category === 'dwarf_planet') &&
            obj.gravityMs2 === undefined;
          const missingRedshift =
            (obj.category === 'quasar' || obj.category === 'extragalactic') && obj.redshift === undefined;
          return !hasDossier || missingPhys || missingRedshift;
        });

        // Sort so named objects come before raw Gaia DR3 / SDSS numeric streams
        candidates.sort((a, b) => {
          const aRaw = /^(Gaia DR3 |SDSS )/.test(a.name) ? 1 : 0;
          const bRaw = /^(Gaia DR3 |SDSS )/.test(b.name) ? 1 : 0;
          return aRaw - bRaw;
        });

        const batch = candidates.slice(0, 2);
        for (const body of batch) {
          try {
            const { patch, dossier } = await enrichCatalogBodyMetadata(body);
            this.harvestedDossiers.set(dossier.id, dossier);
            dossiers.push(dossier);
            if (Object.keys(patch).length > 1) {
              this.mergePatch(patch);
              patches.push(patch);
            }
          } catch {
            // Skip single candidate failure politely
          }
        }
        src.cursorLabel = `${candidates.length} bodies queued`;
        src.lastStatus = 'success';
        message =
          batch.length > 0
            ? `Gap-Filler: enriched ${batch.map((b) => b.name).join(', ')} (${dossiers.length} dossiers, ${patches.length} patches)`
            : 'All known bodies have cached dossiers';
      }

      src.totalFetched += addedObjects.length + patches.length + dossiers.length;
      src.totalCycles += 1;
      src.lastRunAt = nowIso;
      src.consecutiveErrors = 0;
      src.nextEligibleAt = new Date(Date.now() + src.cooldownMinutes * 60 * 1000).toISOString();
      src.lastMessage = message;

      this.totalHarvestedObjects += addedObjects.length;
      this.totalEnrichedPatches += patches.length;
      this.totalHarvestedDossiers += dossiers.length;

      const record: HarvesterCycleRecord = {
        id: `harv-${Date.now()}-${sourceId}`,
        timestamp: nowIso,
        trigger,
        sourceId,
        sourceLabel: src.label,
        addedCount: addedObjects.length,
        enrichedCount: patches.length,
        dossiersCachedCount: dossiers.length,
        status: 'success',
        message,
        durationMs: Date.now() - started,
      };
      this.recentCycles = [record, ...this.recentCycles].slice(0, 30);
      this.saveToDisk();
      return { addedObjects, patches, dossiers, record };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : `Harvester error on ${src.label}`;
      src.consecutiveErrors += 1;
      const backoffMinutes = Math.min(60, src.cooldownMinutes * Math.pow(2, src.consecutiveErrors - 1));
      src.lastRunAt = nowIso;
      src.nextEligibleAt = new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString();
      src.lastStatus = 'error';
      src.lastMessage = errMsg;

      const record: HarvesterCycleRecord = {
        id: `harv-err-${Date.now()}-${sourceId}`,
        timestamp: nowIso,
        trigger,
        sourceId,
        sourceLabel: src.label,
        addedCount: 0,
        enrichedCount: 0,
        dossiersCachedCount: 0,
        status: 'error',
        message: `${errMsg} (backoff ${backoffMinutes}m)`,
        durationMs: Date.now() - started,
      };
      this.recentCycles = [record, ...this.recentCycles].slice(0, 30);
      this.saveToDisk();
      throw err;
    }
  }

  /**
   * Executes one rate-limited progressive harvest step:
   * picks the next 2 eligible catalog streams in round-robin order + 1 body gap-filler pass.
   */
  public async runProgressiveBatch(
    trigger: 'scheduled' | 'manual' = 'manual',
    ignoreCooldown = false
  ): Promise<{
    addedObjects: CatalogObject[];
    patches: Array<Partial<CatalogObject> & { id: string }>;
    dossiers: ObjectDossier[];
    records: HarvesterCycleRecord[];
    status: HarvesterStatus;
  }> {
    if (this.isRunning) {
      throw new Error('A progressive harvest batch is already running.');
    }
    this.isRunning = true;
    const started = Date.now();
    const addedObjects: CatalogObject[] = [];
    const patches: Array<Partial<CatalogObject> & { id: string }> = [];
    const dossiers: ObjectDossier[] = [];
    const records: HarvesterCycleRecord[] = [];

    try {
      const pickedSources: HarvesterSourceId[] = [];
      for (let i = 0; i < CATALOG_HARVEST_ORDER.length && pickedSources.length < 2; i++) {
        const idx = (this.roundRobinIndex + i) % CATALOG_HARVEST_ORDER.length;
        const candidateId = CATALOG_HARVEST_ORDER[idx];
        if (this.isEligible(this.sources[candidateId], ignoreCooldown)) {
          pickedSources.push(candidateId);
          this.roundRobinIndex = (idx + 1) % CATALOG_HARVEST_ORDER.length;
        }
      }

      if (this.isEligible(this.sources.body_enrichment, ignoreCooldown)) {
        pickedSources.push('body_enrichment');
      }

      for (const sId of pickedSources) {
        try {
          const res = await this.runSourceStep(sId, trigger);
          addedObjects.push(...res.addedObjects);
          patches.push(...res.patches);
          dossiers.push(...res.dossiers);
          records.push(res.record);
        } catch (err) {
          records.push({
            id: `harv-fail-${Date.now()}-${sId}`,
            timestamp: new Date().toISOString(),
            trigger,
            sourceId: sId,
            sourceLabel: this.sources[sId].label,
            addedCount: 0,
            enrichedCount: 0,
            dossiersCachedCount: 0,
            status: 'error',
            message: err instanceof Error ? err.message : 'Step failed',
            durationMs: Date.now() - started,
          });
        }
      }

      this.lastRunAt = new Date().toISOString();
      this.totalCycles += 1;
      this.saveToDisk();
      return { addedObjects, patches, dossiers, records, status: this.getStatus() };
    } finally {
      this.isRunning = false;
    }
  }

  public getSyncPayload(): {
    objects: CatalogObject[];
    patches: Array<Partial<CatalogObject> & { id: string }>;
    dossiers: ObjectDossier[];
    status: HarvesterStatus;
  } {
    return {
      objects: Array.from(this.harvestedObjects.values()),
      patches: Array.from(this.bodyPatches.values()),
      dossiers: Array.from(this.harvestedDossiers.values()),
      status: this.getStatus(),
    };
  }

  public getStatus(): HarvesterStatus {
    const sourcesList: HarvesterSourceProgress[] = Object.values(this.sources).map((s) => ({
      id: s.id,
      label: s.label,
      description: s.description,
      enabled: s.enabled,
      cursorLabel: s.cursorLabel,
      totalFetched: s.totalFetched,
      totalCycles: s.totalCycles,
      cooldownMinutes: s.cooldownMinutes,
      lastRunAt: s.lastRunAt,
      nextEligibleAt: s.nextEligibleAt,
      lastStatus: s.lastStatus,
      lastMessage: s.lastMessage,
    }));

    return {
      enabled: this.enabled,
      intervalMinutes: this.intervalMinutes,
      isRunning: this.isRunning,
      lastRunAt: this.lastRunAt,
      nextRunAt: this.nextRunAt,
      totalCycles: this.totalCycles,
      totalHarvestedObjects: this.totalHarvestedObjects,
      totalEnrichedPatches: this.totalEnrichedPatches,
      totalHarvestedDossiers: this.totalHarvestedDossiers,
      sources: sourcesList,
      recentCycles: this.recentCycles,
    };
  }
}

export const progressiveHarvester = new ProgressiveAstronomyHarvester();
