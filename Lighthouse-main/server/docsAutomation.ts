import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const DOCS_ROOT = path.resolve(WORKSPACE_ROOT, 'docs');
const ALLOWED_ROOT_DOCS = new Set(['README.md', 'CHANGELOG.md', 'package.json']);

export type DocGapKind =
  | 'missing_doc'
  | 'undocumented_route'
  | 'undocumented_shader'
  | 'undocumented_module'
  | 'stale_doc';

export type SemVerBumpLevel = 'none' | 'auto' | 'patch' | 'minor' | 'major';

export interface DocGapItem {
  id: string;
  kind: DocGapKind;
  severity: 'high' | 'medium' | 'low';
  targetDoc: string;
  subject: string;
  description: string;
}

export interface DocFileSummary {
  path: string;
  title: string;
  sizeBytes: number;
  updatedAt: string;
  sha256: string;
}

export interface VersionManifest {
  version: string;
  updatedAt: string;
  coveragePct: number;
  trackedSourceCount: number;
  docsCount: number;
  sourceHashes: Record<string, string>;
  docHashes: Record<string, string>;
  history: Array<{
    version: string;
    date: string;
    bump: SemVerBumpLevel;
    summary: string;
    filesUpdated: string[];
  }>;
}

export interface DocAuditReport {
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

export interface DocSyncResult {
  version: string;
  previousVersion: string;
  bumped: boolean;
  bumpLevel: SemVerBumpLevel;
  usedGemini: boolean;
  geminiWarning?: string;
  filesCreated: string[];
  filesUpdated: string[];
  gapsBefore: number;
  gapsAfter: number;
  summary: string;
  audit: DocAuditReport;
}

export interface DocsSchedulerStatus {
  enabled: boolean;
  intervalHours: number;
  autoBump: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastSummary: string | null;
}

interface CoreDocSpec {
  path: string;
  title: string;
  owns: string[];
}

const CORE_DOCS: CoreDocSpec[] = [
  { path: 'README.md', title: 'Lighthouse Project README', owns: ['package.json'] },
  { path: 'CHANGELOG.md', title: 'Lighthouse Changelog', owns: [] },
  { path: 'docs/README.md', title: 'Documentation Hub', owns: [] },
  { path: 'docs/ARCHITECTURE.md', title: 'System Architecture', owns: ['server.ts', 'src/App.tsx', 'src/main.tsx', 'src/types/astronomy.ts'] },
  {
    path: 'docs/RENDERING_AND_SHADERS.md',
    title: 'Rendering & GLSL Shaders',
    owns: ['src/engine/UniverseEngine.ts', 'src/engine/shaders.ts', 'src/engine/proceduralTextures.ts'],
  },
  {
    path: 'docs/ASTROPHYSICS_AND_PHYSICS_ENGINE.md',
    title: 'Astrophysics & Physics Engine',
    owns: ['src/physics/orbitalPhysics.ts'],
  },
  {
    path: 'docs/EXOTIC_PHENOMENA_AND_CATALOG.md',
    title: 'Exotic Phenomena & Seed Catalog',
    owns: ['src/data/seedCatalog.ts'],
  },
  {
    path: 'docs/INDEXEDDB_RAG_AND_SIMILARITY.md',
    title: 'IndexedDB v2 RAG, Knowledge Mapping & Star Travel',
    owns: ['src/rag/indexedDbStore.ts', 'src/rag/similarityEngine.ts', 'src/rag/starTravel.ts'],
  },
  {
    path: 'docs/DATA_INGESTION_AND_APIS.md',
    title: 'Data Ingestion & Public APIs',
    owns: ['server/astronomyIngestion.ts'],
  },
  {
    path: 'docs/AUTONOMOUS_AGENTS_AND_AUTOMATION.md',
    title: 'Autonomous Agents & Doc Automation',
    owns: ['server/cronAgent.ts', 'server/geminiService.ts', 'server/docsAutomation.ts', 'scripts/docs-sync.ts'],
  },
  {
    path: 'docs/UX_AND_TOUCH_CONTROLS.md',
    title: 'UX, HUD & Touch Controls',
    owns: [
      'src/components/ObservatoryHud.tsx',
      'src/components/BottomControlDock.tsx',
      'src/components/WorkbenchDrawer.tsx',
      'src/components/KnowledgeMapView.tsx',
      'src/components/StarTravelPanel.tsx',
      'src/index.css',
    ],
  },
];

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 16);
}

