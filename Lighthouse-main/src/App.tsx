import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type {
  AgentFocusDomain,
  CatalogObject,
  CronAgentStatus,
  HarvesterSourceId,
  HarvesterStatus,
  IngestionLogEntry,
  ObjectDossier,
  PhysicsSolverMode,
  PropulsionProfileId,
  RagQueryResponse,
  SimilarityMode,
  VectorRecord,
} from './types/astronomy';
import { buildSeedCatalog, REAL_TIME_DAYS_PER_SEC } from './data/seedCatalog';
import { UniverseEngine, type EngineTelemetryTick } from './engine/UniverseEngine';
import { IndexedDbRagStore, ragStore } from './rag/indexedDbStore';
import {
  buildRagDocumentText,
  computePhysicalVector,
  findSimilarObjects,
  retrieveRagMatches,
} from './rag/similarityEngine';
import { planStarTravel } from './rag/starTravel';
import {
  getAuthIdToken,
  isAuthorizedMaintainer,
  signInWithGooglePopup,
  signOutMaintainer,
  subscribeAuth,
} from './lib/firebaseAuth';
import { ObservatoryHud, type WorkbenchTab } from './components/ObservatoryHud';
import { BottomControlDock } from './components/BottomControlDock';
import { WorkbenchDrawer } from './components/WorkbenchDrawer';

const EarthStreetViewer = lazy(() => import('./components/EarthStreetViewer'));

