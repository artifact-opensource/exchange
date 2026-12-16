import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileText,
  GitBranch,
  Loader2,
  RefreshCw,
  Sparkles,
  Tag,
} from 'lucide-react';

interface DocGapItem {
  id: string;
  kind: string;
  severity: 'high' | 'medium' | 'low';
  targetDoc: string;
  subject: string;
  description: string;
}

interface DocFileSummary {
  path: string;
  title: string;
  sizeBytes: number;
  updatedAt: string;
  sha256: string;
}

interface DocsSchedulerStatus {
  enabled: boolean;
  intervalHours: number;
  autoBump: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastSummary: string | null;
}

interface DocAuditReport {
  version: string;
  scannedAt: string;
  coveragePct: number;
  totalChecks: number;
  passedChecks: number;
  gaps: DocGapItem[];
  docs: DocFileSummary[];
  routes: string[];
  shaders: string[];
  modules: string[];
  geminiConfigured: boolean;
  scheduler: DocsSchedulerStatus;
}

/**
 * Renders Markdown safely into native React nodes (headings, code blocks, lists, paragraphs)
 * without ever using raw HTML injection.
 */
function SafeMarkdownView({ content }: { content: string }) {
  const lines = content.split('\n');
  const blocks: Array<{ type: 'code' | 'h1' | 'h2' | 'h3' | 'li' | 'quote' | 'p'; text: string }> = [];
  let inCode = false;
  let codeBuf: string[] = [];

  for (const raw of lines) {
    if (raw.trim().startsWith('```')) {
      if (inCode) {
        blocks.push({ type: 'code', text: codeBuf.join('\n') });
        codeBuf = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(raw);
      continue;
    }
    const line = raw.trim();
    if (!line || line === '---' || line.startsWith('<!--')) continue;
    if (line.startsWith('# ')) blocks.push({ type: 'h1', text: line.slice(2) });
    else if (line.startsWith('## ')) blocks.push({ type: 'h2', text: line.slice(3) });
    else if (line.startsWith('### ')) blocks.push({ type: 'h3', text: line.slice(4) });
    else if (line.startsWith('> ')) blocks.push({ type: 'quote', text: line.slice(2) });
    else if (line.startsWith('- ') || line.startsWith('* ')) blocks.push({ type: 'li', text: line.slice(2) });
    else blocks.push({ type: 'p', text: line });
  }
  if (codeBuf.length > 0) {
    blocks.push({ type: 'code', text: codeBuf.join('\n') });
  }

  return (
    <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-300">
      {blocks.map((b, i) => {
        if (b.type === 'h1') {
          return (
            <h4 key={i} className="text-xs font-semibold text-white pt-1">
              {b.text}
            </h4>
          );
        }
        if (b.type === 'h2') {
          return (
            <h5 key={i} className="text-[11px] font-semibold text-sky-300 pt-2 border-t border-slate-800/70">
              {b.text}
            </h5>
          );
        }
        if (b.type === 'h3') {
          return (
            <h6 key={i} className="text-[11px] font-medium text-slate-100 pt-1">
              {b.text}
            </h6>
          );
        }
        if (b.type === 'code') {
          return (
            <pre
              key={i}
              className="p-2 rounded bg-[#050505] border border-white/10 text-[10px] font-mono text-white/80 overflow-x-auto whitespace-pre"
            >
              {b.text}
            </pre>
          );
        }
        if (b.type === 'quote') {
          return (
            <div key={i} className="pl-2 border-l-2 border-sky-500/50 text-slate-400 text-[10px]">
              {b.text}
            </div>
          );
        }
        if (b.type === 'li') {
          return (
            <div key={i} className="pl-2.5 relative text-slate-300">
              <span className="absolute left-0 text-sky-400">·</span>
              <span>{b.text}</span>
            </div>
          );
        }
        return (
          <p key={i} className="text-slate-300 break-words">
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

export function DocsWorkbenchPanel() {
  const [audit, setAudit] = useState<DocAuditReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedDocPath, setSelectedDocPath] = useState<string>('docs/README.md');
  const [docContent, setDocContent] = useState<string>('');
  const [docLoading, setDocLoading] = useState<boolean>(false);

  const fetchDocFile = useCallback(async (relPath: string) => {
    setSelectedDocPath(relPath);
    setDocLoading(true);
    try {
      const res = await fetch(`/api/docs/file?path=${encodeURIComponent(relPath)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to read document.');
      setDocContent(data.content || '');
    } catch (err) {
      setDocContent('');
      setError(err instanceof Error ? err.message : 'Unable to load document.');
    } finally {
      setDocLoading(false);
    }
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/docs/status');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load documentation status.');
      setAudit(data as DocAuditReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documentation status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    void fetchDocFile('docs/README.md');
  }, [loadStatus, fetchDocFile]);

  const handleScan = async () => {
    setBusyAction('scan');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/docs/scan', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Scan failed.');
      setAudit(data as DocAuditReport);
      setStatusMessage(`Scanned ${data.modules.length} modules, ${data.routes.length} routes, ${data.shaders.length} shaders.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async (bumpVersion: 'none' | 'auto') => {
    setBusyAction(bumpVersion === 'auto' ? 'sync-release' : 'sync');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/docs/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bumpVersion }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed.');
      if (data.audit) setAudit(data.audit as DocAuditReport);
      setStatusMessage(data.summary || 'Documentation synchronized.');
      void fetchDocFile(selectedDocPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBump = async (level: 'patch' | 'minor') => {
    setBusyAction(`bump-${level}`);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/docs/bump', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Version bump failed.');
      if (data.audit) setAudit(data.audit as DocAuditReport);
      setStatusMessage(`Released v${data.nextVersion} (${data.resolvedLevel}) and updated CHANGELOG.md.`);
      void fetchDocFile(selectedDocPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Version bump failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSchedulerPatch = async (patch: { enabled?: boolean; intervalHours?: number; autoBump?: boolean }) => {
    try {
      const res = await fetch('/api/docs/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (res.ok && data.scheduler) {
        setAudit((prev) => (prev ? { ...prev, scheduler: data.scheduler } : prev));
      }
    } catch {
      // Ignore transient scheduler errors
    }
  };

  if (loading && !audit) {
    return (
      <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>Scanning documentation &amp; codebase...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 font-light">
      {/* Version & Coverage Summary */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-sky-300" />
            <h2 className="text-xs font-normal tracking-[0.02em] text-slate-100">Documentation &amp; Versioning</h2>
          </div>
          {audit && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-normal text-sky-300">
              <Tag className="w-3 h-3" />
              v{audit.version}
            </span>
          )}
        </div>

        {audit && (
          <div className="p-3 rounded-lg bg-white/[0.03] border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Codebase Doc Coverage</span>
              <span
                className={`font-mono font-normal tabular-nums ${
                  audit.coveragePct >= 95 ? 'text-emerald-300' : audit.coveragePct >= 75 ? 'text-amber-300' : 'text-rose-400'
                }`}
              >
                {audit.coveragePct}% ({audit.passedChecks}/{audit.totalChecks})
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  audit.coveragePct >= 95 ? 'bg-emerald-400' : audit.coveragePct >= 75 ? 'bg-amber-400' : 'bg-rose-400'
                }`}
                style={{ width: `${audit.coveragePct}%` }}
              />
            </div>
            <div className="grid grid-cols-4 gap-1 pt-0.5 text-center font-mono text-[10px]">
              <div className="bg-[#050505] rounded py-1 border border-white/10">
                <div className="text-slate-100 font-semibold">{audit.docs.length}</div>
                <div className="text-slate-500">Docs</div>
              </div>
              <div className="bg-[#050505] rounded py-1 border border-white/10">
                <div className="text-slate-100 font-semibold">{audit.modules.length}</div>
                <div className="text-slate-500">Modules</div>
              </div>
              <div className="bg-[#050505] rounded py-1 border border-white/10">
                <div className="text-slate-100 font-semibold">{audit.routes.length}</div>
                <div className="text-slate-500">Routes</div>
              </div>
              <div className="bg-[#050505] rounded py-1 border border-white/10">
                <div className="text-slate-100 font-semibold">{audit.shaders.length}</div>
                <div className="text-slate-500">Shaders</div>
              </div>
            </div>
          </div>
        )}

        {/* Automation Controls */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleScan}
            className="min-h-[40px] px-2.5 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-slate-700/80 text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer touch-manipulation"
          >
            {busyAction === 'scan' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" /> : <RefreshCw className="w-3.5 h-3.5 text-sky-400" />}
            <span>Scan Gaps</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleSync('none')}
            className="min-h-[40px] px-2.5 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer touch-manipulation"
          >
            {busyAction === 'sync' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>Auto-Fill Gaps</span>
          </button>
        </div>

        {/* SemVer Release Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleSync('auto')}
            className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-sky-500/40 text-sky-300 text-[11px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer touch-manipulation"
          >
            {busyAction === 'sync-release' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitBranch className="w-3.5 h-3.5" />}
            <span>Sync &amp; Auto-Version</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleBump('patch')}
            className="min-h-[38px] px-2.5 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-slate-700/80 text-slate-300 text-[11px] font-mono disabled:opacity-50 cursor-pointer touch-manipulation"
          >
            +Patch
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleBump('minor')}
            className="min-h-[38px] px-2.5 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-slate-700/80 text-slate-300 text-[11px] font-mono disabled:opacity-50 cursor-pointer touch-manipulation"
          >
            +Minor
          </button>
        </div>

        {/* Auto-Loop Scheduler Row */}
        {audit && (
          <div className="flex items-center justify-between gap-2 p-2 rounded-md bg-[#050505] border border-slate-800/80 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-slate-400 whitespace-nowrap">Auto-Sync Loop</span>
              <select
                value={audit.scheduler.intervalHours}
                onChange={(e) => handleSchedulerPatch({ intervalHours: Number(e.target.value) })}
                className="bg-[#050505] border border-slate-700/80 rounded px-1.5 py-0.5 text-[10px] text-slate-200 focus:outline-none"
              >
                <option value={1}>1h</option>
                <option value={6}>6h</option>
                <option value={12}>12h</option>
                <option value={24}>24h</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => handleSchedulerPatch({ enabled: !audit.scheduler.enabled })}
              className={`px-2 py-1 rounded border text-[10px] font-medium cursor-pointer touch-manipulation ${
                audit.scheduler.enabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#050505] border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {audit.scheduler.enabled ? 'Enabled' : 'Paused'}
            </button>
          </div>
        )}

        {statusMessage && (
          <div className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-800/60 rounded-md p-2">
            {statusMessage}
          </div>
        )}
        {error && (
          <div className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded-md p-2">
            {error}
          </div>
        )}
      </section>

      {/* Gap Detector Report */}
      {audit && (
        <section className="pt-3 border-t border-slate-800/90 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-semibold text-slate-200">Detected Gaps</h3>
            <span className="text-[10px] font-mono text-slate-400">{audit.gaps.length} open</span>
          </div>

          {audit.gaps.length === 0 ? (
            <div className="p-2.5 rounded-md bg-emerald-950/30 border border-emerald-800/50 flex items-center gap-2 text-[11px] text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>All routes, shaders, modules, and core docs are up to date.</span>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[140px] overflow-y-auto obs-scroll">
              {audit.gaps.map((gap) => (
                <div
                  key={gap.id}
                  className="p-2 rounded-md bg-[#050505] border border-amber-500/30 text-[11px] space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 font-medium text-amber-300 truncate">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{gap.subject}</span>
                    </span>
                    <span className="text-[9px] font-mono uppercase text-slate-400 shrink-0">
                      {gap.kind.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">{gap.description}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Interactive Documentation Browser & Safe Reader */}
      {audit && (
        <section className="pt-3 border-t border-slate-800/90 space-y-2">
          <h3 className="text-xs font-semibold text-slate-200">Documentation Library (/docs)</h3>
          <div className="flex flex-wrap gap-1">
            {audit.docs.map((doc) => {
              const shortName = doc.path.replace(/^docs\//, '').replace(/\.md$/, '');
              const active = selectedDocPath === doc.path;
              return (
                <button
                  key={doc.path}
                  type="button"
                  onClick={() => void fetchDocFile(doc.path)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono transition-colors cursor-pointer touch-manipulation ${
                    active
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      : 'bg-[#050505] text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  <FileText className="w-3 h-3 shrink-0" />
                  <span>{shortName}</span>
                </button>
              );
            })}
          </div>

          <div className="p-3 rounded-md bg-[#050505] border border-slate-800/90 max-h-[280px] overflow-y-auto obs-scroll">
            {docLoading ? (
              <div className="py-6 flex items-center justify-center gap-2 text-[11px] text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                <span>Loading {selectedDocPath}...</span>
              </div>
            ) : (
              <SafeMarkdownView content={docContent} />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