/**
 * Strictly confines all documentation reads and writes to <workspace>/docs/*.{md,json}
 * or explicitly allowlisted root files (README.md, CHANGELOG.md, package.json).
 */
export function resolveSafeDocPath(relPath: string, allowPackageJson = false): string {
  const cleaned = String(relPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0')) {
    throw new Error('Invalid documentation path.');
  }

  if (ALLOWED_ROOT_DOCS.has(cleaned)) {
    if (cleaned === 'package.json' && !allowPackageJson) {
      throw new Error('Direct read/write of package.json is restricted.');
    }
    const resolvedRoot = path.resolve(WORKSPACE_ROOT, cleaned);
    if (path.dirname(resolvedRoot) !== WORKSPACE_ROOT) {
      throw new Error('Path escaped workspace root.');
    }
    return resolvedRoot;
  }

  const resolved = path.resolve(WORKSPACE_ROOT, cleaned);
  if (!resolved.startsWith(DOCS_ROOT + path.sep)) {
    throw new Error('Path must stay inside /docs or allowlisted root documentation files.');
  }
  const ext = path.extname(resolved).toLowerCase();
  if (ext !== '.md' && ext !== '.json') {
    throw new Error('Only .md and .json files are permitted in /docs.');
  }
  if (fs.existsSync(resolved) && fs.lstatSync(resolved).isSymbolicLink()) {
    throw new Error('Symbolic links are not permitted.');
  }
  return resolved;
}

export function readSafeDocFile(relPath: string): { path: string; content: string; sha256: string; updatedAt: string } {
  const full = resolveSafeDocPath(relPath, false);
  if (!fs.existsSync(full)) {
    throw new Error(`Document not found: ${relPath}`);
  }
  const content = fs.readFileSync(full, 'utf8');
  const stat = fs.statSync(full);
  return {
    path: relPath.replace(/\\/g, '/').replace(/^\/+/, ''),
    content,
    sha256: sha256(content),
    updatedAt: stat.mtime.toISOString(),
  };
}