export default function App({ onScrollToOverview }: { onScrollToOverview?: () => void } = {}) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const labelHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<UniverseEngine | null>(null);

  // Core catalog & IndexedDB RAG vector state
  const [catalog, setCatalog] = useState<CatalogObject[]>(() => buildSeedCatalog());
  const [vectors, setVectors] = useState<Map<string, VectorRecord>>(() => {
    const map = new Map<string, VectorRecord>();
    const now = new Date().toISOString();
    for (const item of buildSeedCatalog()) {
      map.set(item.id, { id: item.id, semanticVector: null, physicalVector: computePhysicalVector(item), updatedAt: now });
    }
    return map;
  });
  const [ingestionLogs, setIngestionLogs] = useState<IngestionLogEntry[]>([]);
  const [dossiers, setDossiers] = useState<Map<string, ObjectDossier>>(() => new Map());
  const [dossierLoading, setDossierLoading] = useState<boolean>(false);
  const [dossierError, setDossierError] = useState<string | null>(null);
  const dossierAbortRef = useRef<AbortController | null>(null);

  // Simulation HUD & controls state
  const [focusedId, setFocusedId] = useState<string>('sol-sun');
  const [telemetry, setTelemetry] = useState<EngineTelemetryTick | null>(null);
  const [logD, setLogD] = useState<number>(-3.0);
  const [timeRate, setTimeRate] = useState<number>(REAL_TIME_DAYS_PER_SEC);
  const [solverMode, setSolverMode] = useState<PhysicsSolverMode>('kepler3d');
  const [jupiterMassMult, setJupiterMassMult] = useState<number>(1.0);
  const [relativity1PN, setRelativity1PN] = useState<boolean>(true);
  const [journeyActive, setJourneyActive] = useState<boolean>(false);
  const [labelsVisible, setLabelsVisible] = useState<boolean>(true);
  const [vectorsVisible, setVectorsVisible] = useState<boolean>(false);
  const [gridVisible, setGridVisible] = useState<boolean>(true);
  const [orbitsVisible, setOrbitsVisible] = useState<boolean>(true);
  const [similarityLinksVisible, setSimilarityLinksVisible] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>(null);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [scaleFactor, setScaleFactor] = useState<number>(1.0);
  const [expansionRate, setExpansionRate] = useState<number>(2e6);
  const [expansionPaused, setExpansionPaused] = useState<boolean>(false);
  const [motionBlur, setMotionBlur] = useState<number>(0.0);
  const [galacticHelixActive, setGalacticHelixActive] = useState<boolean>(false);
  const [earthSurfaceOpen, setEarthSurfaceOpen] = useState<boolean>(false);
  const [earthDissolveProgress, setEarthDissolveProgress] = useState<number>(0);
  const [authUser, setAuthUser] = useState<User | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      if (engineRef.current) {
        setScaleFactor(engineRef.current.scaleFactor);
      }
    }, 250);
    return () => clearInterval(timer);
  }, []);


  // RAG & Similarity state
  const [similarityMode, setSimilarityMode] = useState<SimilarityMode>('hybrid');
  const [isIndexingEmbeddings, setIsIndexingEmbeddings] = useState<boolean>(false);
  const [indexingProgress, setIndexingProgress] = useState<string | null>(null);
  const [ragResponse, setRagResponse] = useState<RagQueryResponse | null>(null);
  const [ragLoading, setRagLoading] = useState<boolean>(false);
  const [ragError, setRagError] = useState<string | null>(null);

  // Ingestion, Progressive Harvester & Cron Agent state
  const [ingestingSource, setIngestingSource] = useState<string | null>(null);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [cronStatus, setCronStatus] = useState<CronAgentStatus | null>(null);
  const [cronError, setCronError] = useState<string | null>(null);
  const [harvesterStatus, setHarvesterStatus] = useState<HarvesterStatus | null>(null);
  const [harvesterError, setHarvesterError] = useState<string | null>(null);

  // Star Travel & Interstellar Routing state
  const [travelOriginId, setTravelOriginId] = useState<string>('sol-sun');
  const [travelDestinationId, setTravelDestinationId] = useState<string>(() => {
    const initial = buildSeedCatalog();
    return (
      initial.find((c) => /trappist/i.test(c.name))?.id ||
      initial.find((c) => /sirius/i.test(c.name))?.id ||
      initial[1]?.id ||
      'sol-sun'
    );
  });
  const [travelProfileId, setTravelProfileId] = useState<PropulsionProfileId>('fusion_torch_1g');
  const [travelMaxHopLy, setTravelMaxHopLy] = useState<number | null>(15);
  const [travelRouteOverlayActive, setTravelRouteOverlayActive] = useState<boolean>(false);

  const catalogMap = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);
  const focusedObject = catalogMap.get(focusedId) || catalog[0] || null;
  const focusedDossier = focusedObject ? dossiers.get(focusedObject.id) || null : null;
  const dossiersRef = useRef(dossiers);
  dossiersRef.current = dossiers;
  const catalogMapRef = useRef(catalogMap);
  catalogMapRef.current = catalogMap;
  const focusedObjectRef = useRef(focusedObject);
  focusedObjectRef.current = focusedObject;

  const canAccessDocs = useMemo(() => isAuthorizedMaintainer(authUser), [authUser]);

  useEffect(() => {
    return subscribeAuth((user) => {
      setAuthUser(user);
    });
  }, []);

  useEffect(() => {
    if (activeTab === 'docs' && !canAccessDocs) {
      setActiveTab(null);
    }
  }, [activeTab, canAccessDocs]);

  const handleSelectTab = useCallback((tab: WorkbenchTab) => {
    if (tab === 'docs' && !canAccessDocs) {
      setActiveTab(null);
      return;
    }
    setActiveTab(tab);
  }, [canAccessDocs]);

  const handleSignIn = useCallback(async () => {
    try {
      await signInWithGooglePopup();
    } catch {
      // User dismissed or auth blocked gracefully
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutMaintainer();
      setActiveTab((prev) => (prev === 'docs' ? null : prev));
    } catch {
      // Non-fatal
    }
  }, []);

  const dbStats = useMemo(
    () => IndexedDbRagStore.computeStats(catalog, vectors, dossiers),
    [catalog, vectors, dossiers]
  );

  const similarityNeighbors = useMemo(
    () => findSimilarObjects(focusedId, catalog, vectors, similarityMode, 8, dossiers),
    [focusedId, catalog, vectors, similarityMode, dossiers]
  );

  const travelItinerary = useMemo(
    () => planStarTravel(travelOriginId, travelDestinationId, catalog, travelProfileId, travelMaxHopLy, 0),
    [travelOriginId, travelDestinationId, catalog, travelProfileId, travelMaxHopLy]
  );

  const handleSelectObject = useCallback((id: string) => {
    setFocusedId(id);
    setJourneyActive(false);
    engineRef.current?.focusObject(id);
  }, []);

  const handleFlyToObject = useCallback((id: string) => {
    setFocusedId(id);
    setJourneyActive(false);
    engineRef.current?.flyToObject(id);
  }, []);

  // Mount Three.js WebGL2 UniverseEngine once in an isolated container ref
  useEffect(() => {
    if (!canvasMountRef.current || !labelHostRef.current) return;

    const engine = new UniverseEngine(canvasMountRef.current, labelHostRef.current, catalog, {
      onSelectObject: (id) => {
        setFocusedId(id);
        setJourneyActive(false);
        engine.focusObject(id);
      },
      onTelemetry: (tick) => {
        setTelemetry(tick);
        setLogD(tick.logD);
      },
      onContextLost: (lost) => setContextLost(lost),
      onEnterEarthSurface: () => {
        setEarthDissolveProgress(1);
        setEarthSurfaceOpen(true);
      },
      onEarthDissolveProgress: (progress) => setEarthDissolveProgress(progress),
    });

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync catalog updates into Three.js engine live
  useEffect(() => {
    engineRef.current?.updateCatalog(catalog);
  }, [catalog]);

  // Sync similarity neighbors into 3D Similarity Constellation overlay
  useEffect(() => {
    engineRef.current?.setSimilarityNeighbors(similarityNeighbors);
  }, [similarityNeighbors]);

  // Sync active Star Travel trajectory waypoints into Three.js 3D Navigation Route Line
  useEffect(() => {
    engineRef.current?.setNavigationRoute(
      travelRouteOverlayActive && travelItinerary ? travelItinerary.waypointIds : []
    );
  }, [travelRouteOverlayActive, travelItinerary]);

  // Helper: merge delta objects, metadata patches & dossiers from server Progressive Harvester into IndexedDB
  const mergeHarvesterSyncPayload = useCallback(
    async (
      payload: {
        objects?: CatalogObject[];
        patches?: Array<Partial<CatalogObject> & { id: string }>;
        dossiers?: ObjectDossier[];
        status?: HarvesterStatus;
      },
      baseCatalog?: CatalogObject[]
    ) => {
      if (payload.status) setHarvesterStatus(payload.status);

      const currentCatalog = baseCatalog || catalog;
      const byId = new Map(currentCatalog.map((c) => [c.id, c]));
      const toUpsert: CatalogObject[] = [];

      for (const obj of payload.objects || []) {
        if (obj?.id && !byId.has(obj.id)) {
          toUpsert.push(obj);
          byId.set(obj.id, obj);
        }
      }

      for (const patch of payload.patches || []) {
        const existing = byId.get(patch.id);
        if (!existing) continue;
        const mergedObj: CatalogObject = {
          ...existing,
          ...patch,
          orbit: patch.orbit ?? existing.orbit,
          gravityMs2: patch.gravityMs2 ?? existing.gravityMs2,
          densityGcm3: patch.densityGcm3 ?? existing.densityGcm3,
          escapeVelocityKmS: patch.escapeVelocityKmS ?? existing.escapeVelocityKmS,
          axialTiltDeg: patch.axialTiltDeg ?? existing.axialTiltDeg,
          redshift: patch.redshift ?? existing.redshift,
          spectralClass: existing.spectralClass || patch.spectralClass,
        };
        const changed =
          mergedObj.gravityMs2 !== existing.gravityMs2 ||
          mergedObj.densityGcm3 !== existing.densityGcm3 ||
          mergedObj.escapeVelocityKmS !== existing.escapeVelocityKmS ||
          mergedObj.axialTiltDeg !== existing.axialTiltDeg ||
          mergedObj.redshift !== existing.redshift ||
          mergedObj.spectralClass !== existing.spectralClass ||
          JSON.stringify(mergedObj.orbit) !== JSON.stringify(existing.orbit);
        if (changed) {
          toUpsert.push(mergedObj);
          byId.set(patch.id, mergedObj);
        }
      }

      if (toUpsert.length > 0) {
        const merged = await ragStore.upsertCatalogObjects(toUpsert);
        setCatalog(merged.catalog);
        setVectors(merged.vectors);
        if (merged.added > 0) {
          const logs = await ragStore.appendIngestionLog({
            id: `harv-sync-${Date.now()}`,
            timestamp: new Date().toISOString(),
            source: 'Progressive Observatory Harvester',
            addedCount: merged.added,
            updatedCount: merged.updated,
            status: 'success',
            message: `Synced +${merged.added} new nodes & ${merged.updated} metadata updates`,
          });
          setIngestionLogs(logs);
        }
      }

      const incomingDossiers = payload.dossiers || [];
      if (incomingDossiers.length > 0) {
        const mergedList: ObjectDossier[] = [];
        setDossiers((prev) => {
          const next = new Map(prev);
          let mutated = false;
          for (const d of incomingDossiers) {
            const old = next.get(d.id);
            const mergedDossier: ObjectDossier = old
              ? {
                  ...old,
                  ...d,
                  wikipediaExtract: d.wikipediaExtract || old.wikipediaExtract,
                  wikipediaTitle: d.wikipediaTitle || old.wikipediaTitle,
                  wikipediaUrl: d.wikipediaUrl || old.wikipediaUrl,
                  thumbnailUrl: d.thumbnailUrl || old.thumbnailUrl,
                  nasaImages: d.nasaImages?.length ? d.nasaImages : old.nasaImages || [],
                  surveyCutouts: d.surveyCutouts?.length ? d.surveyCutouts : old.surveyCutouts || [],
                  solarWeather: d.solarWeather || old.solarWeather,
                  physicalSpecs: {
                    ...(old.physicalSpecs || {}),
                    ...(d.physicalSpecs || {}),
                  },
                  sources: Array.from(new Set([...(old.sources || []), ...(d.sources || [])])),
                  fetchedAt: d.fetchedAt >= old.fetchedAt ? d.fetchedAt : old.fetchedAt,
                }
              : d;
            if (!old || JSON.stringify(old) !== JSON.stringify(mergedDossier)) {
              next.set(d.id, mergedDossier);
              mergedList.push(mergedDossier);
              mutated = true;
            }
          }
          return mutated ? next : prev;
        });
        if (mergedList.length > 0) {
          await ragStore.upsertDossiersBatch(mergedList).catch(() => {});
        }
      }
    },
    [catalog]
  );

  // Load persisted IndexedDB RAG store on startup & sync with server cron + progressive harvester
  useEffect(() => {
    let active = true;
    async function bootIndexedDb() {
      try {
        const loaded = await ragStore.initAndLoad();
        if (!active) return;
        setCatalog(loaded.catalog);
        setVectors(loaded.vectors);
        setIngestionLogs(loaded.logs);
        setDossiers(loaded.dossiers);

        await Promise.all([
          fetch('/api/agent/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ knownNames: loaded.catalog.map((c) => c.name) }),
          }).catch(() => {}),
          fetch('/api/harvester/register-catalog', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ objects: loaded.catalog }),
          }).catch(() => {}),
        ]);

        const [statusRes, discRes, harvSyncRes] = await Promise.all([
          fetch('/api/agent/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/agent/discoveries').then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/harvester/sync').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);

        if (!active) return;
        if (statusRes?.status) setCronStatus(statusRes.status);
        let workingCatalog = loaded.catalog;
        if (Array.isArray(discRes?.objects) && discRes.objects.length > 0) {
          const merged = await ragStore.upsertCatalogObjects(discRes.objects);
          if (active && merged.added > 0) {
            setCatalog(merged.catalog);
            setVectors(merged.vectors);
            workingCatalog = merged.catalog;
          }
        }
        if (harvSyncRes) {
          await mergeHarvesterSyncPayload(harvSyncRes, workingCatalog);
        }
      } catch {
        // Fallback smoothly to in-memory seed catalog if IndexedDB blocked
      }
    }
    void bootIndexedDb();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Periodic background poll (every 25s) to sync server cron & progressive harvester updates into IndexedDB
  useEffect(() => {
    const interval = window.setInterval(async () => {
      try {
        const [agentRes, harvRes] = await Promise.all([
          fetch('/api/agent/status').catch(() => null),
          fetch('/api/harvester/sync').catch(() => null),
        ]);

        if (agentRes?.ok) {
          const data = await agentRes.json();
          if (data?.status) setCronStatus(data.status);
          if ((data?.discoveriesCount || 0) > 0) {
            const discRes = await fetch('/api/agent/discoveries');
            if (discRes.ok) {
              const dPayload = await discRes.json();
              if (Array.isArray(dPayload?.objects) && dPayload.objects.length > 0) {
                const merged = await ragStore.upsertCatalogObjects(dPayload.objects);
                if (merged.added > 0) {
                  setCatalog(merged.catalog);
                  setVectors(merged.vectors);
                  const logs = await ragStore.appendIngestionLog({
                    id: `cron-sync-${Date.now()}`,
                    timestamp: new Date().toISOString(),
                    source: 'Gemini Scheduled Cron Agent',
                    addedCount: merged.added,
                    updatedCount: merged.updated,
                    status: 'success',
                    message: `Synced ${merged.added} autonomous discoveries into IndexedDB`,
                  });
                  setIngestionLogs(logs);
                }
              }
            }
          }
        }

        if (harvRes?.ok) {
          const hPayload = await harvRes.json();
          await mergeHarvesterSyncPayload(hPayload);
        }
      } catch {
        // Silent background poll retry
      }
    }, 25000);
    return () => clearInterval(interval);
  }, [mergeHarvesterSyncPayload]);

  // Keyboard shortcut 'H' for Zen Mode dock collapse
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Fetch live per-object dossier (Wikipedia + NASA Image Library + SIMBAD/OpenData) and cache in IndexedDB RAG
  const fetchAndCacheDossier = useCallback(
    async (obj: CatalogObject, forceRefresh = false) => {
      const cached = dossiersRef.current.get(obj.id);
      const hasRichDossier = Boolean(
        cached && (cached.wikipediaExtract || (cached.nasaImages && cached.nasaImages.length > 0))
      );
      if (!forceRefresh && cached && hasRichDossier) {
        const ageMs = Date.now() - new Date(cached.fetchedAt).getTime();
        if (ageMs < 7 * 24 * 60 * 60 * 1000) {
          setDossierError(null);
          return;
        }
      }

      if (dossierAbortRef.current) {
        dossierAbortRef.current.abort();
      }
      const controller = new AbortController();
      dossierAbortRef.current = controller;

      setDossierLoading(true);
      setDossierError(null);
      try {
        const res = await fetch('/api/dossier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: obj.id,
            name: obj.name,
            category: obj.category,
            coords: obj.coords,
          }),
          signal: controller.signal,
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload?.error || `Dossier lookup failed (HTTP ${res.status})`);
        const dossier = payload.dossier as ObjectDossier;
        if (controller.signal.aborted) return;

        let mergedToPersist = dossier;
        setDossiers((prev) => {
          const next = new Map(prev);
          const old = prev.get(dossier.id);
          mergedToPersist = old
            ? {
                ...old,
                ...dossier,
                wikipediaExtract: dossier.wikipediaExtract || old.wikipediaExtract,
                wikipediaTitle: dossier.wikipediaTitle || old.wikipediaTitle,
                wikipediaUrl: dossier.wikipediaUrl || old.wikipediaUrl,
                thumbnailUrl: dossier.thumbnailUrl || old.thumbnailUrl,
                nasaImages: dossier.nasaImages?.length ? dossier.nasaImages : old.nasaImages || [],
                surveyCutouts: dossier.surveyCutouts?.length ? dossier.surveyCutouts : old.surveyCutouts || [],
                solarWeather: dossier.solarWeather || old.solarWeather,
                physicalSpecs: {
                  ...(old.physicalSpecs || {}),
                  ...(dossier.physicalSpecs || {}),
                },
                sources: Array.from(new Set([...(old.sources || []), ...(dossier.sources || [])])),
              }
            : dossier;
          next.set(dossier.id, mergedToPersist);
          return next;
        });
        await ragStore.upsertDossier(mergedToPersist).catch(() => {});

        // Merge any newly returned physical specs onto the CatalogObject in IndexedDB
        const specs = dossier.physicalSpecs;
        if (specs) {
          const patched: CatalogObject = {
            ...obj,
            gravityMs2: obj.gravityMs2 ?? specs.gravityMs2,
            densityGcm3: obj.densityGcm3 ?? specs.densityGcm3,
            escapeVelocityKmS: obj.escapeVelocityKmS ?? specs.escapeVelocityKmS,
            axialTiltDeg: obj.axialTiltDeg ?? specs.axialTiltDeg,
            redshift: obj.redshift ?? specs.redshift,
          };
          const changed =
            patched.gravityMs2 !== obj.gravityMs2 ||
            patched.densityGcm3 !== obj.densityGcm3 ||
            patched.escapeVelocityKmS !== obj.escapeVelocityKmS ||
            patched.axialTiltDeg !== obj.axialTiltDeg ||
            patched.redshift !== obj.redshift;
          if (changed) {
            const merged = await ragStore.upsertCatalogObjects([patched]).catch(() => null);
            if (merged && !controller.signal.aborted) {
              setCatalog(merged.catalog);
              setVectors(merged.vectors);
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setDossierError(err instanceof Error ? err.message : 'Unable to fetch live dossier.');
      } finally {
        if (!controller.signal.aborted) {
          setDossierLoading(false);
        }
      }
    },
    []
  );

  // Auto-fetch live dossier whenever switching focused body (re-hydrates stub entries lacking media/extracts)
  useEffect(() => {
    const target = catalogMapRef.current.get(focusedId) || focusedObjectRef.current;
    if (!target) return;
    const cached = dossiersRef.current.get(target.id);
    if (cached && (cached.wikipediaExtract || (cached.nasaImages && cached.nasaImages.length > 0))) {
      setDossierError(null);
      return;
    }
    void fetchAndCacheDossier(target, false);
    return () => {
      dossierAbortRef.current?.abort();
    };
  }, [focusedId, fetchAndCacheDossier]);

  // Embed un-indexed catalog documents into IndexedDB using gemini-embedding-2
  const handleIndexAllEmbeddings = useCallback(async () => {
    setIsIndexingEmbeddings(true);
    setRagError(null);
    try {
      const pending = catalog.filter((item) => {
        const rec = vectors.get(item.id);
        return !rec?.semanticVector || rec.semanticVector.length === 0;
      });
      if (pending.length === 0) {
        setIndexingProgress('All catalog entries are already indexed.');
        return;
      }

      const nextVectors = new Map(vectors);
      const batchSize = 18;
      let done = 0;

      for (let i = 0; i < pending.length; i += batchSize) {
        const batch = pending.slice(i, i + batchSize);
        setIndexingProgress(`Indexing ${done}/${pending.length} catalog records...`);
        const res = await fetch('/api/rag/embed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            texts: batch.map((item) => buildRagDocumentText(item, dossiers.get(item.id))),
          }),
        });
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload?.error || `Embedding request failed (HTTP ${res.status})`);
        }

        const embs = payload.embeddings as number[][];
        const recordsToSave: VectorRecord[] = [];
        const now = new Date().toISOString();

        batch.forEach((item, idx) => {
          const prev = nextVectors.get(item.id);
          const rec: VectorRecord = {
            id: item.id,
            semanticVector: embs[idx] || null,
            physicalVector: prev?.physicalVector || computePhysicalVector(item),
            updatedAt: now,
            embeddingModel: 'gemini-embedding-2',
          };
          nextVectors.set(item.id, rec);
          recordsToSave.push(rec);
        });

        await ragStore.upsertVectors(recordsToSave);
        setVectors(new Map(nextVectors));
        done += batch.length;
      }

      setIndexingProgress(`Indexed ${done} catalog entries into archive.`);
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'Failed to embed catalog records.');
      setIndexingProgress(null);
    } finally {
      setIsIndexingEmbeddings(false);
    }
  }, [catalog, vectors, dossiers]);

  // Execute RAG query over IndexedDB vectors + Gemini synthesis
  const handleRunRagQuery = useCallback(
    async (query: string) => {
      setRagLoading(true);
      setRagError(null);
      try {
        let queryEmbedding: number[] | null = null;
        const hasSemanticVecs = dbStats.semanticEmbeddedCount > 0;
        if (hasSemanticVecs) {
          const embRes = await fetch('/api/rag/embed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ texts: [query] }),
          });
          if (embRes.ok) {
            const embData = await embRes.json();
            queryEmbedding = embData.embeddings?.[0] || null;
          }
        }

        const topMatches = retrieveRagMatches(query, queryEmbedding, catalog, vectors, 7, dossiers);
        const synRes = await fetch('/api/rag/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            retrieved: topMatches.map((m) => ({
              id: m.object.id,
              name: m.object.name,
              category: m.object.category,
              score: m.score,
              document: buildRagDocumentText(m.object, dossiers.get(m.object.id)),
            })),
          }),
        });
        const synPayload = await synRes.json();
        if (!synRes.ok) {
          throw new Error(synPayload?.error || `RAG query failed (HTTP ${synRes.status})`);
        }
        setRagResponse(synPayload as RagQueryResponse);
        if (topMatches[0]) {
          handleSelectObject(topMatches[0].object.id);
        }
      } catch (err) {
        setRagError(err instanceof Error ? err.message : 'RAG query failed.');
      } finally {
        setRagLoading(false);
      }
    },
    [catalog, vectors, dossiers, dbStats.semanticEmbeddedCount, handleSelectObject]
  );

  // Progressive Harvester controls & single-source trigger
  const handleUpdateHarvesterConfig = useCallback(
    async (patch: {
      enabled?: boolean;
      intervalMinutes?: number;
      sourceEnabled?: Partial<Record<HarvesterSourceId, boolean>>;
    }) => {
      setHarvesterError(null);
      try {
        const res = await fetch('/api/harvester/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Failed to update progressive harvester.');
        setHarvesterStatus(data.status);
      } catch (err) {
        setHarvesterError(err instanceof Error ? err.message : 'Harvester config update failed.');
      }
    },
    []
  );

  const handleRunHarvesterNow = useCallback(async () => {
    setHarvesterError(null);
    setHarvesterStatus((prev) => (prev ? { ...prev, isRunning: true } : prev));
    try {
      await fetch('/api/harvester/register-catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objects: catalog }),
      }).catch(() => {});

      const res = await fetch('/api/harvester/run-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ignoreCooldown: true }),
      });
      const data = await res.json();
      if (data?.status) setHarvesterStatus(data.status);
      if (!res.ok) throw new Error(data?.error || 'Progressive harvest batch failed.');

      await mergeHarvesterSyncPayload({
        objects: data.addedObjects,
        patches: data.patches,
        dossiers: data.dossiers,
        status: data.status,
      });
    } catch (err) {
      setHarvesterError(err instanceof Error ? err.message : 'Progressive harvest batch failed.');
    } finally {
      setHarvesterStatus((prev) => (prev ? { ...prev, isRunning: false } : prev));
    }
  }, [catalog, mergeHarvesterSyncPayload]);

  const handleRunHarvesterSource = useCallback(
    async (sourceId: HarvesterSourceId) => {
      setIngestingSource(sourceId);
      setHarvesterError(null);
      try {
        const res = await fetch('/api/harvester/run-source', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceId }),
        });
        const data = await res.json();
        if (data?.status) setHarvesterStatus(data.status);
        if (!res.ok) throw new Error(data?.error || `Harvest failed for ${sourceId}`);

        await mergeHarvesterSyncPayload({
          objects: data.addedObjects,
          patches: data.patches,
          dossiers: data.dossiers,
          status: data.status,
        });
        if (data.addedObjects?.[0]) {
          handleSelectObject(data.addedObjects[0].id);
        }
      } catch (err) {
        setHarvesterError(err instanceof Error ? err.message : `Harvest failed for ${sourceId}`);
      } finally {
        setIngestingSource(null);
      }
    },
    [handleSelectObject, mergeHarvesterSyncPayload]
  );

  // Custom JSON file import into IndexedDB
  const handleImportJsonFile = useCallback(async (file: File) => {
    setIngestError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.objects) ? parsed.objects : null;
      if (!list || list.length === 0) {
        throw new Error('JSON must be an array of CatalogObject records.');
      }
      const now = new Date().toISOString();
      const sanitized: CatalogObject[] = list
        .filter((x: any) => x && typeof x.name === 'string')
        .slice(0, 200)
        .map((x: any, idx: number) => ({
          id: typeof x.id === 'string' && x.id.trim() ? x.id.trim() : `upload-${Date.now()}-${idx}`,
          name: String(x.name).trim(),
          category: x.category || 'deep_sky',
          parentId: x.parentId,
          color: typeof x.color === 'string' ? x.color : '#7dd3fc',
          spectralClass: x.spectralClass,
          coords: x.coords,
          orbit: x.orbit,
          massValue: x.massValue,
          massUnit: x.massUnit,
          radiusValue: x.radiusValue,
          radiusUnit: x.radiusUnit,
          temperatureK: x.temperatureK,
          luminositySolar: x.luminositySolar,
          visualStyle: x.visualStyle,
          hasRings: x.hasRings,
          summary: String(x.summary || 'User-imported astronomical catalog record.'),
          tags: Array.isArray(x.tags) ? x.tags.map(String) : ['imported'],
          provenance: 'user_upload',
          source: `JSON Import (${file.name})`,
          ingestedAt: now,
        }));

      const merged = await ragStore.upsertCatalogObjects(sanitized);
      setCatalog(merged.catalog);
      setVectors(merged.vectors);
      const logs = await ragStore.appendIngestionLog({
        id: `upload-${Date.now()}`,
        timestamp: now,
        source: `JSON Import · ${file.name}`,
        addedCount: merged.added,
        updatedCount: merged.updated,
        status: 'success',
        message: `Imported ${sanitized.length} catalog entries`,
      });
      setIngestionLogs(logs);
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Failed to parse JSON catalog file.');
    }
  }, []);

  const handleExportCatalogJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(catalog, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lighthouse-universe-catalog-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [catalog]);

  const handleResetCatalogSeed = useCallback(async () => {
    const reset = await ragStore.resetToSeed();
    setCatalog(reset.catalog);
    setVectors(reset.vectors);
    setIngestionLogs(reset.logs);
    setDossiers(reset.dossiers);
    handleSelectObject('sol-sun');
  }, [handleSelectObject]);

  // Cron Agent Configuration & Manual Trigger
  const handleUpdateCronConfig = useCallback(
    async (patch: { enabled?: boolean; intervalHours?: number; focusDomain?: AgentFocusDomain }) => {
      setCronError(null);
      try {
        const res = await fetch('/api/agent/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...patch, knownNames: catalog.map((c) => c.name) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Failed to update cron configuration.');
        setCronStatus(data.status);
      } catch (err) {
        setCronError(err instanceof Error ? err.message : 'Cron config update failed.');
      }
    },
    [catalog]
  );

  const handleRunCronNow = useCallback(async () => {
    setCronError(null);
    setCronStatus((prev) => (prev ? { ...prev, isRunning: true } : prev));
    try {
      const res = await fetch('/api/agent/run-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          knownNames: catalog.map((c) => c.name),
          focusDomain: cronStatus?.focusDomain || 'auto_balance',
        }),
      });
      const data = await res.json();
      if (data?.status) setCronStatus(data.status);
      if (!res.ok) throw new Error(data?.error || 'Gemini expansion cycle failed.');

      const added = (data.added || []) as CatalogObject[];
      if (added.length > 0) {
        const merged = await ragStore.upsertCatalogObjects(added);
        setCatalog(merged.catalog);
        setVectors(merged.vectors);
        const logs = await ragStore.appendIngestionLog({
          id: `agent-manual-${Date.now()}`,
          timestamp: new Date().toISOString(),
          source: 'Gemini Expansion Agent',
          addedCount: merged.added,
          updatedCount: merged.updated,
          status: 'success',
          message: `Discovered: ${added.map((a) => a.name).join(', ')}`,
        });
        setIngestionLogs(logs);
        handleSelectObject(added[0].id);
      }
    } catch (err) {
      setCronError(err instanceof Error ? err.message : 'Gemini expansion cycle failed.');
    } finally {
      setCronStatus((prev) => (prev ? { ...prev, isRunning: false } : prev));
    }
  }, [catalog, cronStatus?.focusDomain, handleSelectObject]);

  return (
    <div className="lighthouse-root relative w-full h-full overflow-hidden bg-[#030303] text-white touch-none">
      {/* Dedicated Isolated WebGL2 Canvas Mount */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full z-0" />

      {/* Projected 3D Interactive Semantic Labels Layer */}
      <div ref={labelHostRef} className="absolute inset-0 pointer-events-none overflow-hidden z-10" />

      {/* Graceful Graphics Context Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#030303]/95 text-white/90 p-6">
          <div className="max-w-md border border-white/10 bg-[#030303] rounded-lg p-5 space-y-2 text-center">
            <h2 className="text-base font-semibold">3D Viewport Interrupted</h2>
            <p className="text-xs text-white/50">
              The graphics driver reset the 3D scene. Reload the page to restore the live observatory.
            </p>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Interactive 3D Earth Topographic Globe & 360° Street View (dissolves cleanly in from 460k -> 200k km) */}
      {(earthSurfaceOpen || earthDissolveProgress > 0.03) && (
        <Suspense
          fallback={
            earthSurfaceOpen ? (
              <div className="fixed inset-0 z-[190] bg-black flex flex-col items-center justify-center gap-3 text-slate-300 text-xs font-mono">
                <div className="w-8 h-8 rounded-full border-2 border-emerald-400/30 border-t-emerald-400 animate-spin" />
                <span>Entering Earth Orbital Descent &amp; Terrain Survey...</span>
              </div>
            ) : null
          }
        >
          <EarthStreetViewer
            interactive={earthSurfaceOpen}
            dissolveProgress={earthSurfaceOpen ? 1 : earthDissolveProgress}
            simTimeYears={telemetry?.simTimeYears}
            onBackToSpace={() => {
              setEarthSurfaceOpen(false);
              setEarthDissolveProgress(0);
              engineRef.current?.exitEarthSurface();
            }}
          />
        </Suspense>
      )}

      {/* Minimal Top-Left Observatory HUD & Top-Right Workbench Launchers */}
      <ObservatoryHud
        telemetry={telemetry}
        catalogCount={catalog.length}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        focusedId={focusedId}
        focusedName={focusedObject?.name || 'Sol'}
        timeRate={timeRate}
        canAccessDocs={canAccessDocs}
        onScrollToOverview={onScrollToOverview}
        onEnterEarthSurface={() => {
          engineRef.current?.enterEarthSurface();
          setEarthSurfaceOpen(true);
        }}
      />

      {/* On-Demand Right-Hand Observatory Knowledge Drawer */}
      <WorkbenchDrawer
        activeTab={activeTab}
        onClose={() => setActiveTab(null)}
        onSelectTab={handleSelectTab}
        catalog={catalog}
        dossiers={dossiers}
        focusedObject={focusedObject}
        focusedDossier={focusedDossier}
        dossierLoading={dossierLoading}
        dossierError={dossierError}
        onRefreshDossier={() => {
          if (focusedObject) void fetchAndCacheDossier(focusedObject, true);
        }}
        telemetry={telemetry}
        dbStats={dbStats}
        isIndexingEmbeddings={isIndexingEmbeddings}
        indexingProgress={indexingProgress}
        onIndexAllEmbeddings={handleIndexAllEmbeddings}
        similarityMode={similarityMode}
        onSimilarityModeChange={setSimilarityMode}
        similarityNeighbors={similarityNeighbors}
        onFlyToObject={handleFlyToObject}
        travelOriginId={travelOriginId}
        travelDestinationId={travelDestinationId}
        travelProfileId={travelProfileId}
        travelMaxHopLy={travelMaxHopLy}
        travelRouteOverlayActive={travelRouteOverlayActive}
        travelItinerary={travelItinerary}
        onTravelOriginChange={(id) => {
          setTravelOriginId(id);
          setTravelRouteOverlayActive(true);
        }}
        onTravelDestinationChange={(id) => {
          setTravelDestinationId(id);
          setTravelRouteOverlayActive(true);
        }}
        onTravelProfileChange={setTravelProfileId}
        onTravelMaxHopChange={setTravelMaxHopLy}
        onToggleTravelRouteOverlay={() => setTravelRouteOverlayActive((v) => !v)}
        ragResponse={ragResponse}
        ragLoading={ragLoading}
        ragError={ragError}
        onRunRagQuery={handleRunRagQuery}
        ingestingSource={ingestingSource}
        ingestError={ingestError}
        harvesterStatus={harvesterStatus}
        harvesterError={harvesterError}
        onUpdateHarvesterConfig={handleUpdateHarvesterConfig}
        onRunHarvesterNow={handleRunHarvesterNow}
        onRunHarvesterSource={handleRunHarvesterSource}
        onImportJsonFile={handleImportJsonFile}
        onExportCatalogJson={handleExportCatalogJson}
        onResetCatalogSeed={handleResetCatalogSeed}
        ingestionLogs={ingestionLogs}
        cronStatus={cronStatus}
        cronError={cronError}
        onUpdateCronConfig={handleUpdateCronConfig}
        onRunCronNow={handleRunCronNow}
        canAccessDocs={canAccessDocs}
        getIdToken={getAuthIdToken}
      />

      {/* Whisper-Thin Bottom Scrubber & Tucked Simulation Popover */}
      <BottomControlDock
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((v) => !v)}
        catalog={catalog}
        focusedId={focusedId}
        onFocusChange={handleSelectObject}
        logD={logD}
        minLogD={telemetry?.minLogD ?? -6.4}
        onLogDChange={(val) => {
          setLogD(val);
          engineRef.current?.setLogScale(val);
        }}
        timeRate={timeRate}
        onTimeRateChange={(rate) => {
          setTimeRate(rate);
          if (engineRef.current) engineRef.current.timeRateDaysPerSec = rate;
        }}
        onSyncLiveUtc={() => {
          setTimeRate(REAL_TIME_DAYS_PER_SEC);
          if (engineRef.current) {
            engineRef.current.timeRateDaysPerSec = REAL_TIME_DAYS_PER_SEC;
            engineRef.current.resetToLiveEpoch();
          }
        }}
        solverMode={solverMode}
        onSolverModeChange={(mode) => {
          setSolverMode(mode);
          engineRef.current?.setSolverMode(mode);
        }}
        jupiterMassMult={jupiterMassMult}
        onJupiterMassChange={(mult) => {
          setJupiterMassMult(mult);
          engineRef.current?.setJupiterMassMultiplier(mult);
        }}
        relativity1PN={relativity1PN}
        onRelativityChange={(v) => {
          setRelativity1PN(v);
          engineRef.current?.setRelativity1PN(v);
        }}
        gridVisible={gridVisible}
        onGridVisibleChange={(v) => {
          setGridVisible(v);
          engineRef.current?.setGridVisible(v);
        }}
        orbitsVisible={orbitsVisible}
        onToggleOrbits={() => {
          setOrbitsVisible((prev) => {
            const next = !prev;
            engineRef.current?.setOrbitsVisible(next);
            return next;
          });
        }}
        onResetEpoch={() => engineRef.current?.resetPhysicsEpoch()}
        telemetry={telemetry}
        journeyActive={journeyActive}
        onToggleJourney={() => {
          setJourneyActive((prev) => {
            const next = !prev;
            if (engineRef.current) engineRef.current.journeyActive = next;
            return next;
          });
        }}
        labelsVisible={labelsVisible}
        onToggleLabels={() => {
          setLabelsVisible((prev) => {
            const next = !prev;
            engineRef.current?.setLabelsVisible(next);
            return next;
          });
        }}
        vectorsVisible={vectorsVisible}
        onToggleVectors={() => {
          setVectorsVisible((prev) => {
            const next = !prev;
            engineRef.current?.setVectorsVisible(next);
            return next;
          });
        }}
        similarityLinksVisible={similarityLinksVisible}
        onToggleSimilarityLinks={() => {
          setSimilarityLinksVisible((prev) => {
            const next = !prev;
            engineRef.current?.setSimilarityLinksVisible(next);
            return next;
          });
        }}
        scaleFactor={scaleFactor}
        expansionRate={expansionRate}
        onExpansionRateChange={(r) => {
          setExpansionRate(r);
          if (engineRef.current) engineRef.current.expansionRate = r;
        }}
        expansionPaused={expansionPaused}
        onToggleExpansionPaused={() => {
          setExpansionPaused((p) => {
            const next = !p;
            if (engineRef.current) engineRef.current.expansionPaused = next;
            return next;
          });
        }}
        motionBlur={motionBlur}
        onMotionBlurChange={(val) => {
          setMotionBlur(val);
          engineRef.current?.setMotionBlurIntensity(val);
        }}
        galacticHelixActive={galacticHelixActive}
        onToggleGalacticHelix={() => {
          setGalacticHelixActive((prev) => {
            const next = !prev;
            engineRef.current?.setGalacticHelixActive(next);
            return next;
          });
        }}
        onEnterEarthSurface={() => {
          engineRef.current?.enterEarthSurface();
          setEarthDissolveProgress(1);
          setEarthSurfaceOpen(true);
        }}
        authUserEmail={authUser?.email ?? null}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />
    </div>
  );
}
