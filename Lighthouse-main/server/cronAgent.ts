import type { AgentFocusDomain, CatalogObject, CronAgentStatus, CronRunRecord } from '../src/types/astronomy.ts';
import { runGeminiCatalogExpansion } from './geminiService.ts';
import fs from 'fs';
import path from 'path';

const CRON_STATE_FILE = path.join(process.cwd(), '.lighthouse-data', 'cron-agent.json');


/**
 * Server-side looped Cron Scheduler for the autonomous Gemini Catalog Expansion Agent.
 * Defaults to a 1-hour cycle (configurable 0.5h - 24h) and supports immediate manual triggers.
 */
export class GeminiCatalogCronAgent {
  private enabled = true;
  private intervalHours = 1;
  private focusDomain: AgentFocusDomain = 'auto_balance';
  private isRunning = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextRunAt: string | null = null;
  private lastRunAt: string | null = null;
  private totalCycles = 0;
  private totalDiscovered = 0;
  private recentRuns: CronRunRecord[] = [];
  private discoveredCatalog = new Map<string, CatalogObject>();
  private knownNames = new Set<string>([
    'Sol',
    'Mercury',
    'Venus',
    'Earth',
    'Luna',
    'Mars',
    'Jupiter',
    'Io',
    'Europa',
    'Ganymede',
    'Callisto',
    'Saturn',
    'Titan',
    'Uranus',
    'Neptune',
    'Pluto',
    'Charon',
    'Proxima Centauri',
    'Alpha Centauri A',
    'Sirius A',
    'TRAPPIST-1',
    '51 Pegasi',
    '55 Cancri',
    'HD 209458',
    'Sagittarius A*',
    'Cygnus X-1',
    'M87*',
    'TON 618',
    '3C 273',
    '3C 48',
    'J0313-1806',
    'Orion Nebula (M42)',
    'Eagle Nebula (M16)',
    'Carina Nebula (NGC 3372)',
    'Ring Nebula (M57)',
    'Helix Nebula (NGC 7293)',
    'Horsehead Molecular Cloud (Barnard 33)',
    'Sagittarius B2 Molecular Cloud',
    'Perseus Molecular Cloud',
    'Vela Pulsar',
    'PSR J0437-4715',
    'Crab Nebula (M1)',
    'Veil Nebula (NGC 6960)',
    'Cassiopeia A',
    'Large Magellanic Cloud',
    'Andromeda Galaxy (M31)',
    'Virgo Supercluster Core',
    'Coma Cluster (Abell 1656)',
  ]);