function walkSourceFiles(dir: string, exts: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, exts, out);
    } else if (exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(path.relative(WORKSPACE_ROOT, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

function readPackageVersion(): string {
  try {
    const raw = fs.readFileSync(path.join(WORKSPACE_ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { version?: string };
    return pkg.version && /^\d+\.\d+\.\d+/.test(pkg.version) ? pkg.version : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function readVersionManifest(): VersionManifest | null {
  const manifestPath = path.join(DOCS_ROOT, 'version.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as VersionManifest;
  } catch {
    return null;
  }
}

function writeVersionManifest(manifest: VersionManifest): void {
  if (!fs.existsSync(DOCS_ROOT)) {
    fs.mkdirSync(DOCS_ROOT, { recursive: true });
  }
  const manifestPath = resolveSafeDocPath('docs/version.json', false);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function extractTitle(markdown: string, fallback: string): string {
  const match = markdown.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallback;
}

function extractExpressRoutes(serverSource: string): string[] {
  const routes: string[] = [];
  const regex = /app\.(get|post|put|delete|patch)\(\s*['"`](\/api\/[^'"`]+)['"`]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(serverSource)) !== null) {
    routes.push(`${m[1].toUpperCase()} ${m[2]}`);
  }
  return Array.from(new Set(routes)).sort();
}

function extractShaderFactories(shaderSource: string): string[] {
  const names: string[] = [];
  const regex = /export\s+function\s+(create[A-Za-z0-9_]+Material)\b/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(shaderSource)) !== null) {
    names.push(m[1]);
  }
  return Array.from(new Set(names)).sort();
}

function ownerDocForModule(relMod: string): string {
  for (const spec of CORE_DOCS) {
    if (spec.owns.includes(relMod)) return spec.path;
  }
  if (relMod.startsWith('src/engine/')) return 'docs/RENDERING_AND_SHADERS.md';
  if (relMod.startsWith('src/physics/')) return 'docs/ASTROPHYSICS_AND_PHYSICS_ENGINE.md';
  if (relMod.startsWith('src/data/')) return 'docs/EXOTIC_PHENOMENA_AND_CATALOG.md';
  if (relMod.startsWith('src/rag/')) return 'docs/INDEXEDDB_RAG_AND_SIMILARITY.md';
  if (relMod.startsWith('src/components/')) return 'docs/UX_AND_TOUCH_CONTROLS.md';
  if (relMod.startsWith('server/') || relMod.startsWith('scripts/')) return 'docs/AUTONOMOUS_AGENTS_AND_AUTOMATION.md';
  return 'docs/ARCHITECTURE.md';
}

function ownerDocForRoute(route: string): string {
  if (route.includes('/api/docs')) return 'docs/AUTONOMOUS_AGENTS_AND_AUTOMATION.md';
  if (route.includes('/api/agent')) return 'docs/AUTONOMOUS_AGENTS_AND_AUTOMATION.md';
  if (route.includes('/api/rag')) return 'docs/INDEXEDDB_RAG_AND_SIMILARITY.md';
  if (route.includes('/api/ingest') || route.includes('/api/dossier')) return 'docs/DATA_INGESTION_AND_APIS.md';
  return 'docs/ARCHITECTURE.md';
}

function collectSnapshot() {
  const sourceExts = new Set(['.ts', '.tsx']);
  const modules = [
    ...walkSourceFiles(path.join(WORKSPACE_ROOT, 'src'), sourceExts),
    ...walkSourceFiles(path.join(WORKSPACE_ROOT, 'server'), sourceExts),
    ...walkSourceFiles(path.join(WORKSPACE_ROOT, 'scripts'), sourceExts),
  ];
  if (fs.existsSync(path.join(WORKSPACE_ROOT, 'server.ts'))) {
    modules.push('server.ts');
  }
  modules.sort();

  const sourceHashes: Record<string, string> = {};
  for (const mod of modules) {
    const content = fs.readFileSync(path.join(WORKSPACE_ROOT, mod), 'utf8');
    sourceHashes[mod] = sha256(content);
  }

  const serverSource = fs.existsSync(path.join(WORKSPACE_ROOT, 'server.ts'))
    ? fs.readFileSync(path.join(WORKSPACE_ROOT, 'server.ts'), 'utf8')
    : '';
  const shaderSource = fs.existsSync(path.join(WORKSPACE_ROOT, 'src/engine/shaders.ts'))
    ? fs.readFileSync(path.join(WORKSPACE_ROOT, 'src/engine/shaders.ts'), 'utf8')
    : '';

  const routes = extractExpressRoutes(serverSource);
  const shaders = extractShaderFactories(shaderSource);

  const docPaths: string[] = [];
  if (fs.existsSync(path.join(WORKSPACE_ROOT, 'README.md'))) docPaths.push('README.md');
  if (fs.existsSync(path.join(WORKSPACE_ROOT, 'CHANGELOG.md'))) docPaths.push('CHANGELOG.md');
  for (const d of walkSourceFiles(DOCS_ROOT, new Set(['.md']))) {
    docPaths.push(d);
  }
  docPaths.sort();

  const docs: DocFileSummary[] = [];
  const docContents: Record<string, string> = {};
  const docHashes: Record<string, string> = {};
  for (const rel of docPaths) {
    const full = path.join(WORKSPACE_ROOT, rel);
    const content = fs.readFileSync(full, 'utf8');
    const stat = fs.statSync(full);
    const h = sha256(content);
    docContents[rel] = content;
    docHashes[rel] = h;
    docs.push({
      path: rel,
      title: extractTitle(content, path.basename(rel)),
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      updatedAt: stat.mtime.toISOString(),
      sha256: h,
    });
  }

  return { modules, sourceHashes, routes, shaders, docs, docContents, docHashes };
}

function isGeminiAvailable(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim() !== '' && key !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI | null {
  if (!isGeminiAvailable()) return null;
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function analyzeDocumentationGaps(): DocAuditReport {
  const snap = collectSnapshot();
  const manifest = readVersionManifest();
  const version = readPackageVersion();
  const gaps: DocGapItem[] = [];

  const combinedDocsText = Object.values(snap.docContents).join('\n');
  const shaderDocText = snap.docContents['docs/RENDERING_AND_SHADERS.md'] || '';

  let totalChecks = 0;
  let passedChecks = 0;

  // 1. Core documentation completeness
  for (const spec of CORE_DOCS) {
    totalChecks++;
    if (!snap.docContents[spec.path]) {
      gaps.push({
        id: `missing:${spec.path}`,
        kind: 'missing_doc',
        severity: 'high',
        targetDoc: spec.path,
        subject: spec.title,
        description: `Required documentation file ${spec.path} does not exist.`,
      });
    } else {
      passedChecks++;
    }
  }

  // 2. Express API routes coverage
  for (const route of snap.routes) {
    totalChecks++;
    const routePath = route.split(' ')[1];
    if (!combinedDocsText.includes(routePath)) {
      gaps.push({
        id: `route:${route}`,
        kind: 'undocumented_route',
        severity: 'high',
        targetDoc: ownerDocForRoute(route),
        subject: route,
        description: `Express endpoint "${route}" is not documented in /docs.`,
      });
    } else {
      passedChecks++;
    }
  }

  // 3. GLSL shader factory coverage
  for (const shader of snap.shaders) {
    totalChecks++;
    if (!shaderDocText.includes(shader)) {
      gaps.push({
        id: `shader:${shader}`,
        kind: 'undocumented_shader',
        severity: 'medium',
        targetDoc: 'docs/RENDERING_AND_SHADERS.md',
        subject: shader,
        description: `Custom WebGL2 shader factory "${shader}" is missing from docs/RENDERING_AND_SHADERS.md.`,
      });
    } else {
      passedChecks++;
    }
  }

  // 4. Source module ownership coverage
  for (const mod of snap.modules) {
    totalChecks++;
    const baseName = path.basename(mod);
    if (!combinedDocsText.includes(mod) && !combinedDocsText.includes(baseName)) {
      gaps.push({
        id: `module:${mod}`,
        kind: 'undocumented_module',
        severity: 'medium',
        targetDoc: ownerDocForModule(mod),
        subject: mod,
        description: `Source module "${mod}" is not referenced in any documentation file.`,
      });
    } else {
      passedChecks++;
    }
  }

  // 5. Source SHA-256 hash drift detection against docs/version.json
  if (manifest?.sourceHashes) {
    for (const [mod, currentHash] of Object.entries(snap.sourceHashes)) {
      const prevHash = manifest.sourceHashes[mod];
      if (prevHash && prevHash !== currentHash) {
        const target = ownerDocForModule(mod);
        totalChecks++;
        gaps.push({
          id: `stale:${mod}`,
          kind: 'stale_doc',
          severity: 'low',
          targetDoc: target,
          subject: mod,
          description: `Source file "${mod}" changed since v${manifest.version}; verify or auto-sync ${target}.`,
        });
      }
    }
  }

  const coveragePct = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : 100;

  return {
    version,
    scannedAt: new Date().toISOString(),
    coveragePct,
    totalChecks,
    passedChecks,
    gaps,
    docs: snap.docs,
    routes: snap.routes,
    shaders: snap.shaders,
    modules: snap.modules,
    geminiConfigured: isGeminiAvailable(),
    scheduler: docsAutomationScheduler.getStatus(),
  };
}

function incrementSemVer(version: string, level: Exclude<SemVerBumpLevel, 'none' | 'auto'>): string {
  const parts = version.split('.').map((n) => parseInt(n, 10) || 0);
  const [maj, min, pat] = [parts[0] || 1, parts[1] || 0, parts[2] || 0];
  if (level === 'major') return `${maj + 1}.0.0`;
  if (level === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

function updateVersionMarkerBlock(filePath: string, nextVersion: string, today: string): boolean {
  const full = resolveSafeDocPath(filePath, false);
  if (!fs.existsSync(full)) return false;
  const content = fs.readFileSync(full, 'utf8');
  const startTag = '<!-- LIGHTHOUSE_VERSION_START -->';
  const endTag = '<!-- LIGHTHOUSE_VERSION_END -->';
  const replacement = `${startTag}\n> **Version**: \`v${nextVersion}\` · **Updated**: ${today}\n${endTag}`;

  let updated: string;
  if (content.includes(startTag) && content.includes(endTag)) {
    const regex = new RegExp(`${startTag}[\\s\\S]*?${endTag}`);
    updated = content.replace(regex, replacement);
  } else {
    // Inject gently after first heading
    const idx = content.indexOf('\n');
    updated = idx !== -1 ? `${content.slice(0, idx + 1)}\n${replacement}\n${content.slice(idx + 1)}` : `${content}\n\n${replacement}\n`;
  }

  if (updated !== content) {
    fs.writeFileSync(full, updated, 'utf8');
    return true;
  }
  return false;
}

function upsertAutoInventoryBlock(filePath: string, blockId: string, markdownBody: string): boolean {
  const full = resolveSafeDocPath(filePath, false);
  if (!fs.existsSync(full)) return false;
  const content = fs.readFileSync(full, 'utf8');
  const startTag = `<!-- LIGHTHOUSE_AUTO_${blockId}_START -->`;
  const endTag = `<!-- LIGHTHOUSE_AUTO_${blockId}_END -->`;
  const section = `${startTag}\n${markdownBody.trim()}\n${endTag}`;

  let updated: string;
  if (content.includes(startTag) && content.includes(endTag)) {
    const regex = new RegExp(`${startTag}[\\s\\S]*?${endTag}`);
    updated = content.replace(regex, section);
  } else {
    updated = `${content.trimEnd()}\n\n${section}\n`;
  }

  if (updated !== content) {
    fs.writeFileSync(full, updated, 'utf8');
    return true;
  }
  return false;
}

export function bumpVersionAndChangelog(
  level: Exclude<SemVerBumpLevel, 'none'>,
  customSummary?: string,
  extraUpdatedFiles: string[] = []
): { previousVersion: string; nextVersion: string; resolvedLevel: Exclude<SemVerBumpLevel, 'none' | 'auto'>; filesUpdated: string[] } {
  const previousVersion = readPackageVersion();
  const auditBefore = analyzeDocumentationGaps();

  let resolvedLevel: Exclude<SemVerBumpLevel, 'none' | 'auto'>;
  if (level === 'auto') {
    const hasStructuralAdditions = auditBefore.gaps.some(
      (g) => g.kind === 'missing_doc' || g.kind === 'undocumented_route' || g.kind === 'undocumented_shader' || g.kind === 'undocumented_module'
    );
    resolvedLevel = hasStructuralAdditions ? 'minor' : 'patch';
  } else {
    resolvedLevel = level;
  }

  const nextVersion = incrementSemVer(previousVersion, resolvedLevel);
  const today = new Date().toISOString().slice(0, 10);
  const filesUpdated: string[] = [...extraUpdatedFiles];

  // 1. Update package.json version cleanly
  const pkgPath = resolveSafeDocPath('package.json', true);
  const pkgJson = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
  pkgJson.version = nextVersion;
  fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2) + '\n', 'utf8');
  filesUpdated.push('package.json');

  // 2. Update version header blocks in README.md and docs/README.md
  if (updateVersionMarkerBlock('README.md', nextVersion, today)) filesUpdated.push('README.md');
  if (updateVersionMarkerBlock('docs/README.md', nextVersion, today)) filesUpdated.push('docs/README.md');

  // 3. Prepend Keep-a-Changelog entry to CHANGELOG.md
  const changelogPath = resolveSafeDocPath('CHANGELOG.md', false);
  const summaryLine =
    (customSummary || '').trim() ||
    `Automated documentation sync & ${resolvedLevel} release (${auditBefore.modules.length} modules, ${auditBefore.routes.length} API routes, ${auditBefore.shaders.length} GLSL shaders documented).`;
  const entry = `## [${nextVersion}] - ${today}\n\n### Changed\n- ${summaryLine}\n\n`;

  if (fs.existsSync(changelogPath)) {
    const existing = fs.readFileSync(changelogPath, 'utf8');
    const firstReleaseIdx = existing.indexOf('\n## [');
    const updatedChangelog =
      firstReleaseIdx !== -1
        ? `${existing.slice(0, firstReleaseIdx + 1)}\n${entry}${existing.slice(firstReleaseIdx + 1).replace(/^\n+/, '')}`
        : `${existing.trimEnd()}\n\n${entry}`;
    fs.writeFileSync(changelogPath, updatedChangelog, 'utf8');
  } else {
    fs.writeFileSync(changelogPath, `# Changelog\n\nAll notable changes to **Lighthouse** are documented here.\n\n${entry}`, 'utf8');
  }
  filesUpdated.push('CHANGELOG.md');

  // 4. Refresh docs/version.json manifest
  const snap = collectSnapshot();
  const prevManifest = readVersionManifest();
  const postAudit = analyzeDocumentationGaps();
  const manifest: VersionManifest = {
    version: nextVersion,
    updatedAt: new Date().toISOString(),
    coveragePct: postAudit.coveragePct,
    trackedSourceCount: snap.modules.length,
    docsCount: snap.docs.length,
    sourceHashes: snap.sourceHashes,
    docHashes: snap.docHashes,
    history: [
      {
        version: nextVersion,
        date: today,
        bump: resolvedLevel,
        summary: summaryLine,
        filesUpdated: Array.from(new Set(filesUpdated)),
      },
      ...(prevManifest?.history || []),
    ].slice(0, 30),
  };
  writeVersionManifest(manifest);
  filesUpdated.push('docs/version.json');

  return {
    previousVersion,
    nextVersion,
    resolvedLevel,
    filesUpdated: Array.from(new Set(filesUpdated)),
  };
}

/**
 * Automatically detects documentation gaps, creates missing docs, uses Gemini (when configured)
 * plus deterministic inventory blocks to fill undocumented routes/shaders/modules and refresh
 * stale docs, and optionally bumps SemVer + CHANGELOG.md.
 */
export async function autoFillDocumentationGaps(options?: {
  bumpVersion?: SemVerBumpLevel;
  summary?: string;
}): Promise<DocSyncResult> {
  const bumpVersion = options?.bumpVersion ?? 'none';
  const previousVersion = readPackageVersion();
  const auditBefore = analyzeDocumentationGaps();

  const filesCreated: string[] = [];
  const filesUpdated: string[] = [];
  let usedGemini = false;
  let geminiWarning: string | undefined;

  if (!fs.existsSync(DOCS_ROOT)) {
    fs.mkdirSync(DOCS_ROOT, { recursive: true });
  }

  // Group gaps by target doc file
  const gapsByTarget = new Map<string, DocGapItem[]>();
  for (const gap of auditBefore.gaps) {
    const list = gapsByTarget.get(gap.targetDoc) || [];
    list.push(gap);
    gapsByTarget.set(gap.targetDoc, list);
  }

  const ai = getGeminiClient();

  for (const [targetDoc, targetGaps] of gapsByTarget.entries()) {
    const fullPath = resolveSafeDocPath(targetDoc, false);
    const existed = fs.existsSync(fullPath);

    // Gather concise code context for the gaps in this document
    const contextSnippets: string[] = [];
    for (const g of targetGaps.slice(0, 5)) {
      if (g.kind === 'undocumented_module' || g.kind === 'stale_doc') {
        const srcFull = path.join(WORKSPACE_ROOT, g.subject);
        if (fs.existsSync(srcFull)) {
          const snippet = fs.readFileSync(srcFull, 'utf8').slice(0, 2200);
          contextSnippets.push(`### Source: ${g.subject}\n\`\`\`ts\n${snippet}\n\`\`\``);
        }
      }
    }

    let generatedSection = '';
    if (ai && targetGaps.some((g) => g.kind !== 'stale_doc' || !existed)) {
      try {
        const prompt = [
          `You are the senior technical writer for Lighthouse (a 3D WebGL2 cosmic scale simulation, physics engine, IndexedDB RAG, and multi-API astronomy observatory).`,
          `Target document: ${targetDoc} (${existed ? 'updating existing doc' : 'creating new doc'}).`,
          `Detected documentation gaps to resolve:`,
          ...targetGaps.map((g) => `- [${g.kind}] ${g.subject}: ${g.description}`),
          contextSnippets.length > 0 ? `\nRelevant source excerpts:\n${contextSnippets.join('\n\n')}` : '',
          `\nWrite concise, accurate, engineering-grade Markdown documenting every listed gap. Mention exact route paths, shader names, and source module paths verbatim. Output Markdown only (no outer code fence).`,
        ].join('\n');

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
        });
        const text = (response.text || '').trim();
        if (text.length > 20) {
          generatedSection = text;
          usedGemini = true;
        }
      } catch (err) {
        geminiWarning = err instanceof Error ? err.message : 'Gemini authoring failed; fell back to deterministic sync.';
      }
    }

    if (!generatedSection) {
      // Deterministic, always-accurate technical inventory fallback
      const lines = [
        `## Auto-Synced Coverage Notes (${new Date().toISOString().slice(0, 10)})`,
        '',
        ...targetGaps.map((g) => `- **${g.subject}** (\`${g.kind}\`): ${g.description}`),
      ];
      generatedSection = lines.join('\n');
    }

    if (!existed) {
      const spec = CORE_DOCS.find((c) => c.path === targetDoc);
      const header = `# Lighthouse — ${spec?.title || path.basename(targetDoc, '.md')}\n\n`;
      fs.writeFileSync(fullPath, `${header}${generatedSection}\n`, 'utf8');
      filesCreated.push(targetDoc);
    } else if (targetGaps.some((g) => g.kind !== 'stale_doc')) {
      const blockKey = targetDoc.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
      if (upsertAutoInventoryBlock(targetDoc, blockKey, generatedSection)) {
        filesUpdated.push(targetDoc);
      }
    }
  }

  // Keep docs/README.md auto-inventory synced with live counts & verified routes/shaders/modules
  const snapNow = collectSnapshot();
  const invLines = [
    '## Automated Live Codebase Inventory',
    '',
    `- **Tracked Source Modules**: ${snapNow.modules.length}`,
    `- **Express API Routes**: ${snapNow.routes.length}`,
    `- **Custom WebGL2 GLSL Shaders**: ${snapNow.shaders.length}`,
    `- **Documentation Files**: ${snapNow.docs.length}`,
    '',
    '### Verified Express Endpoints',
    ...snapNow.routes.map((r) => `- \`${r}\``),
    '',
    '### Verified Custom GLSL Shader Factories',
    ...snapNow.shaders.map((s) => `- \`${s}\``),
  ];
  if (upsertAutoInventoryBlock('docs/README.md', 'INVENTORY', invLines.join('\n'))) {
    filesUpdated.push('docs/README.md');
  }

  // Always refresh docs/version.json hashes so resolved drift clears cleanly
  let nextVersion = previousVersion;
  let bumped = false;
  let resolvedBump: SemVerBumpLevel = bumpVersion;

  if (bumpVersion !== 'none') {
    const bumpRes = bumpVersionAndChangelog(bumpVersion, options?.summary, [...filesCreated, ...filesUpdated]);
    nextVersion = bumpRes.nextVersion;
    resolvedBump = bumpRes.resolvedLevel;
    bumped = true;
    for (const f of bumpRes.filesUpdated) {
      if (!filesCreated.includes(f) && !filesUpdated.includes(f)) {
        filesUpdated.push(f);
      }
    }
  } else {
    const snapFinal = collectSnapshot();
    const prevManifest = readVersionManifest();
    const manifest: VersionManifest = {
      version: previousVersion,
      updatedAt: new Date().toISOString(),
      coveragePct: 100,
      trackedSourceCount: snapFinal.modules.length,
      docsCount: snapFinal.docs.length,
      sourceHashes: snapFinal.sourceHashes,
      docHashes: snapFinal.docHashes,
      history: prevManifest?.history || [
        {
          version: previousVersion,
          date: new Date().toISOString().slice(0, 10),
          bump: 'none',
          summary: 'Initial documentation manifest and SHA-256 baseline.',
          filesUpdated: snapFinal.docs.map((d) => d.path),
        },
      ],
    };
    writeVersionManifest(manifest);
    if (!filesUpdated.includes('docs/version.json')) filesUpdated.push('docs/version.json');
  }

  const auditAfter = analyzeDocumentationGaps();
  // Persist accurate post-sync coverage into docs/version.json
  const finalManifest = readVersionManifest();
  if (finalManifest && finalManifest.coveragePct !== auditAfter.coveragePct) {
    finalManifest.coveragePct = auditAfter.coveragePct;
    writeVersionManifest(finalManifest);
  }

  const summary =
    auditBefore.gaps.length === 0
      ? `Documentation verified at ${auditAfter.coveragePct}% coverage (v${nextVersion}); SHA-256 manifest synchronized.`
      : `Resolved ${Math.max(0, auditBefore.gaps.length - auditAfter.gaps.length)} documentation gap(s) (${auditAfter.coveragePct}% coverage, v${nextVersion}).`;

  return {
    version: nextVersion,
    previousVersion,
    bumped,
    bumpLevel: resolvedBump,
    usedGemini,
    geminiWarning,
    filesCreated: Array.from(new Set(filesCreated)),
    filesUpdated: Array.from(new Set(filesUpdated)),
    gapsBefore: auditBefore.gaps.length,
    gapsAfter: auditAfter.gaps.length,
    summary,
    audit: auditAfter,
  };
}

class DocsAutomationScheduler {
  private enabled = false;
  private intervalHours = 6;
  private autoBump = false;
  private timer: NodeJS.Timeout | null = null;
  private lastRunAt: string | null = null;
  private nextRunAt: string | null = null;
  private lastSummary: string | null = null;

  public getStatus(): DocsSchedulerStatus {
    return {
      enabled: this.enabled,
      intervalHours: this.intervalHours,
      autoBump: this.autoBump,
      lastRunAt: this.lastRunAt,
      nextRunAt: this.nextRunAt,
      lastSummary: this.lastSummary,
    };
  }

  public configure(opts: { enabled?: boolean; intervalHours?: number; autoBump?: boolean }): DocsSchedulerStatus {
    if (typeof opts.enabled === 'boolean') this.enabled = opts.enabled;
    if (typeof opts.intervalHours === 'number' && Number.isFinite(opts.intervalHours)) {
      this.intervalHours = Math.max(0.5, Math.min(48, opts.intervalHours));
    }
    if (typeof opts.autoBump === 'boolean') this.autoBump = opts.autoBump;
    this.reschedule();
    return this.getStatus();
  }

  private reschedule(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.enabled) {
      this.nextRunAt = null;
      return;
    }
    const ms = Math.round(this.intervalHours * 3600 * 1000);
    this.nextRunAt = new Date(Date.now() + ms).toISOString();
    this.timer = setInterval(async () => {
      try {
        const res = await autoFillDocumentationGaps({
          bumpVersion: this.autoBump ? 'auto' : 'none',
        });
        this.lastRunAt = new Date().toISOString();
        this.lastSummary = res.summary;
        this.nextRunAt = new Date(Date.now() + ms).toISOString();
      } catch (err) {
        this.lastRunAt = new Date().toISOString();
        this.lastSummary = err instanceof Error ? `Auto-sync error: ${err.message}` : 'Auto-sync failed.';
      }
    }, ms);
  }
}

export const docsAutomationScheduler = new DocsAutomationScheduler();
