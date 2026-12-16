import type {
  CatalogObject,
  IngestionLogEntry,
  ObjectDossier,
  VectorRecord,
} from '../types/astronomy';
import { buildSeedCatalog } from '../data/seedCatalog';
import { computePhysicalVector } from './similarityEngine';

const DB_NAME = 'LighthouseUniverseRAG_v1';
const DB_VERSION = 2;
const STORE_CATALOG = 'catalog';
const STORE_VECTORS = 'vectors';
const STORE_LOGS = 'ingestion_log';
const STORE_DOSSIERS = 'dossiers';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CATALOG)) {
        const store = db.createObjectStore(STORE_CATALOG, { keyPath: 'id' });
        store.createIndex('category', 'category', { unique: false });
        store.createIndex('provenance', 'provenance', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_VECTORS)) {
        db.createObjectStore(STORE_VECTORS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        db.createObjectStore(STORE_LOGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOSSIERS)) {
        db.createObjectStore(STORE_DOSSIERS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
  });
}

function txPromise<T>(tx: IDBTransaction, resultFn: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(resultFn());
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result || []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

export interface RagDbStats {
  totalObjects: number;
  physicalIndexedCount: number;
  semanticEmbeddedCount: number;
  semanticDimensions: number;
  cachedDossiersCount: number;
}

export class IndexedDbRagStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDb();
    }
    return this.dbPromise;
  }

  /**
   * Initializes IndexedDB, seeding the baseline catalog on first launch, migrating legacy records
   * (Sol/Luna names + newly added exotic seed objects), and loading cached dossiers.
   */
  public async initAndLoad(): Promise<{
    catalog: CatalogObject[];
    vectors: Map<string, VectorRecord>;
    logs: IngestionLogEntry[];
    dossiers: Map<string, ObjectDossier>;
  }> {
    const db = await this.getDb();
    let catalog = await getAllFromStore<CatalogObject>(db, STORE_CATALOG);
    let vectorList = await getAllFromStore<VectorRecord>(db, STORE_VECTORS);
    const logs = await getAllFromStore<IngestionLogEntry>(db, STORE_LOGS);
    const dossierList = await getAllFromStore<ObjectDossier>(db, STORE_DOSSIERS);
    const seed = buildSeedCatalog();

    if (catalog.length === 0) {
      await this.upsertCatalogObjects(seed);
      catalog = seed;
      vectorList = await getAllFromStore<VectorRecord>(db, STORE_VECTORS);
    } else {
      const existingById = new Map(catalog.map((c) => [c.id, c]));
      const seedById = new Map(seed.map((s) => [s.id, s]));
      const toUpsert: CatalogObject[] = [];

      // 1. Auto-migrate legacy names & legacy deep_sky exotic upgrades (Sgr A*, Orion Nebula, Crab Nebula)
      for (const item of catalog) {
        let dirty = false;
        if (item.id === 'sol-sun' && item.name === 'Sun') {
          item.name = 'Sol';
          dirty = true;
        } else if (item.id === 'sol-moon' && item.name === 'Moon') {
          item.name = 'Luna';
          dirty = true;
        }
        const seedMatch = seedById.get(item.id);
        if (
          seedMatch &&
          item.category === 'deep_sky' &&
          seedMatch.category !== 'deep_sky'
        ) {
          Object.assign(item, {
            category: seedMatch.category,
            visualStyle: seedMatch.visualStyle,
            color: seedMatch.color,
            secondaryColor: seedMatch.secondaryColor,
            radiusValue: seedMatch.radiusValue,
            radiusUnit: seedMatch.radiusUnit,
            schwarzschildRadiusKm: seedMatch.schwarzschildRadiusKm,
            spinPeriodMs: seedMatch.spinPeriodMs,
            hasJet: seedMatch.hasJet,
            summary: seedMatch.summary,
            tags: seedMatch.tags,
          });
          dirty = true;
        }
        if (dirty) {
          toUpsert.push(item);
        }
      }

      // 2. Automatically seed any newly added baseline objects (black holes, quasars, nebulae, gas fields, pulsars)
      for (const s of seed) {
        if (!existingById.has(s.id)) {
          toUpsert.push(s);
        }
      }

      if (toUpsert.length > 0) {
        const res = await this.upsertCatalogObjects(toUpsert);
        catalog = res.catalog;
        vectorList = Array.from(res.vectors.values());
      }

      // 3. Ensure every catalog item has an up-to-date physical vector (matching current dimension count)
      const vecMap = new Map(vectorList.map((v) => [v.id, v]));
      const expectedDim = catalog.length > 0 ? computePhysicalVector(catalog[0]).length : 18;
      const staleOrMissing: VectorRecord[] = [];
      for (const item of catalog) {
        const prev = vecMap.get(item.id);
        if (!prev || prev.physicalVector.length !== expectedDim) {
          staleOrMissing.push({
            id: item.id,
            semanticVector: prev?.semanticVector ?? null,
            physicalVector: computePhysicalVector(item),
            updatedAt: prev?.updatedAt ?? new Date().toISOString(),
            embeddingModel: prev?.embeddingModel,
          });
        }
      }
      if (staleOrMissing.length > 0) {
        await this.upsertVectors(staleOrMissing);
        for (const v of staleOrMissing) vecMap.set(v.id, v);
        vectorList = Array.from(vecMap.values());
      }
    }

    logs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return {
      catalog,
      vectors: new Map(vectorList.map((v) => [v.id, v])),
      logs,
      dossiers: new Map(dossierList.map((d) => [d.id, d])),
    };
  }

  public async upsertCatalogObjects(
    items: CatalogObject[]
  ): Promise<{ added: number; updated: number; catalog: CatalogObject[]; vectors: Map<string, VectorRecord> }> {
    const db = await this.getDb();
    const existingList = await getAllFromStore<CatalogObject>(db, STORE_CATALOG);
    const existingVectors = await getAllFromStore<VectorRecord>(db, STORE_VECTORS);
    const existingMap = new Map(existingList.map((x) => [x.id, x]));
    const vecMap = new Map(existingVectors.map((v) => [v.id, v]));

    let added = 0;
    let updated = 0;
    const now = new Date().toISOString();

    const tx = db.transaction([STORE_CATALOG, STORE_VECTORS], 'readwrite');
    const catStore = tx.objectStore(STORE_CATALOG);
    const vecStore = tx.objectStore(STORE_VECTORS);

    for (const item of items) {
      if (existingMap.has(item.id)) {
        updated++;
      } else {
        added++;
      }
      existingMap.set(item.id, item);
      catStore.put(item);

      const prevVec = vecMap.get(item.id);
      const nextVec: VectorRecord = {
        id: item.id,
        semanticVector: prevVec?.semanticVector ?? null,
        physicalVector: computePhysicalVector(item),
        updatedAt: prevVec?.semanticVector ? prevVec.updatedAt : now,
        embeddingModel: prevVec?.embeddingModel,
      };
      vecMap.set(item.id, nextVec);
      vecStore.put(nextVec);
    }

    await txPromise(tx, () => undefined);
    return {
      added,
      updated,
      catalog: Array.from(existingMap.values()),
      vectors: vecMap,
    };
  }

  public async upsertVectors(records: VectorRecord[]): Promise<void> {
    if (records.length === 0) return;
    const db = await this.getDb();
    const tx = db.transaction(STORE_VECTORS, 'readwrite');
    const store = tx.objectStore(STORE_VECTORS);
    for (const rec of records) {
      store.put(rec);
    }
    await txPromise(tx, () => undefined);
  }

  public async upsertDossier(dossier: ObjectDossier): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_DOSSIERS, 'readwrite');
    tx.objectStore(STORE_DOSSIERS).put(dossier);
    await txPromise(tx, () => undefined);
  }

  public async upsertDossiersBatch(dossiers: ObjectDossier[]): Promise<void> {
    if (dossiers.length === 0) return;
    const db = await this.getDb();
    const tx = db.transaction(STORE_DOSSIERS, 'readwrite');
    const store = tx.objectStore(STORE_DOSSIERS);
    for (const d of dossiers) {
      store.put(d);
    }
    await txPromise(tx, () => undefined);
  }

  public async appendIngestionLog(entry: IngestionLogEntry): Promise<IngestionLogEntry[]> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_LOGS, 'readwrite');
    tx.objectStore(STORE_LOGS).put(entry);
    await txPromise(tx, () => undefined);
    const all = await getAllFromStore<IngestionLogEntry>(db, STORE_LOGS);
    all.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return all.slice(0, 50);
  }

  public async resetToSeed(): Promise<{
    catalog: CatalogObject[];
    vectors: Map<string, VectorRecord>;
    logs: IngestionLogEntry[];
    dossiers: Map<string, ObjectDossier>;
  }> {
    const db = await this.getDb();
    const tx = db.transaction([STORE_CATALOG, STORE_VECTORS, STORE_LOGS, STORE_DOSSIERS], 'readwrite');
    tx.objectStore(STORE_CATALOG).clear();
    tx.objectStore(STORE_VECTORS).clear();
    tx.objectStore(STORE_LOGS).clear();
    tx.objectStore(STORE_DOSSIERS).clear();
    await txPromise(tx, () => undefined);
    return this.initAndLoad();
  }

  public static computeStats(
    catalog: CatalogObject[],
    vectors: Map<string, VectorRecord>,
    dossiers?: Map<string, ObjectDossier>
  ): RagDbStats {
    let semanticEmbeddedCount = 0;
    let semanticDimensions = 0;
    for (const v of vectors.values()) {
      if (v.semanticVector && v.semanticVector.length > 0) {
        semanticEmbeddedCount++;
        if (semanticDimensions === 0) semanticDimensions = v.semanticVector.length;
      }
    }
    return {
      totalObjects: catalog.length,
      physicalIndexedCount: vectors.size,
      semanticEmbeddedCount,
      semanticDimensions,
      cachedDossiersCount: dossiers?.size ?? 0,
    };
  }
}

export const ragStore = new IndexedDbRagStore();