  constructor() {
    this.loadFromDisk();
    this.rescheduleTimer();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(CRON_STATE_FILE)) return;
      const raw = fs.readFileSync(CRON_STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
      if (typeof parsed.intervalHours === 'number') this.intervalHours = parsed.intervalHours;
      if (parsed.focusDomain) this.focusDomain = parsed.focusDomain;
      if (parsed.lastRunAt) this.lastRunAt = parsed.lastRunAt;
      if (typeof parsed.totalCycles === 'number') this.totalCycles = parsed.totalCycles;
      if (typeof parsed.totalDiscovered === 'number') this.totalDiscovered = parsed.totalDiscovered;
      if (Array.isArray(parsed.recentRuns)) this.recentRuns = parsed.recentRuns.slice(0, 20);
      if (Array.isArray(parsed.discoveredCatalog)) {
        for (const obj of parsed.discoveredCatalog) {
          if (obj?.id) {
            this.discoveredCatalog.set(obj.id, obj);
            if (obj.name) this.knownNames.add(obj.name);
          }
        }
      }
      if (Array.isArray(parsed.knownNames)) {
        for (const n of parsed.knownNames) {
          if (n) this.knownNames.add(n);
        }
      }
    } catch {}
  }

  private saveToDisk(): void {
    try {
      const dataDir = path.dirname(CRON_STATE_FILE);
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const blob = {
        enabled: this.enabled,
        intervalHours: this.intervalHours,
        focusDomain: this.focusDomain,
        lastRunAt: this.lastRunAt,
        totalCycles: this.totalCycles,
        totalDiscovered: this.totalDiscovered,
        recentRuns: this.recentRuns.slice(0, 20),
        discoveredCatalog: Array.from(this.discoveredCatalog.values()),
        knownNames: Array.from(this.knownNames),
      };
      const tmp = `${CRON_STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(blob), 'utf-8');
      fs.renameSync(tmp, CRON_STATE_FILE);
    } catch {}
  }

  public registerKnownNames(names: string[]): void {
    for (const n of names) {
      const clean = String(n || '').trim();
      if (clean) this.knownNames.add(clean);
    }
    this.saveToDisk();
  }


  public configure(opts: {
    enabled?: boolean;
    intervalHours?: number;
    focusDomain?: AgentFocusDomain;
    knownNames?: string[];
  }): CronAgentStatus {
    if (typeof opts.enabled === 'boolean') this.enabled = opts.enabled;
    if (typeof opts.intervalHours === 'number' && Number.isFinite(opts.intervalHours)) {
      this.intervalHours = Math.max(0.5, Math.min(24, opts.intervalHours));
    }
    if (opts.focusDomain) {
      this.focusDomain = opts.focusDomain;
    }
    if (Array.isArray(opts.knownNames)) {
      this.registerKnownNames(opts.knownNames);
    }
    this.rescheduleTimer();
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
    const intervalMs = Math.round(this.intervalHours * 60 * 60 * 1000);
    this.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
    this.timer = setInterval(() => {
      this.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
      void this.runCycle('scheduled');
    }, intervalMs);
  }

  public async runCycle(
    trigger: 'scheduled' | 'manual',
    extraKnownNames?: string[],
    overrideDomain?: AgentFocusDomain
  ): Promise<{ added: CatalogObject[]; run: CronRunRecord; status: CronAgentStatus }> {
    if (this.isRunning) {
      throw new Error('A Gemini catalog expansion cycle is already in progress.');
    }
    if (Array.isArray(extraKnownNames)) {
      this.registerKnownNames(extraKnownNames);
    }

    const domain = overrideDomain || this.focusDomain;
    this.isRunning = true;
    const started = Date.now();
    const runId = `run-${started}`;

    try {
      const discovered = await runGeminiCatalogExpansion(Array.from(this.knownNames), domain, 4);
      const added: CatalogObject[] = [];
      for (const obj of discovered) {
        if (!this.discoveredCatalog.has(obj.id)) {
          this.discoveredCatalog.set(obj.id, obj);
          this.knownNames.add(obj.name);
          added.push(obj);
        }
      }

      const nowIso = new Date().toISOString();
      this.lastRunAt = nowIso;
      this.totalCycles += 1;
      this.totalDiscovered += added.length;

      const run: CronRunRecord = {
        id: runId,
        timestamp: nowIso,
        trigger,
        domain,
        addedCount: added.length,
        addedNames: added.map((a) => a.name),
        status: 'success',
        durationMs: Date.now() - started,
      };
      this.recentRuns = [run, ...this.recentRuns].slice(0, 20);
      this.saveToDisk();
      return { added, run, status: this.getStatus() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error during Gemini catalog expansion';
      const run: CronRunRecord = {
        id: runId,
        timestamp: new Date().toISOString(),
        trigger,
        domain,
        addedCount: 0,
        addedNames: [],
        status: 'error',
        error: msg,
        durationMs: Date.now() - started,
      };
      this.recentRuns = [run, ...this.recentRuns].slice(0, 20);
      this.saveToDisk();
      throw err;

    } finally {
      this.isRunning = false;
    }
  }

  public getDiscoveries(): CatalogObject[] {
    return Array.from(this.discoveredCatalog.values());
  }

  public getStatus(): CronAgentStatus {
    return {
      enabled: this.enabled,
      intervalHours: this.intervalHours,
      focusDomain: this.focusDomain,
      isRunning: this.isRunning,
      nextRunAt: this.nextRunAt,
      lastRunAt: this.lastRunAt,
      totalCycles: this.totalCycles,
      totalDiscovered: this.totalDiscovered,
      recentRuns: this.recentRuns,
    };
  }
}

export const catalogCronAgent = new GeminiCatalogCronAgent();
