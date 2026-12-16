import 'dotenv/config';
import {
  analyzeDocumentationGaps,
  autoFillDocumentationGaps,
  bumpVersionAndChangelog,
  type SemVerBumpLevel,
} from '../server/docsAutomation.ts';

async function main() {
  const args = process.argv.slice(2);
  const isAudit = args.includes('--audit');
  const isSync = args.includes('--sync');
  const bumpArg = args.find((a) => a.startsWith('--bump='));
  const bumpLevel = (bumpArg ? bumpArg.split('=')[1] : 'none') as SemVerBumpLevel;
  const summaryArg = args.find((a) => a.startsWith('--summary='));
  const summary = summaryArg ? summaryArg.slice('--summary='.length) : undefined;

  if (isAudit && !isSync && bumpLevel === 'none') {
    const report = analyzeDocumentationGaps();
    console.log(`\nLighthouse Documentation Audit (v${report.version})`);
    console.log(`Coverage: ${report.coveragePct}% (${report.passedChecks}/${report.totalChecks} checks)`);
    console.log(`Modules: ${report.modules.length} | Routes: ${report.routes.length} | Shaders: ${report.shaders.length} | Docs: ${report.docs.length}`);
    if (report.gaps.length === 0) {
      console.log('Status: 0 documentation gaps detected.\n');
    } else {
      console.log(`Detected Gaps (${report.gaps.length}):`);
      for (const gap of report.gaps) {
        console.log(`  - [${gap.severity.toUpperCase()}] (${gap.kind}) ${gap.subject} -> ${gap.targetDoc}`);
      }
      console.log('');
    }
    return;
  }

  if (isSync) {
    const res = await autoFillDocumentationGaps({ bumpVersion: bumpLevel, summary });
    console.log(`\nLighthouse Documentation Sync Complete`);
    console.log(`Version: v${res.previousVersion} -> v${res.version} (bumped: ${res.bumped})`);
    console.log(`Gaps: ${res.gapsBefore} -> ${res.gapsAfter} | Coverage: ${res.audit.coveragePct}%`);
    console.log(`Gemini AI Authoring: ${res.usedGemini ? 'Active' : 'Deterministic Sync'}`);
    if (res.geminiWarning) console.log(`Note: ${res.geminiWarning}`);
    if (res.filesCreated.length > 0) console.log(`Created: ${res.filesCreated.join(', ')}`);
    if (res.filesUpdated.length > 0) console.log(`Updated: ${res.filesUpdated.join(', ')}`);
    console.log('');
    return;
  }

  if (bumpLevel !== 'none') {
    const res = bumpVersionAndChangelog(bumpLevel, summary);
    console.log(`\nLighthouse SemVer Release Complete: v${res.previousVersion} -> v${res.nextVersion} (${res.resolvedLevel})`);
    console.log(`Updated: ${res.filesUpdated.join(', ')}\n`);
    return;
  }

  console.log('Usage: tsx scripts/docs-sync.ts [--audit] [--sync] [--bump=auto|patch|minor|major] [--summary="..."]');
}

main().catch((err) => {
  console.error('docs-sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
