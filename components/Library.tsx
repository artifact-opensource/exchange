'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { RESEARCH_CATALOG, CATEGORY_LABELS, CATEGORY_COLORS, ResearchCategory } from '@/lib/research-data'
import { initDB, buildFullIndex, search as searchIndex, getRelated, IndexedResearchItem } from '@/lib/research-index'
import MorphX from './MorphX'

/* Simple file icon component */
function FileIcon({ color = '#fff' }: { color?: string }) {
  return (
    <svg width="32" height="36" viewBox="0 0 32 36" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="2" y="4" width="28" height="32" rx="3" fill={color} opacity="0.07" stroke={color} strokeWidth="1" />
      <path d="M8 8h14v2H8V8zm0 4h14v2H8v-2zm0 4h10v2H8v-2z" stroke={color} strokeWidth="1" opacity="0.5" fill="none" />
      <path d="M20 4v5h5" stroke={color} strokeWidth="1" opacity="0.25" />
    </svg>
  )
}

import ReactMarkdown from 'react-markdown'

/* Slide-over native Markdown paper previewer (read-only) */
function PaperOverlay({ item, related, onClose }: { item: IndexedResearchItem; related: IndexedResearchItem[]; onClose: () => void }) {
  const [content, setContent] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setContent(null); setLoading(true)
    const basename = item.localPath ? item.localPath.split('/').pop() || '' : ''
    if (!basename) {
      setContent(null); setLoading(false); return
    }
    fetch(`/papers/consolidated/${basename}`)
      .then(r => (r.ok ? r.text() : Promise.reject()))
      .then(t => { setContent(t); setLoading(false) })
      .catch(() => { setContent('Document unavailable locally.'); setLoading(false) })
  }, [item.id, item.localPath])

  return (
    <motion.div
      initial={{ x: '-100%', opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: '-100%', opacity: 0, transition: { duration: 0.3, ease: [0.4, 0, 0.2, 1] } }}
      transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
      className="fixed inset-0 z-[201] md:inset-y-0 md:left-0 md:right-auto md:w-[min(860px,100vw)] w-full flex flex-col border-r border-white/20 shadow-2xl overflow-hidden bg-black/92 backdrop-blur-xl backdrop-saturate-150"
    >
      {/* Top bar */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-white/15 shrink-0 bg-black/40">
        <div className="flex items-center gap-3">
          <MorphX onClick={onClose} />
          <span className="font-mono text-[10px] tracking-widest uppercase text-white/50">Close</span>
        </div>
        <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-white/35">
          Research Reader
        </span>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-6 md:px-10 bg-gradient-to-b from-white/[0.02] to-transparent">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-xl md:text-2xl font-black tracking-tighter text-white leading-tight mb-2">{item.title}</h2>
          <div className="flex gap-3 text-[10px] font-mono text-white/35 mb-3">
            <span>{item.source || 'Archive'}</span>
            <span>·</span><span>Relevance {item.importance}/10</span>
          </div>
          {item.cid && <p className="text-[9px] font-mono text-white/40 break-all mb-4">CID: {item.cid}</p>}
          {item.tags && Array.isArray(item.tags) && (item.tags as string[]).length > 0 && (
            <div className="flex flex-wrap gap-1 mb-5">
              {(item.tags as string[]).map(t => (
                <span key={t} className="px-2 py-0.5 text-[9px] font-mono text-white/50 bg-white/[0.05] border border-white/10">{t}</span>
              ))}
            </div>
          )}
          {item.summary && <p className="text-sm text-white/65 mb-6 italic leading-relaxed">{item.summary}</p>}

          <div className="border-t border-white/15 pt-6">
            {loading ? (
              <p className="text-xs text-white/40 font-mono">Loading document…</p>
            ) : !item.localPath ? (
              <div className="border border-white/15 bg-white/[0.02] p-4 font-mono text-[11px]">
                <div className="flex items-center gap-2 text-white/50 mb-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse" />
                  <span className="uppercase tracking-widest text-[9px]">IPFS Reference</span>
                </div>
                {item.cid ? (
                  <a
                    href={`https://ipfs.io/ipfs/${item.cid}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-cyan-400 hover:text-cyan-300 break-all leading-relaxed"
                  >
                    ipfs://{item.cid}
                  </a>
                ) : (
                  <p className="text-white/40 italic">No external hash on record.</p>
                )}
              </div>
            ) : (
              <article className="text-white/80 text-[14px] md:text-[15px] leading-relaxed space-y-4">
                <ReactMarkdown
                  components={{
                    h1: ({ children }) => <h1 className="text-xl md:text-2xl font-bold text-white tracking-tight mt-6 mb-3 pb-2 border-b border-white/10">{children}</h1>,
                    h2: ({ children }) => <h2 className="text-base md:text-lg font-semibold text-white/95 mt-7 mb-2.5">{children}</h2>,
                    h3: ({ children }) => <h3 className="text-sm md:text-base font-semibold text-cyan-300/90 mt-5 mb-2">{children}</h3>,
                    h4: ({ children }) => <h4 className="text-sm font-medium text-white/90 mt-4 mb-1.5">{children}</h4>,
                    p: ({ children }) => <p className="my-3 text-white/75 leading-relaxed">{children}</p>,
                    ul: ({ children }) => <ul className="list-disc pl-5 my-3 space-y-1.5 text-white/75">{children}</ul>,
                    ol: ({ children }) => <ol className="list-decimal pl-5 my-3 space-y-1.5 text-white/75">{children}</ol>,
                    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                    blockquote: ({ children }) => <blockquote className="border-l-2 border-cyan-400/60 bg-white/[0.03] pl-4 pr-3 py-2 my-4 text-white/65 italic">{children}</blockquote>,
                    strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
                    em: ({ children }) => <em className="italic text-white/85">{children}</em>,
                    hr: () => <hr className="border-white/10 my-6" />,
                    a: ({ href, children }) => (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:text-cyan-300 underline underline-offset-2">
                        {children}
                      </a>
                    ),
                    code: ({ className, children }) => {
                      const isBlock = Boolean(className?.includes('language-'));
                      return isBlock ? (
                        <code className="block font-mono text-xs text-emerald-300/90 whitespace-pre-wrap">{children}</code>
                      ) : (
                        <code className="font-mono text-[12px] text-cyan-200 bg-white/[0.07] px-1.5 py-0.5 rounded">{children}</code>
                      );
                    },
                    pre: ({ children }) => (
                      <pre className="my-4 p-4 rounded-lg bg-[#050505] border border-white/10 overflow-x-auto text-xs font-mono leading-relaxed">
                        {children}
                      </pre>
                    ),
                  }}
                >
                  {content || ''}
                </ReactMarkdown>
              </article>
            )}
          </div>

          {related.length > 0 && (
            <div className="mt-10 pt-5 border-t border-white/15">
              <h4 className="text-[10px] font-mono text-white/35 uppercase tracking-[0.3em] mb-3">Related Papers</h4>
              <div className="space-y-2">
                {related.slice(0, 4).map(r => (
                  <p key={r.id} className="px-3 py-2 bg-white/[0.03] border border-white/10 text-xs font-medium text-white/70 truncate">{r.title}</p>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  )
}

export default function Library({ onOpenPaper }: { onOpenPaper?: () => void }) {
  const [cat, setCat] = useState<string | null>(null)
  const [items, setItems] = useState<IndexedResearchItem[]>([])
  const [selected, setSelected] = useState<IndexedResearchItem | null>(null)
  const [related, setRelated] = useState<IndexedResearchItem[]>([])
  const [search, setSearch] = useState('')

  useEffect(() => {
    const onScroll = () => setSelected(null);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); setSelected(null); };
  }, [])

  // Lock body scroll when overlay is open (prevents horizontal snap scroll from triggering)
  useEffect(() => {
    if (selected) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [selected])

  useEffect(() => {
    async function init() { try { await initDB(); await buildFullIndex(RESEARCH_CATALOG); const all = await searchIndex(''); setItems(all) } catch { setItems(RESEARCH_CATALOG.map(i => ({ ...i, indexedAt: Date.now(), userTags: [], aiTags: [], semanticScore: i.importance/10, colorCode: 'white', contextLayers: i.context ? [i.context.field, i.context.domain, i.context.specificTopic] : [], searchableText: i.title + ' ' + i.summary }))) } }
    init()
  }, [])

  const categories = useMemo(() => {
    const cats = new Set(items.map(i => i.category || 'Uncategorized'))
    const order = ['Transformers/Architecture','AI/ML','Consciousness/Philosophy','Blockchain/Governance','Tokenomics','Security','Uncategorized']
    return Array.from(cats).sort((a,b) => order.indexOf(a as any) - order.indexOf(b as any))
  }, [items])

  const papersInCat = (c: string) => items.filter(i => (i.category || 'Uncategorized') === c)

  const openPaper = async (item: IndexedResearchItem) => {
    setSelected(item)
    onOpenPaper?.()
    try { const rel = await getRelated(item.id); setRelated(rel) } catch { setRelated([]) }
  }

  const closePaper = () => {
    setSelected(null)
    document.body.setAttribute('data-md-editor', 'false')
  }

  // Signal to App that md editor state changed (force-close nav + header on open, restore header on close)
  React.useEffect(() => {
    document.body.setAttribute('data-md-editor', selected ? 'true' : 'false')
  }, [selected])

  // Listen for nav-triggered paper opens (privacy / terms — accessible only via sidebar)
  React.useEffect(() => {
    const check = () => {
      const val = document.body.getAttribute('data-open-paper');
      if (!val) return;
      document.body.removeAttribute('data-open-paper');
      // Create a synthetic item for the sidebar-only docs
      const meta = val === 'privacy' ? 'Privacy Policy' : val === 'terms' ? 'Terms of Use' : '';
      const syntheticItem: IndexedResearchItem = {
        id: val,
        title: meta,
        localPath: val === 'privacy' ? '/home/adam/workspace/research/papers-consolidated/privacy.md' : '/home/adam/workspace/research/papers-consolidated/terms.md',
        source: 'Artifact Exchange',
        category: 'Legal',
        importance: 10,
        tags: ['legal'],
        summary: meta,
        date: new Date().toISOString().split('T')[0],
        relatedIds: [],
        indexedAt: Date.now(),
        userTags: [],
        aiTags: [],
        semanticScore: 1,
        colorCode: 'white',
        searchableText: meta,
      };
      openPaper(syntheticItem);
    };
    const timer = setInterval(check, 500);
    return () => clearInterval(timer);
  }, []);

  const filteredPapers = useMemo(() => {
    if (!cat) return []
    let list = papersInCat(cat)
    if (search.trim()) { const s = search.toLowerCase(); list = list.filter(i => `${i.title} ${i.tags?.join(' ')}`.toLowerCase().includes(s)) }
    return list
  }, [cat, items, search])

  return (
    <div className="min-h-[100dvh] bg-black text-white font-sans selection:bg-white selection:text-black">
      {/* Library header */}
      <header className="sticky top-0 z-30 bg-black border-b border-white/15 px-5 md:px-10 py-4">
        <div className="max-w-6xl mx-auto flex items-center gap-3 mb-3">
          <h1 className="text-sm font-black tracking-tighter uppercase text-white">Library</h1>
          <span className="font-mono text-[9px] text-white/30">/ file manager</span>
        </div>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Filter…" className="ml-auto w-36 md:w-48 bg-white/[0.04] border border-white/10 text-white/80 text-[10px] font-mono placeholder:text-white/25 px-3 py-1.5 focus:outline-none focus:border-white/30 shrink-0" />
      </header>

      <main className="max-w-6xl mx-auto px-5 md:px-10 py-6 pb-4">
        {/* Top-level: folder icons for categories */}
        {!cat && (
          <div>
            <p className="text-[10px] font-mono text-white/20 tracking-[0.3em] uppercase mb-6">Browse by category</p>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {categories.map(c => {
                const count = papersInCat(c).length
                const label = c === 'Transformers/Architecture' ? 'AI / Arch' : c === 'Consciousness/Philosophy' ? 'Consciousness' : c === 'Blockchain/Governance' ? 'Governance' : c === 'Security' ? 'Security' : c === 'AI/ML' ? 'AI / ML' : c === 'Tokenomics' ? 'Tokenomics' : 'Other'
                const color = CATEGORY_COLORS[c as ResearchCategory] || '#888'
                return (
                  <button key={c} onClick={() => { setCat(c); setSearch('') }} className="group text-left p-5  bg-white/[0.02] border border-white/[0.06] hover:border-white/25 hover:bg-white/[0.05] transition-all">
                    <FileIcon color={color} />
                    <h3 className="text-sm font-bold text-white/90 mt-3">{label}</h3>
                    <p className="text-[10px] font-mono text-white/30">{count} papers</p>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Second-level: card grid of papers in selected category */}
        {cat && (
          <div className="space-y-6">
            <button onClick={() => { setCat(null); setSearch('') }} className="text-[10px] font-mono text-white/40 hover:text-white/70 transition-colors">← Back to categories</button>
            <div className="flex items-center gap-3 mb-2">
              <h2 className="text-xl md:text-2xl font-black tracking-tighter text-white">{cat}</h2>
              <span className="font-mono text-[9px] text-white/30">{filteredPapers.length} papers</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredPapers.map(p => (
                <button key={p.id} onClick={() => openPaper(p)} className="text-left px-5 py-4  bg-white/[0.02] hover:bg-white/[0.05] border border-white/[0.06] hover:border-white/25 transition-all group">
                  <h3 className="text-sm font-semibold text-white/90 leading-snug group-hover:text-white transition-colors line-clamp-2">{p.title}</h3>
                  <div className="flex items-center gap-2 mt-2 text-[10px] font-mono text-white/30">
                    <span>{p.source || 'local'}</span>
                    <span>·</span><span>Imp {p.importance}/10</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {(p.tags || []).slice(0, 3).map(t => <span key={t} className="text-[8px] font-mono text-white/30 bg-white/[0.04] px-1.5 py-0.5  ">{t}</span>)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Slide overlay */}
      <AnimatePresence>
        {selected && <PaperOverlay item={selected} related={related} onClose={closePaper} />}
      </AnimatePresence>
    </div>
  )
}
