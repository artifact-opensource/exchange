import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  FileText,
  Folder,
  Rocket,
  Tag,
  X,
} from 'lucide-react';
import {
  GitHubDeployment,
  GitHubDocEntry,
  GitHubDocFile,
  GitHubRelease,
  GitHubRepo,
} from '../types';
import {
  fetchRepoDeployments,
  fetchRepoDocMarkdown,
  fetchRepoDocsList,
  fetchRepoReleases,
} from '../services/githubService';

interface ProjectViewProps {
  repoPath: string;
  repoDetails: GitHubRepo | null;
  accentColor: string;
  onClose: () => void;
}

type RepoTab = 'docs' | 'releases' | 'deployments';

function MarkdownPreview({ content }: { content: string }) {
  return (
    <article className="text-white/80 text-[13.5px] md:text-[14.5px] leading-relaxed space-y-3">
      <ReactMarkdown
        components={{
          h1: ({ children }) => (
            <h1 className="text-xl md:text-2xl font-bold text-white tracking-tight mt-5 mb-3 pb-2 border-b border-white/10">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-base md:text-lg font-semibold text-white/95 mt-6 mb-2">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-sm md:text-base font-semibold text-sky-300/90 mt-4 mb-1.5">{children}</h3>
          ),
          h4: ({ children }) => (
            <h4 className="text-sm font-medium text-white/90 mt-3 mb-1">{children}</h4>
          ),
          p: ({ children }) => <p className="my-2.5 text-white/75 leading-relaxed">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 my-2.5 space-y-1 text-white/75">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 my-2.5 space-y-1 text-white/75">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-sky-400/60 bg-white/[0.03] pl-4 pr-3 py-2 my-3 text-white/65 italic">
              {children}
            </blockquote>
          ),
          strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
          em: ({ children }) => <em className="italic text-white/85">{children}</em>,
          hr: () => <hr className="border-white/10 my-5" />,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-400 hover:text-sky-300 underline underline-offset-2"
            >
              {children}
            </a>
          ),
          code: ({ className, children }) => {
            const isBlock = Boolean(className?.includes('language-'));
            return isBlock ? (
              <code className="block font-mono text-xs text-emerald-300/90 whitespace-pre-wrap">
                {children}
              </code>
            ) : (
              <code className="font-mono text-[12px] text-sky-200 bg-white/[0.07] px-1.5 py-0.5 rounded">
                {children}
              </code>
            );
          },
          pre: ({ children }) => (
            <pre className="my-3 p-3.5 rounded-lg bg-[#050505] border border-white/10 overflow-x-auto text-xs font-mono leading-relaxed">
              {children}
            </pre>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </article>
  );
}

function deploymentBadgeClass(state: string): string {
  const s = state.toLowerCase();
  if (s === 'success' || s === 'active') return 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10';
  if (s === 'failure' || s === 'error') return 'text-rose-300 border-rose-400/30 bg-rose-500/10';
  if (s === 'inactive') return 'text-white/40 border-white/10 bg-white/[0.03]';
  return 'text-amber-300 border-amber-400/30 bg-amber-500/10';
}

export default function ProjectView({ repoPath, repoDetails, onClose }: ProjectViewProps) {
  const [activeTab, setActiveTab] = useState<RepoTab>('docs');

  // Documentation (/docs folder only — Markdown native preview only)
  const [docsPath, setDocsPath] = useState('docs');
  const [docEntries, setDocEntries] = useState<GitHubDocEntry[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [selectedDoc, setSelectedDoc] = useState<GitHubDocFile | null>(null);
  const [docFileLoading, setDocFileLoading] = useState(false);

  // Releases & Deployments
  const [releases, setReleases] = useState<GitHubRelease[]>([]);
  const [deployments, setDeployments] = useState<GitHubDeployment[]>([]);
  const [releasesLoading, setReleasesLoading] = useState(true);
  const [deploymentsLoading, setDeploymentsLoading] = useState(true);

  useEffect(() => {
    setDocsPath('docs');
    setSelectedDoc(null);
  }, [repoPath]);

  useEffect(() => {
    let alive = true;
    setDocsLoading(true);
    fetchRepoDocsList(repoPath, docsPath)
      .then(async (entries) => {
        if (!alive) return;
        setDocEntries(entries);
        const files = entries.filter((e) => e.type === 'file');
        const preferred =
          files.find((f) => /^(readme|index|overview)\.mdx?$/i.test(f.name)) || files[0] || null;
        if (preferred) {
          setDocFileLoading(true);
          const loaded = await fetchRepoDocMarkdown(repoPath, preferred.path);
          if (alive) {
            setSelectedDoc(loaded);
            setDocFileLoading(false);
          }
        } else {
          setSelectedDoc(null);
        }
      })
      .finally(() => {
        if (alive) setDocsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [repoPath, docsPath]);

  useEffect(() => {
    let alive = true;
    setReleasesLoading(true);
    setDeploymentsLoading(true);

    fetchRepoReleases(repoPath)
      .then((list) => {
        if (alive) setReleases(list);
      })
      .finally(() => {
        if (alive) setReleasesLoading(false);
      });

    fetchRepoDeployments(repoPath)
      .then((list) => {
        if (alive) setDeployments(list);
      })
      .finally(() => {
        if (alive) setDeploymentsLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [repoPath]);

  const handleOpenDoc = async (entry: GitHubDocEntry) => {
    if (entry.type === 'dir') {
      setDocsPath(entry.path);
      return;
    }
    setDocFileLoading(true);
    const file = await fetchRepoDocMarkdown(repoPath, entry.path);
    setSelectedDoc(file);
    setDocFileLoading(false);
  };

  const handleDocsUp = () => {
    if (docsPath === 'docs') return;
    const parts = docsPath.split('/');
    parts.pop();
    setDocsPath(parts.length > 0 ? parts.join('/') : 'docs');
  };

  const modalContent = (
    <motion.div
      initial={{ opacity: 0, scale: 0.94, y: 16 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: 16 }}
      transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
      className="fixed inset-0 z-[200] flex items-center justify-center p-3 md:p-10 pointer-events-none"
    >
      <div className="w-full h-full max-w-6xl bg-[#080808]/95 border border-white/10 backdrop-blur-3xl rounded-xl overflow-hidden flex flex-col pointer-events-auto shadow-[0_0_100px_rgba(0,0,0,0.6)]">
        {/* Header */}
        <header className="p-4 md:p-6 border-b border-white/10 flex justify-between items-center bg-white/[0.02] gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="p-2 hover:bg-white/5 rounded-full transition-colors text-white/50 hover:text-white shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="text-lg md:text-2xl font-bold tracking-tight text-white uppercase truncate">
                {repoDetails?.name || repoPath.split('/')[1]}
              </h2>
              <p className="text-[10px] md:text-xs font-mono text-white/40 tracking-wider mt-0.5 truncate">
                {repoPath} · Documentation, Releases &amp; Deployments
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {repoDetails?.html_url && (
              <a
                href={repoDetails.html_url}
                target="_blank"
                rel="noreferrer"
                title="View on GitHub"
                className="p-2 hover:bg-white/5 rounded-full transition-colors text-white/50 hover:text-white"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 hover:bg-white/5 rounded-full transition-colors text-white/50 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Overview Sidebar */}
          <aside className="w-full md:w-72 p-4 md:p-6 border-b md:border-b-0 md:border-r border-white/10 space-y-5 bg-black/25 shrink-0 md:overflow-y-auto">
            <div>
              <h3 className="text-[10px] font-mono text-white/30 uppercase tracking-[0.25em] mb-2">
                Overview
              </h3>
              <p className="text-xs md:text-sm text-white/70 leading-relaxed font-light">
                {repoDetails?.description || 'Public project summary and documentation.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10">
              <div>
                <h4 className="text-[9px] font-mono text-white/30 uppercase tracking-wider">Language</h4>
                <p className="text-xs font-semibold text-white/85 mt-0.5">
                  {repoDetails?.language || '—'}
                </p>
              </div>
              <div>
                <h4 className="text-[9px] font-mono text-white/30 uppercase tracking-wider">Stars</h4>
                <p className="text-xs font-semibold text-white/85 mt-0.5">
                  {repoDetails?.stargazers_count ?? 0}
                </p>
              </div>
              <div>
                <h4 className="text-[9px] font-mono text-white/30 uppercase tracking-wider">Releases</h4>
                <p className="text-xs font-semibold text-white/85 mt-0.5">
                  {releasesLoading ? '…' : releases.length}
                </p>
              </div>
              <div>
                <h4 className="text-[9px] font-mono text-white/30 uppercase tracking-wider">Deployments</h4>
                <p className="text-xs font-semibold text-white/85 mt-0.5">
                  {deploymentsLoading ? '…' : deployments.length}
                </p>
              </div>
            </div>
          </aside>

          {/* Main Scoped Content: Docs (/docs only), Releases, Deployments */}
          <div className="flex-1 min-h-0 flex flex-col bg-[#050505] overflow-hidden">
            {/* Scoped 3-Tab Navigation */}
            <div className="px-4 pt-3 border-b border-white/10 flex items-center gap-2 shrink-0 bg-black/30">
              <button
                type="button"
                onClick={() => setActiveTab('docs')}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'docs'
                    ? 'border-white text-white'
                    : 'border-transparent text-white/45 hover:text-white/80'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Docs</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('releases')}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'releases'
                    ? 'border-white text-white'
                    : 'border-transparent text-white/45 hover:text-white/80'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>Releases ({releases.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('deployments')}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'deployments'
                    ? 'border-white text-white'
                    : 'border-transparent text-white/45 hover:text-white/80'
                }`}
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>Deployments ({deployments.length})</span>
              </button>
            </div>

            {/* TAB 1: /docs FOLDER ONLY — NATIVE MARKDOWN PREVIEW ONLY */}
            {activeTab === 'docs' && (
              <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
                {/* Docs Folder List */}
                <div className="w-full md:w-64 border-b md:border-b-0 md:border-r border-white/10 flex flex-col max-h-48 md:max-h-none overflow-y-auto shrink-0 bg-black/20">
                  <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between text-[11px] font-mono text-white/50">
                    <span className="truncate">/{docsPath}</span>
                    {docsPath !== 'docs' && (
                      <button
                        type="button"
                        onClick={handleDocsUp}
                        className="text-[10px] text-white/45 hover:text-white cursor-pointer shrink-0 ml-2"
                      >
                        Up
                      </button>
                    )}
                  </div>

                  {docsLoading ? (
                    <div className="p-4 text-xs text-white/40 font-mono">Loading docs…</div>
                  ) : docEntries.length === 0 ? (
                    <div className="p-4 text-xs text-white/45 leading-relaxed">
                      No Markdown documentation found inside <span className="font-mono text-white/60">/docs</span>.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.05]">
                      {docEntries.map((entry) => {
                        const isSelected = selectedDoc?.path === entry.path;
                        return (
                          <button
                            key={entry.path}
                            type="button"
                            onClick={() => void handleOpenDoc(entry)}
                            className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                              isSelected ? 'bg-white/10 text-white' : 'text-white/65 hover:bg-white/[0.04] hover:text-white'
                            }`}
                          >
                            {entry.type === 'dir' ? (
                              <Folder className="w-3.5 h-3.5 text-amber-300/80 shrink-0" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-sky-300/80 shrink-0" />
                            )}
                            <span className="text-xs font-mono truncate">{entry.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Native Rendered Markdown Reader (No raw/edit toggle) */}
                <div className="flex-1 min-h-0 overflow-y-auto p-5 md:p-8">
                  {docFileLoading ? (
                    <div className="text-xs text-white/40 font-mono">Rendering document…</div>
                  ) : selectedDoc ? (
                    <div className="max-w-3xl">
                      <div className="text-[10px] font-mono text-white/35 uppercase tracking-widest mb-4">
                        {selectedDoc.path}
                      </div>
                      <MarkdownPreview content={selectedDoc.content} />
                    </div>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center py-12 text-white/45">
                      <BookOpen className="w-8 h-8 mb-3 opacity-30" />
                      <p className="text-xs font-mono uppercase tracking-wider">
                        {docEntries.length > 0
                          ? 'Select a Markdown document to read'
                          : 'No documentation published in docs/ yet'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: RELEASES */}
            {activeTab === 'releases' && (
              <div className="flex-1 overflow-y-auto p-5 md:p-8 space-y-4">
                {releasesLoading ? (
                  <p className="text-xs font-mono text-white/40">Loading releases…</p>
                ) : releases.length === 0 ? (
                  <div className="py-16 text-center text-white/45 text-xs font-mono uppercase tracking-wider">
                    No published releases for this repository.
                  </div>
                ) : (
                  releases.map((rel) => (
                    <div
                      key={rel.id}
                      className="rounded-lg border border-white/10 bg-white/[0.02] p-4 md:p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-sky-500/15 border border-sky-400/30 text-sky-200">
                            {rel.tag_name}
                          </span>
                          <h3 className="text-sm md:text-base font-semibold text-white truncate">
                            {rel.name}
                          </h3>
                          {rel.prerelease && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-amber-500/15 border border-amber-400/30 text-amber-200">
                              Pre-release
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-[11px] font-mono text-white/45">
                          <span>
                            {new Date(rel.published_at || rel.created_at).toLocaleDateString()}
                          </span>
                          {rel.html_url && (
                            <a
                              href={rel.html_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sky-300 hover:underline inline-flex items-center gap-1"
                            >
                              <span>Release page</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      {rel.body && (
                        <div className="pt-2 border-t border-white/10">
                          <MarkdownPreview content={rel.body} />
                        </div>
                      )}

                      {rel.assets.length > 0 && (
                        <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                          {rel.assets.map((asset) => (
                            <a
                              key={asset.name}
                              href={asset.browser_download_url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-[11px] font-mono text-white/75"
                            >
                              {asset.name} ({(asset.size / 1024).toFixed(0)} KB)
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 3: DEPLOYMENTS */}
            {activeTab === 'deployments' && (
              <div className="flex-1 overflow-y-auto p-5 md:p-8 space-y-3">
                {deploymentsLoading ? (
                  <p className="text-xs font-mono text-white/40">Loading deployments…</p>
                ) : deployments.length === 0 ? (
                  <div className="py-16 text-center text-white/45 text-xs font-mono uppercase tracking-wider">
                    No active deployments recorded for this repository.
                  </div>
                ) : (
                  deployments.map((dep) => (
                    <div
                      key={dep.id}
                      className="rounded-lg border border-white/10 bg-white/[0.02] p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-medium text-white">{dep.environment}</span>
                          <span
                            className={`px-2 py-0.5 text-[10px] font-mono uppercase rounded border ${deploymentBadgeClass(
                              dep.state,
                            )}`}
                          >
                            {dep.state}
                          </span>
                        </div>
                        {dep.description && (
                          <p className="text-xs text-white/60">{dep.description}</p>
                        )}
                        <div className="text-[11px] font-mono text-white/40">
                          Updated {new Date(dep.updated_at || dep.created_at).toLocaleString()}
                          {dep.creator?.login ? ` · by ${dep.creator.login}` : ''}
                        </div>
                      </div>

                      {dep.target_url && (
                        <a
                          href={dep.target_url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-md border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-xs font-mono text-sky-300 inline-flex items-center gap-1.5"
                        >
                          <span>Open deployment</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );

  return createPortal(modalContent, document.body);
}
