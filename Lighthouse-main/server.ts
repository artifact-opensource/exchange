import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AgentFocusDomain,
  CatalogCategory,
  CatalogObject,
  HarvesterSourceId,
} from './src/types/astronomy.ts';
import { embedDocuments, synthesizeRagResponse } from './server/geminiService.ts';
import { fetchLiveObjectDossier } from './server/astronomyIngestion.ts';
import { catalogCronAgent } from './server/cronAgent.ts';
import { progressiveHarvester } from './server/progressiveHarvester.ts';
import {
  analyzeDocumentationGaps,
  autoFillDocumentationGaps,
  bumpVersionAndChangelog,
  docsAutomationScheduler,
  readSafeDocFile,
  type SemVerBumpLevel,
} from './server/docsAutomation.ts';
import { requireMaintainerAuth } from './server/docsAuthMiddleware.ts';

const ALLOWED_BUMPS = new Set<SemVerBumpLevel>(['none', 'auto', 'patch', 'minor', 'major']);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_DOMAINS = new Set<AgentFocusDomain>([
  'auto_balance',
  'habitable_exoplanets',
  'black_holes_quasars',
  'nebulae_pulsars',
  'deep_sky_nebulae',
  'extragalactic_clusters',
  'solar_minor_bodies',
]);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '2mb' }));

  // Health & runtime capabilities
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      cronEnabled: catalogCronAgent.getStatus().enabled,
    });
  });

  // 1. Gemini Embeddings endpoint (gemini-embedding-2) for client IndexedDB RAG vector store
  app.post('/api/rag/embed', async (req, res) => {
    try {
      const texts = req.body?.texts;
      if (!Array.isArray(texts) || texts.length === 0 || texts.length > 64) {
        res.status(400).json({ error: 'Provide a non-empty array of up to 64 text strings.' });
        return;
      }
      const sanitized = texts.map((t: unknown) => String(t ?? '').slice(0, 2000).trim());
      if (sanitized.some((s: string) => s.length === 0)) {
        res.status(400).json({ error: 'All texts to embed must be non-empty strings.' });
        return;
      }
      const embeddings = await embedDocuments(sanitized);
      res.json({ model: 'gemini-embedding-2', embeddings });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate embeddings.';
      res.status(502).json({ error: message });
    }
  });

  // 2. RAG Synthesis endpoint grounded in top-K IndexedDB retrieved records
  app.post('/api/rag/query', async (req, res) => {
    try {
      const query = String(req.body?.query || '').trim().slice(0, 600);
      const retrieved = req.body?.retrieved;
      if (!query) {
        res.status(400).json({ error: 'Query text is required.' });
        return;
      }
      if (!Array.isArray(retrieved) || retrieved.length === 0) {
        res.status(400).json({ error: 'Retrieved catalog context is required.' });
        return;
      }
      const safeRetrieved = retrieved.slice(0, 12).map((r: Record<string, unknown>) => ({
        id: String(r.id || ''),
        name: String(r.name || ''),
        category: String(r.category || 'deep_sky') as any,
        score: Number(r.score) || 0,
        document: String(r.document || '').slice(0, 1000),
      }));

      const result = await synthesizeRagResponse(query, safeRetrieved);
      res.json({
        answer: result.answer,
        model: result.model,
        citations: safeRetrieved.map((r) => ({
          id: r.id,
          name: r.name,
          score: r.score,
          category: r.category,
        })),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'RAG synthesis failed.';
      res.status(502).json({ error: message });
    }
  });

  // 3. Live External Astronomy API Ingestion (Cursor-Paginated via Progressive Harvester)
  app.post('/api/ingest/gaia-dr3', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('gaia_dr3', 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: 'ESA Gaia DR3 Archive (TAP)', count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gaia DR3 request failed.' });
    }
  });

  app.post('/api/ingest/nasa-exoplanets', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('nasa_exoplanets', 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: 'NASA Exoplanet Archive TAP', count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'NASA Exoplanet Archive request failed.' });
    }
  });

  app.post('/api/ingest/jpl-small-bodies', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('jpl_sbdb', 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: 'NASA JPL Small-Body Database', count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'NASA JPL SBDB request failed.' });
    }
  });

  app.post('/api/ingest/jpl-cneos', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('jpl_cneos', 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: 'NASA JPL CNEOS / SBDB', count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'NASA JPL CNEOS request failed.' });
    }
  });

  app.post('/api/ingest/jpl-horizons', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('jpl_horizons', 'manual');
      res.json({
        source: 'NASA JPL Horizons Ephemeris API',
        count: result.patches.length,
        objects: result.addedObjects,
        patches: result.patches,
        status: progressiveHarvester.getStatus(),
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'NASA JPL Horizons request failed.' });
    }
  });

  app.post('/api/ingest/simbad-exotic', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('simbad_exotic', 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: 'CDS SIMBAD TAP', count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'SIMBAD TAP request failed.' });
    }
  });

  app.post('/api/ingest/sdss-quasars', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('sdss_dr18', 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: 'SDSS DR18 SkyServer', count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'SDSS DR18 SkyServer request failed.' });
    }
  });

  app.post('/api/ingest/openngc-nebulae', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('openngc_deepsky', 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: 'GAVO OpenNGC TAP', count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'GAVO OpenNGC TAP request failed.' });
    }
  });

  app.post('/api/ingest/sol-opendata', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('wikidata_sol', 'manual');
      res.json({ source: 'Wikidata Astronomical OpenData', count: result.patches.length, patches: result.patches, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Wikidata OpenData request failed.' });
    }
  });

  app.post('/api/ingest/noaa-swpc', async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep('noaa_swpc', 'manual');
      res.json({ source: 'NOAA SWPC Live Solar', dossiers: result.dossiers, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'NOAA SWPC request failed.' });
    }
  });

  // 4. Live Per-Object Observatory Dossier (Wikipedia + NASA Image Library + SIMBAD/OpenData + NED + NOAA + Aladin HiPS2FITS)
  app.post('/api/dossier', async (req, res) => {
    try {
      const id = String(req.body?.id || '').trim().slice(0, 80);
      const name = String(req.body?.name || '').trim().slice(0, 120);
      const category = String(req.body?.category || 'deep_sky').trim() as CatalogCategory;
      const rawCoords = req.body?.coords;
      const coords =
        rawCoords &&
        Number.isFinite(Number(rawCoords.raHours)) &&
        Number.isFinite(Number(rawCoords.decDeg))
          ? {
              raHours: Number(rawCoords.raHours),
              decDeg: Number(rawCoords.decDeg),
              distanceLy: Number(rawCoords.distanceLy) || 10,
            }
          : undefined;
      if (!id || !name) {
        res.status(400).json({ error: 'Object id and name are required to fetch a live dossier.' });
        return;
      }
      const dossier = await fetchLiveObjectDossier({ id, name, category, coords });
      res.json({ dossier });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch live object dossier.';
      res.status(502).json({ error: message });
    }
  });

  // 4b. Progressive Rate-Limited Harvester Endpoints
  const ALLOWED_HARVEST_SOURCES = new Set<HarvesterSourceId>([
    'gaia_dr3',
    'simbad_exotic',
    'sdss_dr18',
    'openngc_deepsky',
    'nasa_exoplanets',
    'jpl_sbdb',
    'jpl_cneos',
    'jpl_horizons',
    'wikidata_sol',
    'noaa_swpc',
    'body_enrichment',
  ]);

  app.get('/api/harvester/status', (_req, res) => {
    res.json({ status: progressiveHarvester.getStatus() });
  });

  app.get('/api/harvester/sync', (_req, res) => {
    res.json(progressiveHarvester.getSyncPayload());
  });

  app.post('/api/harvester/register-catalog', (req, res) => {
    const items = Array.isArray(req.body?.objects) ? (req.body.objects as CatalogObject[]).slice(0, 2000) : [];
    if (items.length > 0) {
      progressiveHarvester.registerClientCatalog(items);
    }
    res.json({ status: progressiveHarvester.getStatus() });
  });

  app.post('/api/harvester/config', (req, res) => {
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
    const intervalMinutes =
      typeof req.body?.intervalMinutes === 'number' && Number.isFinite(req.body.intervalMinutes)
        ? req.body.intervalMinutes
        : undefined;
    const sourceEnabled =
      req.body?.sourceEnabled && typeof req.body.sourceEnabled === 'object'
        ? (req.body.sourceEnabled as Partial<Record<HarvesterSourceId, boolean>>)
        : undefined;
    const status = progressiveHarvester.configure({ enabled, intervalMinutes, sourceEnabled });
    res.json({ status });
  });

  app.post('/api/harvester/run-now', async (req, res) => {
    try {
      const ignoreCooldown = Boolean(req.body?.ignoreCooldown);
      const result = await progressiveHarvester.runProgressiveBatch('manual', ignoreCooldown);
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Progressive harvest batch failed.',
        status: progressiveHarvester.getStatus(),
      });
    }
  });

  app.post('/api/harvester/run-source', async (req, res) => {
    try {
      const rawId = String(req.body?.sourceId || '').trim() as HarvesterSourceId;
      if (!ALLOWED_HARVEST_SOURCES.has(rawId)) {
        res.status(400).json({ error: 'Invalid harvester sourceId.' });
        return;
      }
      const result = await progressiveHarvester.runSourceStep(rawId, 'manual');
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ ...result, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Source harvest step failed.',
        status: progressiveHarvester.getStatus(),
      });
    }
  });

  // 5. Autonomous Gemini Catalog Expansion Cron Agent Routes
  app.get('/api/agent/status', (_req, res) => {
    res.json({
      status: catalogCronAgent.getStatus(),
      discoveriesCount: catalogCronAgent.getDiscoveries().length,
    });
  });

  app.get('/api/agent/discoveries', (_req, res) => {
    res.json({ objects: catalogCronAgent.getDiscoveries() });
  });

  app.post('/api/agent/config', (req, res) => {
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
    const intervalHours =
      typeof req.body?.intervalHours === 'number' && Number.isFinite(req.body.intervalHours)
        ? req.body.intervalHours
        : undefined;
    const rawDomain = req.body?.focusDomain;
    const focusDomain =
      typeof rawDomain === 'string' && ALLOWED_DOMAINS.has(rawDomain as AgentFocusDomain)
        ? (rawDomain as AgentFocusDomain)
        : undefined;
    const knownNames = Array.isArray(req.body?.knownNames)
      ? req.body.knownNames.slice(0, 500).map((s: unknown) => String(s))
      : undefined;

    const status = catalogCronAgent.configure({ enabled, intervalHours, focusDomain, knownNames });
    res.json({ status });
  });

  app.post('/api/agent/run-now', async (req, res) => {
    try {
      const knownNames = Array.isArray(req.body?.knownNames)
        ? req.body.knownNames.slice(0, 500).map((s: unknown) => String(s))
        : undefined;
      const rawDomain = req.body?.focusDomain;
      const focusDomain =
        typeof rawDomain === 'string' && ALLOWED_DOMAINS.has(rawDomain as AgentFocusDomain)
          ? (rawDomain as AgentFocusDomain)
          : undefined;

      const result = await catalogCronAgent.runCycle('manual', knownNames, focusDomain);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Catalog expansion cycle failed.';
      res.status(502).json({ error: message, status: catalogCronAgent.getStatus() });
    }
  });

  // 6. Automated Documentation Audit, Gap-Filling & SemVer Versioning Routes (Strict Maintainer Auth Required)
  app.use('/api/docs', requireMaintainerAuth);

  app.get('/api/docs/status', (_req, res) => {
    try {
      const report = analyzeDocumentationGaps();
      res.json({ ...report, scheduler: docsAutomationScheduler.getStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect documentation status.' });
    }
  });

  app.get('/api/docs/file', (req, res) => {
    try {
      const relPath = String(req.query.path || '').trim();
      if (!relPath) {
        res.status(400).json({ error: 'Document path is required.' });
        return;
      }
      res.json(readSafeDocFile(relPath));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read document.';
      res.status(/not found|exist/i.test(message) ? 404 : 400).json({ error: message });
    }
  });

  app.post('/api/docs/scan', (_req, res) => {
    try {
      const report = analyzeDocumentationGaps();
      res.json({ ...report, scheduler: docsAutomationScheduler.getStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Documentation scan failed.' });
    }
  });

  app.post('/api/docs/sync', async (req, res) => {
    try {
      const rawBump = req.body?.bumpVersion;
      const bumpVersion =
        typeof rawBump === 'string' && ALLOWED_BUMPS.has(rawBump as SemVerBumpLevel)
          ? (rawBump as SemVerBumpLevel)
          : 'none';
      const summary = typeof req.body?.summary === 'string' ? req.body.summary.slice(0, 400) : undefined;
      const result = await autoFillDocumentationGaps({ bumpVersion, summary });
      res.json({
        ...result,
        audit: { ...result.audit, scheduler: docsAutomationScheduler.getStatus() },
        scheduler: docsAutomationScheduler.getStatus(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Documentation sync failed.' });
    }
  });

  app.post('/api/docs/bump', (req, res) => {
    try {
      const rawLevel = String(req.body?.level || 'patch') as SemVerBumpLevel;
      const level: Exclude<SemVerBumpLevel, 'none'> =
        rawLevel !== 'none' && ALLOWED_BUMPS.has(rawLevel) ? rawLevel : 'patch';
      const notes =
        typeof req.body?.notes === 'string'
          ? req.body.notes.trim().slice(0, 400)
          : Array.isArray(req.body?.notes)
          ? req.body.notes.map(String).join('; ').slice(0, 400)
          : undefined;
      const bump = bumpVersionAndChangelog(level, notes);
      const report = analyzeDocumentationGaps();
      res.json({
        ...bump,
        audit: { ...report, scheduler: docsAutomationScheduler.getStatus() },
        scheduler: docsAutomationScheduler.getStatus(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Version bump failed.' });
    }
  });

  app.post('/api/docs/config', (req, res) => {
    try {
      const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined;
      const intervalHours =
        typeof req.body?.intervalHours === 'number' && Number.isFinite(req.body.intervalHours)
          ? req.body.intervalHours
          : undefined;
      const autoBump = typeof req.body?.autoBump === 'boolean' ? req.body.autoBump : undefined;
      const scheduler = docsAutomationScheduler.configure({ enabled, intervalHours, autoBump });
      res.json({ scheduler });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Scheduler config update failed.' });
    }
  });

  // Frontend serving: Vite dev middleware in development, static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lighthouse Observatory server listening on http://0.0.0.0:${PORT}`);
    // Gentle non-blocking initial progressive warm-up if no cycles have run yet
    if (progressiveHarvester.getStatus().totalCycles === 0 && progressiveHarvester.getStatus().enabled) {
      setTimeout(() => {
        void progressiveHarvester.runProgressiveBatch('scheduled').catch(() => {});
      }, 15000);
    }
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
