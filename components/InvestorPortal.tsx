import React, { useState, useEffect, useMemo } from 'react';
import { useAccount, useWriteContract, useSendTransaction, useSwitchChain, useBalance } from 'wagmi';
import { base } from 'wagmi/chains';
import { useWeb3Modal } from '@web3modal/wagmi/react';
import { parseEther, formatEther, formatUnits } from 'viem';
import { Wallet, AlertTriangle, CheckCircle2, ExternalLink, Copy, Check, ArrowRight } from 'lucide-react';
import {
  TIERS, TierId, METRICS, Banded, Band, DOC_LIBRARY, KANBAN,
  PAYMENT, fmtMetric,
} from '../lib/investor-data';

/**
 * INVESTOR PORTAL — the richest surface in the Artifact network.
 * Hash-routed (#/investors). Three membership universes, each with its own
 * atmosphere: OPERATOR (public steel), BACKER (foundry amber), PILLAR (command blue).
 */

const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
const TREASURY = PAYMENT.crypto.evmAddress as `0x${string}`;
const ERC20_ABI = [
  {
    name: 'transfer', type: 'function', stateMutability: 'nonpayable',
    inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }],
    outputs: [{ type: 'bool' }],
  },
] as const;

// ---------- api client ----------
const api = async (action: string, body?: any, token?: string | null) => {
  const r = await fetch(`/api/investor/${action}`, {
    method: action === 'proposals' ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: action === 'proposals' ? undefined : JSON.stringify(body || {}),
  });
  return r.json();
};

interface Member { email: string; handle: string; tier: TierId; credits: number; weight: number; pendingTier?: string | null; tester?: boolean }
interface Proposal { id: string; title: string; desc: string; state: string; yes: number; no: number; closes?: string }

/** Containment: a render fault shows a fault card — never a blank tree. */
export class PortalBoundary extends React.Component<{ children: React.ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { err: String((e as Error)?.message || e) }; }
  render() {
    if (this.state.err) {
      return (
        <div className="min-h-screen bg-[#030303] text-neutral-300 font-mono flex flex-col items-center justify-center gap-4 p-8 text-center">
          <div className="text-[10px] tracking-[0.35em] text-red-400">PORTAL FAULT // CONTAINED</div>
          <div className="text-xs text-neutral-500 max-w-md break-words">{this.state.err}</div>
          <button
            onClick={() => { this.setState({ err: null }); location.reload(); }}
            className="border border-white/25 px-6 py-3 text-[11px] tracking-[0.25em] hover:bg-white hover:text-black transition-colors"
          >
            RELOAD PORTAL
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function InvestorPortalApp() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('av_inv_token'));
  const [member, setMember] = useState<Member | null>(null);
  const [myVotes, setMyVotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  // index.html locks body overflow for the horizontal snap experience —
  // restore scrolling while the portal is mounted.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'auto';
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    api('me', {}, token)
      .then((d) => { if (d.member) { setMember(d.member); setMyVotes(d.myVotes || {}); } else { localStorage.removeItem('av_inv_token'); setToken(null); } })
      .finally(() => setLoading(false));
  }, []);

  const onAuthed = (tok: string, m: Member) => {
    localStorage.setItem('av_inv_token', tok);
    setToken(tok); setMember(m);
  };
  const signOut = () => { localStorage.removeItem('av_inv_token'); setToken(null); setMember(null); };

  const tier: TierId = member?.tier ?? 'free';
  const pending = member?.pendingTier ?? null;

  return (
    <div className="min-h-[100dvh] bg-[#030303] text-white relative overflow-x-hidden">
      <Atmosphere tier={member ? tier : 'free'} />

      {/* top bar */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-[#030303]/85 border-b border-white/10">
        <div className="max-w-6xl mx-auto px-5 h-14 flex items-center justify-between">
          <a href="#/" onClick={() => { window.location.hash = ''; window.location.reload(); }} className="flex items-center gap-3 group">
            <img src="/brand/av-logo-white.png" alt="AV" draggable={false} className="h-4 w-auto select-none" />
            <span className="font-mono text-[11px] tracking-[0.35em] text-white/50 group-hover:text-white transition-colors uppercase">← Artifact Virtual</span>
          </a>
          <span className="font-mono text-[11px] tracking-[0.35em] uppercase" style={{ color: TIERS[tier].accent }}>
            {TIERS[tier].name} {pending && <span className="text-white/30">· {pending.toUpperCase()} PENDING</span>}
          </span>
          {member && (
            <button onClick={signOut} className="font-mono text-[10px] tracking-widest text-white/40 hover:text-white transition-colors uppercase">Sign out</button>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 py-8 relative z-10">
        {loading ? (
          <div className="h-[60vh] flex items-center justify-center font-mono text-xs text-white/30 tracking-[0.3em] animate-pulse">ESTABLISHING SECURE SESSION…</div>
        ) : !member ? (
          <AuthView onAuthed={onAuthed} />
        ) : (
          <Dashboard member={member} myVotes={myVotes} token={token!} refresh={() => api('me', {}, token!).then((d) => d.member && setMember(d.member))} />
        )}
      </main>

      <footer className="border-t border-white/5 mt-16 py-6 text-center font-mono text-[9px] tracking-[0.3em] text-white/20 uppercase">
        Artifact Virtual (SMC-Private) Ltd · SECP #0325693 · Islamabad · Figures shown within conservative percentile bands
      </footer>
    </div>
  );
}

/* ================= ATMOSPHERE (per-tier background life) ================= */

function Atmosphere({ tier }: { tier: TierId }) {
  const accent = TIERS[tier].accent;
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden>
      <style>{`
        @keyframes av-orb { 0%{transform:translate(0,0) scale(1)} 33%{transform:translate(40px,-60px) scale(1.15)} 66%{transform:translate(-30px,40px) scale(0.95)} 100%{transform:translate(0,0) scale(1)} }
        @keyframes av-grid { from{background-position:0 0} to{background-position:80px 80px} }
      `}</style>
      {[0, 1, 2].map((i) => (
        <div key={i} className="absolute rounded-full blur-[110px] opacity-25"
          style={{
            width: 420 + i * 130, height: 420 + i * 130,
            left: `${[ -8, 55, 25 ][i]}%`, top: `${[ -12, 30, 62 ][i]}%`,
            background: i === 1 ? accent : '#38bdf8',
            animation: `av-orb ${22 + i * 9}s ease-in-out infinite`,
          }}
        />
      ))}
    </div>
  );
}

/* ================= AUTH ================= */

function AuthView({ onAuthed }: { onAuthed: (t: string, m: Member) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [handle, setHandle] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr(''); setBusy(true);
    try {
      const d = await api(mode, mode === 'signup' ? { email, password, handle } : { email, password });
      if (d.error) setErr(d.error);
      else onAuthed(d.token, d.member);
    } catch { setErr('network error'); }
    setBusy(false);
  };

  return (
    <div className="max-w-md mx-auto pt-10 pb-4">
      <p className="font-mono text-[9px] tracking-[0.45em] text-white/30 uppercase mb-2">Access_Node // Membership</p>
      <h1 className="text-3xl md:text-4xl font-black tracking-tighter uppercase mb-2">INVESTOR_RELATIONS</h1>
      <p className="text-sm text-white/45 leading-relaxed mb-6">
        One account across every membership universe. Start free — upgrade when you want deeper access.
        Backers put $200 in and get it back as platform credits.
      </p>

      <div className="border border-white/10 bg-black/40 backdrop-blur-sm p-5 md:p-6 space-y-4">
        <div className="flex border border-white/10 overflow-hidden font-mono text-[11px] tracking-widest">
          {(['signup', 'login'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)}
              className={`flex-1 py-3 transition-colors ${mode === m ? 'bg-white text-black font-bold' : 'text-white/50 hover:text-white'}`}>
              {m === 'signup' ? 'CREATE ACCOUNT' : 'SIGN IN'}
            </button>
          ))}
        </div>

        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email" type="email" autoComplete="email"
          className="w-full h-12 px-4 border border-white/10 bg-white/[0.04] text-base placeholder-white/25 focus:outline-none focus:border-emerald-400/60 transition-colors" />
        {mode === 'signup' && (
          <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="display handle" autoComplete="username"
            className="w-full h-12 px-4 border border-white/10 bg-white/[0.04] text-base placeholder-white/25 focus:outline-none focus:border-emerald-400/60 transition-colors" />
        )}
        <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password (8+ chars)" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} onKeyDown={(e) => e.key === 'Enter' && submit()}
          className="w-full h-12 px-4 border border-white/10 bg-white/[0.04] text-base placeholder-white/25 focus:outline-none focus:border-emerald-400/60 transition-colors" />
        {err && <p className="text-xs font-mono text-red-400">{err}</p>}
        <button onClick={submit} disabled={busy}
          className="w-full h-12 bg-white hover:bg-white/85 disabled:opacity-40 text-black font-mono text-xs tracking-[0.3em] font-bold transition-colors">
          {busy ? 'WORKING…' : mode === 'signup' ? 'INITIALIZE ACCOUNT' : 'ENTER'}
        </button>
        <p className="text-[10px] font-mono text-white/25 leading-relaxed">
          Passwords are PBKDF2-hashed · member records AES-256-GCM encrypted at rest · sessions HMAC-signed.
        </p>
      </div>

      <TierCards current={null} onSelect={(t) => { if (t !== 'free') setErr(`Create/sign-in to your account first, then pay from your dashboard.`); }} />
    </div>
  );
}

/* ================= TIER CARDS ================= */

function TierCards({ current, onSelect }: { current: TierId | null; onSelect: (t: TierId) => void }) {
  return (
    <div className="grid md:grid-cols-3 gap-4 mt-8">
      {(Object.keys(TIERS) as TierId[]).map((id) => {
        const t = TIERS[id];
        const isCurrent = current === id;
        return (
          <div key={id}
            className="border p-5 flex flex-col gap-3 backdrop-blur-sm transition-all hover:-translate-y-0.5"
            style={{
              borderColor: isCurrent ? t.accent : `${t.accent}33`,
              background: `linear-gradient(160deg, ${t.accent}0d, transparent 60%), rgba(0,0,0,0.45)`,
              boxShadow: isCurrent ? `0 0 40px ${t.accent}22` : undefined,
            }}>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-xs tracking-[0.3em]" style={{ color: t.accent }}>{t.name}</span>
              <span className="text-right">
                <span className="text-xl font-black">${t.priceUSD}</span>
                <span className="block text-[9px] font-mono text-white/30 uppercase">{t.cadence}</span>
              </span>
            </div>
            <p className="text-xs text-white/55 italic">{t.tagline}</p>
            <ul className="space-y-1.5 flex-1">
              {t.benefits.slice(0, 5).map((b) => (
                <li key={b} className="text-[11px] text-white/60 leading-snug pl-3 relative before:content-['▸'] before:absolute before:left-0" style={{ color: undefined }}>{b}</li>
              ))}
            </ul>
            {isCurrent ? (
              <div className="text-center font-mono text-[10px] tracking-widest py-2 border" style={{ borderColor: `${t.accent}44`, color: t.accent }}>CURRENT LEVEL</div>
            ) : (
              <button onClick={() => onSelect(id)}
                className="py-2 font-mono text-[10px] tracking-[0.25em] font-bold transition-colors"
                style={{ backgroundColor: `${t.accent}1a`, color: t.accent, border: `1px solid ${t.accent}44` }}>
                {id === 'free' ? 'SWITCH TO FREE' : `UPGRADE — $${t.priceUSD}`}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ================= DASHBOARD ================= */

function Dashboard({ member, myVotes, token, refresh }: { member: Member; myVotes: Record<string, string>; token: string; refresh: () => void }) {
  const [payTier, setPayTier] = useState<TierId | null>(null);
  const tier = member.tier;

  return (
    <div className="space-y-8">
      {/* identity strip */}
      <div className="border p-6 backdrop-blur-sm"
        style={{ borderColor: `${TIERS[tier].accent}33`, background: `linear-gradient(150deg, ${TIERS[tier].accent}12, rgba(0,0,0,0.4))` }}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.3em] text-white/40 uppercase">OPERATOR CONSOLE</p>
            <h1 className="text-2xl font-black tracking-tight mt-1">{member.handle}<span className="text-white/30 ml-3 font-mono text-xs align-middle">/{TIERS[tier].name}</span></h1>
          </div>
          <div className="flex gap-6 font-mono text-right">
            <div><p className="text-[9px] tracking-[0.25em] text-white/30 uppercase">Credits</p><p className="text-xl font-black" style={{ color: TIERS[tier].accent }}>{member.credits}</p></div>
            <div><p className="text-[9px] tracking-[0.25em] text-white/30 uppercase">Vote Weight</p><p className="text-xl font-black">×{member.weight}</p></div>
            <div><p className="text-[9px] tracking-[0.25em] text-white/30 uppercase">Access</p><p className="text-xl font-black capitalize">{member.pendingTier ? `${member.tier}→${member.pendingTier}` : tier}</p></div>
          </div>
        </div>
        {member.pendingTier && (
          <p className="mt-4 font-mono text-[11px] text-amber-300/80">⏳ {member.pendingTier.toUpperCase()} payment under verification — unlocks automatically.</p>
        )}
      </div>

      {member.tester && (
        <section>
          <SectionTitle>TESTER — TIER OVERRIDE</SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            {(['free', 'backer', 'pillar'] as TierId[]).map((t) => (
              <button key={t} onClick={() => api('switch_tier', { tier: t }, token).then((d) => d.member && refresh())}
                className={`py-3 font-mono text-[10px] tracking-[0.25em] uppercase border transition-colors ${tier === t ? 'bg-white text-black font-bold border-white' : 'text-white/60 border-white/15 hover:border-white/40 hover:text-white'}`}>
                {TIERS[t].name}
              </button>
            ))}
          </div>
        </section>
      )}

      {!member.pendingTier && tier !== 'pillar' && (
        <section>
          <SectionTitle>MEMBERSHIP</SectionTitle>
          <TierCards current={tier} onSelect={(t) => t !== 'free' && setPayTier(t)} />
        </section>
      )}

      {tier === 'free' && <FreeRoom />}
      {tier === 'backer' && <BackerRoom member={member} myVotes={myVotes} token={token} />}
      {tier === 'pillar' && <PillarRoom member={member} myVotes={myVotes} token={token} />}

      {payTier && (
        <PaymentModal tier={payTier} token={token} onClose={() => setPayTier(null)} onSubmitted={refresh} />
      )}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="font-mono text-[11px] tracking-[0.35em] text-white/40 uppercase mb-4">{children}</h2>;
}

/* ================= ROOMS ================= */

function FreeRoom() {
  const band: Band = 'P50';
  return (
    <div className="space-y-8">
      <section>
        <SectionTitle>PUBLIC TELEMETRY</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {['projects_active', 'markets_served'].map((k) => (
            <MetricCard key={k} m={METRICS[k]} band={band} locked={false} />
          ))}
          {['arr_target_y1', 'raise_seed'].map((k) => (
            <MetricCard key={k} m={METRICS[k]} band={band} locked />
          ))}
        </div>
      </section>

      <section>
        <SectionTitle>WIP PROJECTS — PUBLIC PREVIEW</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {KANBAN.map((col) => (
            <div key={col.column} className="border border-white/10 bg-white/[0.02] p-3">
              <p className="font-mono text-[9px] tracking-[0.25em] text-white/30 mb-2">{col.column} ({col.items.length})</p>
              {col.items.map((it) => (
                <div key={it} className="font-mono text-[10px] text-white/45 py-1 truncate blur-[3px] hover:blur-none transition-all cursor-default" title="Upgrade to see full boards">{it}</div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle>DOCUMENT LIBRARY</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {Object.entries(DOC_LIBRARY).map(([key, d]) => {
            const open = CONTENT_MAP_FREE.has(key);
            return (
              <div key={key} className={`border px-3 py-2.5 ${open ? 'border-white/15 bg-white/[0.03]' : 'border-white/5'}`}>
                <p className="font-mono text-[10px] tracking-widest text-white/70">{d.title}</p>
                <p className="text-[10px] text-white/30 mt-0.5">{open ? d.summary : '🔒 Pillar access'}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

const CONTENT_MAP_FREE = new Set(['business-profile', 'products-catalog', 'services-catalog']);

function MetricCard({ m, band, locked }: { m: Banded; band: Band; locked: boolean }) {
  return (
    <div className="border border-white/10 bg-white/[0.03] p-4">
      <p className="font-mono text-[9px] tracking-[0.2em] text-white/35 uppercase">{m.label}</p>
      <p className={`text-2xl font-black mt-1 ${locked ? 'blur-[5px] select-none' : ''}`} style={{ color: locked ? undefined : '#ffffff' }}>
        {fmtMetric(m, band)}
      </p>
      {locked && <p className="font-mono text-[9px] text-white/25 mt-1">🔒 PILLAR</p>}
      {m.note && !locked && <p className="text-[9px] text-white/25 mt-1">{m.note}</p>}
    </div>
  );
}

function BackerRoom({ member, myVotes, token }: { member: Member; myVotes: Record<string, string>; token: string }) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const load = () => api('proposals').then((d: any) => setProposals(Array.isArray(d?.proposals) ? d.proposals : Array.isArray(d) ? d : []));
  useEffect(() => { load(); }, []);

  const vote = async (proposalId: string, support: boolean) => {
    await api('vote', { proposalId, support }, token);
    load();
  };
  const propose = async () => {
    if (newTitle.trim().length < 8) return;
    await api('propose', { title: newTitle, desc: newDesc }, token);
    setNewTitle(''); setNewDesc(''); load();
  };

  return (
    <div className="space-y-8">
      <section>
        <SectionTitle>CREDITS LEDGER</SectionTitle>
        <div className="border p-5" style={{ borderColor: '#fbbf2433', background: '#fbbf240a' }}>
          <div className="flex items-end justify-between">
            <div><p className="font-mono text-[9px] tracking-[0.25em] text-white/35 uppercase">Platform credits</p>
              <p className="text-4xl font-black text-amber-300">{member.credits}</p></div>
            <p className="text-[10px] text-white/35 max-w-[280px] leading-relaxed">Redeemable against Artifact products, services & compute. Spend requests flow through your account manager.</p>
          </div>
        </div>
      </section>

      <section>
        <SectionTitle>PROJECT KANBANS — LIVE BOARDS</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {KANBAN.map((col) => (
            <div key={col.column} className="border border-amber-300/15 bg-amber-300/[0.03] p-3">
              <p className="font-mono text-[9px] tracking-[0.25em] text-amber-200/60 mb-2">{col.column} ({col.items.length})</p>
              {col.items.map((it) => (
                <div key={it} className="bg-black/40 border border-white/5 px-3 py-2 mb-1.5 font-mono text-[10px] text-white/70 hover:border-amber-300/30 transition-colors">{it}</div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle>SOVEREIGN PROPOSALS — TRAINING WHEELS FOR THE TREASURY</SectionTitle>
        <div className="space-y-2">
          {proposals.map((p) => {
            const mine = myVotes[p.id];
            const total = p.yes + p.no;
            const pctYes = total ? Math.round((p.yes / total) * 100) : 0;
            return (
              <div key={p.id} className="border border-white/10 bg-white/[0.02] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-white/30">{p.id} · {p.state}{p.closes ? ` · ${p.closes}` : ''}</span>
                  {mine ? (
                    <span className="font-mono text-[9px] text-white/30">YOU VOTED {mine.toUpperCase()}</span>
                  ) : p.state === 'VOTING' && (
                    <div className="flex gap-2">
                      <button onClick={() => vote(p.id, true)} className="px-3 py-1.5 border font-mono text-[10px] bg-emerald-400/15 text-emerald-300 border border-emerald-400/30 hover:bg-emerald-400/25">YAY</button>
                      <button onClick={() => vote(p.id, false)} className="px-3 py-1.5 border font-mono text-[10px] bg-red-400/10 text-red-300 border border-red-400/30 hover:bg-red-400/20">NAY</button>
                    </div>
                  )}
                </div>
                <h4 className="text-sm font-semibold mt-1.5">{p.title}</h4>
                <p className="text-xs text-white/45 mt-0.5">{p.desc}</p>
                {total > 0 && (
                  <div className="mt-2 h-1.5 bg-red-400/20 overflow-hidden">
                    <div className="h-full bg-emerald-400/70" style={{ width: `${pctYes}%` }} />
                  </div>
                )}
                <p className="font-mono text-[9px] text-white/25 mt-1">{p.yes} yay · {p.no} nay{total > 0 ? ` · ${pctYes}% support` : ''}</p>
              </div>
            );
          })}
        </div>
        <div className="border border-white/10 p-4 mt-3 space-y-2">
          <p className="font-mono text-[10px] tracking-widest text-white/40">FILE A NEW PROPOSAL</p>
          <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Proposal title"
            className="w-full h-10 px-3 border border-white/10 bg-white/5 text-sm placeholder-white/25 focus:outline-none focus:border-amber-300/50" />
          <textarea value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="What & why (optional detail)" rows={2}
            className="w-full px-3 py-2 border border-white/10 bg-white/5 text-sm placeholder-white/25 focus:outline-none focus:border-amber-300/50" />
          <button onClick={propose} className="px-4 py-2 bg-amber-300/15 text-amber-200 border border-amber-300/30 font-mono text-[10px] tracking-widest hover:bg-amber-300/25">SUBMIT FOR DELIBERATION</button>
        </div>
      </section>
    </div>
  );
}

function PillarRoom({ member, myVotes, token }: { member: Member; myVotes: Record<string, string>; token: string }) {
  const [band, setBand] = useState<Band>('P50');
  return (
    <div className="space-y-8">
      <section>
        <div className="flex items-center justify-between mb-4">
          <SectionTitle>LIVE LEDGER &amp; FINANCIAL MODEL — BANDED</SectionTitle>
          <div className="flex border border-sky-300/30 overflow-hidden font-mono text-[9px] tracking-widest">
            {(['P6', 'P50', 'P75'] as Band[]).map((b) => (
              <button key={b} onClick={() => setBand(b)}
                className={`px-3 py-1.5 transition-colors ${band === b ? 'bg-white text-black font-bold' : 'text-white/50 hover:text-white'}`}>
                {b === 'P6' ? 'CONSERVATIVE' : b === 'P50' ? 'EXPECTED' : 'UPSIDE'}
              </button>
            ))}
          </div>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.entries(METRICS).map(([k, m]) => <MetricCard key={k} m={m} band={band} locked={false} />)}
        </div>
        <p className="font-mono text-[9px] text-white/25 mt-2">All figures percentile-banded per disclosure policy. Bands editable in lib/investor-data.ts by IR.</p>
      </section>

      <section>
        <SectionTitle>DOCUMENT VAULT — FULL ACCESS</SectionTitle>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {Object.entries(DOC_LIBRARY).map(([key, d]) => (
            <div key={key} className="border border-sky-300/20 bg-sky-300/[0.03] px-3 py-3 hover:border-sky-300/50 transition-colors cursor-pointer group">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[10px] tracking-widest text-sky-100/90 group-hover:text-sky-50">{d.title}</p>
                <span className="text-sky-300/60 text-xs">↗</span>
              </div>
              <p className="text-[10px] text-white/35 mt-1">{d.summary}</p>
            </div>
          ))}
        </div>
      </section>

      <BackerRoom member={member} myVotes={myVotes} token={token} />
    </div>
  );
}

/* ================= PAYMENT MODAL ================= */

function PaymentModal({ tier, token, onClose, onSubmitted }: { tier: TierId; token: string; onClose: () => void; onSubmitted: () => void }) {
  const t = TIERS[tier as 'backer' | 'pillar'];
  const { address, isConnected, chain } = useAccount();
  const { open: openConnectModal } = useWeb3Modal();
  const { switchChainAsync, isPending: isSwitching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();

  // Live on-chain balances on Base
  const { data: ethBalance, refetch: refetchEth } = useBalance({
    address,
    chainId: base.id,
  });
  const { data: usdcBalance, refetch: refetchUsdc } = useBalance({
    address,
    token: USDC_BASE,
    chainId: base.id,
  });

  const [method, setMethod] = useState<'crypto' | 'iban'>('crypto');
  const [tokenChoice, setTokenChoice] = useState<'USDC' | 'ETH'>('USDC');
  const [reference, setReference] = useState('');
  const [msg, setMsg] = useState('');
  const [txHash, setTxHash] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [statusStage, setStatusStage] = useState<'idle' | 'switching' | 'signing' | 'broadcasting' | 'done'>('idle');

  // Estimates: USDC is exact $; ETH estimated at ~$2,500/ETH
  const usdcPrice = BigInt(Math.round(t.priceUSD * 1_000_000)); // USDC 6dp
  const estimatedEth = (t.priceUSD / 2500).toFixed(4); // e.g. 0.0800 ETH for $200
  const [ethAmountInput, setEthAmountInput] = useState(estimatedEth);

  const isWrongChain = isConnected && chain?.id !== base.id;

  const ensureBaseChain = async (): Promise<boolean> => {
    if (!isConnected) {
      openConnectModal();
      return false;
    }
    if (chain?.id !== base.id) {
      try {
        setStatusStage('switching');
        setMsg('Requesting network switch to Base Mainnet (8453)…');
        await switchChainAsync({ chainId: base.id });
        return true;
      } catch (err: any) {
        setMsg(err?.shortMessage || err?.message || 'Please switch network to Base in your wallet.');
        setStatusStage('idle');
        return false;
      }
    }
    return true;
  };

  const handlePayCrypto = async () => {
    setMsg('');
    const onBase = await ensureBaseChain();
    if (!onBase) return;

    try {
      setStatusStage('signing');
      let hash = '';

      if (tokenChoice === 'USDC') {
        setMsg(`Requesting approval to transfer ${t.priceUSD} USDC to Treasury on Base…`);
        hash = await writeContractAsync({
          chainId: base.id,
          address: USDC_BASE,
          abi: ERC20_ABI,
          functionName: 'transfer',
          args: [TREASURY, usdcPrice],
        } as any);
      } else {
        const valWei = parseEther(ethAmountInput || estimatedEth);
        setMsg(`Requesting confirmation to send ${ethAmountInput} ETH to Treasury on Base…`);
        hash = await sendTransactionAsync({
          chainId: base.id,
          to: TREASURY,
          value: valWei,
        });
      }

      setStatusStage('broadcasting');
      setTxHash(hash);
      setReference(hash);
      setMsg(`Transaction broadcast: ${hash.slice(0, 10)}…${hash.slice(-8)}. Submitting claim…`);

      // Auto-submit claim with transaction hash
      await submitClaim(hash);
      setStatusStage('done');
      refetchEth();
      refetchUsdc();
    } catch (err: any) {
      setStatusStage('idle');
      const errStr = String(err?.shortMessage || err?.message || err || '');
      if (errStr.includes('User rejected') || errStr.includes('denied') || errStr.includes('rejected')) {
        setMsg('Transaction signature was cancelled in your wallet.');
      } else if (errStr.includes('insufficient funds') || errStr.includes('exceeds balance')) {
        setMsg(`Insufficient ${tokenChoice} or ETH gas balance on Base Mainnet to complete this transaction.`);
      } else {
        setMsg(err?.shortMessage || err?.message || 'Transaction could not be completed on-chain. Please verify wallet state.');
      }
    }
  };

  const submitClaim = async (ref?: string) => {
    const claimRef = ref ?? reference;
    if (!claimRef.trim()) return;
    const d = await api('claim_payment', {
      tier,
      method: claimRef.startsWith('0x') ? 'crypto' : method,
      reference: claimRef,
    }, token);

    if (d.ok) {
      setMsg(`✓ ${d.message}`);
      setTimeout(onSubmitted, 2000);
    } else {
      setMsg(d.error || 'Submission could not be recorded.');
    }
  };

  const copyTxHash = () => {
    if (txHash) {
      navigator.clipboard.writeText(txHash);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto" onClick={onClose}>
      <div className="w-full max-w-xl border border-white/15 bg-[#050510] p-6 sm:p-7 space-y-5 my-8 shadow-2xl relative" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              <h3 className="text-xl font-black uppercase tracking-tight text-white">UPGRADE — {t.name}</h3>
            </div>
            <p className="font-mono text-[10px] text-white/50 uppercase tracking-widest mt-0.5">
              {t.cadence} · ${t.priceUSD} USD equivalent · Base Settlement
            </p>
          </div>
          <button onClick={onClose} className="text-white/40 hover:text-white text-2xl leading-none px-2 py-1">×</button>
        </div>

        {/* Method switcher */}
        <div className="flex border border-white/10 overflow-hidden font-mono text-[10px] tracking-widest">
          {(['crypto', 'iban'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMethod(m)}
              className={`flex-1 py-2.5 transition-colors ${method === m ? 'bg-white text-black font-bold' : 'text-white/50 hover:text-white'}`}
            >
              {m === 'crypto' ? '⚡ NATIVE WEB3 (BASE)' : '🏦 WIRE / IBAN'}
            </button>
          ))}
        </div>

        {method === 'crypto' ? (
          <div className="space-y-4">
            {/* Treasury info box */}
            <div className="border border-sky-400/20 bg-sky-400/[0.04] p-4 space-y-2 font-mono text-[11px]">
              <div className="flex justify-between items-center text-white/50">
                <span>SETTLEMENT:</span>
                <span className="text-emerald-400 font-bold uppercase tracking-wider">Base Mainnet (8453)</span>
              </div>
              <div className="flex justify-between items-center text-white/50">
                <span>TREASURY ENS:</span>
                <span className="text-sky-200 font-bold">{PAYMENT.crypto.ensBase}</span>
              </div>
              <div className="flex flex-col text-white/50 pt-1">
                <span>RECIPIENT ADDRESS:</span>
                <span className="select-all text-sky-200 break-all text-[10px] font-bold mt-0.5">{TREASURY}</span>
              </div>
            </div>

            {/* Network check banner */}
            {isWrongChain && (
              <div className="border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-amber-300 font-mono text-[10px]">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>Wallet is on {chain?.name || `Chain ID ${chain?.id}`}. Base Mainnet (8453) is required.</span>
                </div>
                <button
                  onClick={() => switchChainAsync({ chainId: base.id })}
                  disabled={isSwitching}
                  className="w-full sm:w-auto px-4 py-2 bg-amber-400 hover:bg-amber-300 text-black font-mono text-[10px] font-bold tracking-widest shrink-0 transition-colors"
                >
                  {isSwitching ? 'SWITCHING…' : 'SWITCH TO BASE'}
                </button>
              </div>
            )}

            {/* Connection Status & Wallet Action */}
            {!isConnected ? (
              <div className="border border-white/10 bg-white/[0.02] p-5 text-center space-y-3">
                <p className="font-mono text-[11px] text-white/70">
                  Connect your Web3 wallet (MetaMask, Coinbase, Phantom, WalletConnect) to proceed with on-chain checkout.
                </p>
                <button
                  onClick={() => openConnectModal()}
                  className="w-full py-3 bg-white hover:bg-neutral-200 text-black font-mono text-[11px] font-bold tracking-[0.25em] transition-colors flex items-center justify-center gap-2"
                >
                  <Wallet className="w-4 h-4" />
                  <span>CONNECT WALLET</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Token Choice Selector */}
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-white/40">Select Asset:</span>
                  <div className="flex border border-white/15 rounded overflow-hidden font-mono text-[10px]">
                    <button
                      onClick={() => setTokenChoice('USDC')}
                      className={`px-3 py-1.5 transition-colors ${tokenChoice === 'USDC' ? 'bg-sky-400 text-black font-bold' : 'text-white/60 hover:text-white'}`}
                    >
                      USDC (Base)
                    </button>
                    <button
                      onClick={() => setTokenChoice('ETH')}
                      className={`px-3 py-1.5 transition-colors ${tokenChoice === 'ETH' ? 'bg-sky-400 text-black font-bold' : 'text-white/60 hover:text-white'}`}
                    >
                      ETH (Base)
                    </button>
                  </div>
                </div>

                {/* Live balance indicator */}
                <div className="flex justify-between items-center font-mono text-[10px] text-white/40 bg-white/[0.02] px-3 py-2 border border-white/5">
                  <div className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                    <span className="text-white/70">Connected: {address?.slice(0, 6)}…{address?.slice(-4)}</span>
                  </div>
                  <div>
                    {tokenChoice === 'USDC' ? (
                      <span>Balance: {usdcBalance ? `${Number(formatUnits(usdcBalance.value, usdcBalance.decimals)).toFixed(2)} USDC` : 'Loading…'}</span>
                    ) : (
                      <span>Balance: {ethBalance ? `${Number(formatEther(ethBalance.value)).toFixed(4)} ETH` : 'Loading…'}</span>
                    )}
                  </div>
                </div>

                {/* Amount input if ETH */}
                {tokenChoice === 'ETH' && (
                  <div className="space-y-1 font-mono text-[10px]">
                    <div className="flex justify-between text-white/40">
                      <span>ETH AMOUNT (Spot ~$2,500/ETH):</span>
                      <button
                        type="button"
                        onClick={() => setEthAmountInput(estimatedEth)}
                        className="text-sky-300 hover:underline"
                      >
                        Reset to default ({estimatedEth} ETH)
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        value={ethAmountInput}
                        onChange={(e) => setEthAmountInput(e.target.value)}
                        className="w-full h-10 px-3 border border-white/15 bg-white/[0.04] text-white font-mono text-xs focus:outline-none focus:border-sky-400"
                        placeholder="0.08"
                      />
                      <span className="absolute right-3 top-2.5 text-white/40 text-xs">ETH</span>
                    </div>
                  </div>
                )}

                {/* Primary Action Button */}
                <button
                  onClick={handlePayCrypto}
                  disabled={statusStage === 'signing' || statusStage === 'broadcasting'}
                  className="w-full h-12 bg-white hover:bg-neutral-200 disabled:opacity-50 text-black font-mono text-[11px] font-bold tracking-[0.25em] transition-all flex items-center justify-center gap-2"
                >
                  {statusStage === 'signing' ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-black animate-ping" />
                      <span>SIGN IN WALLET…</span>
                    </>
                  ) : statusStage === 'broadcasting' ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-black animate-pulse" />
                      <span>CONFIRMING ON BASE…</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {tokenChoice === 'USDC'
                          ? `ONE-CLICK PAY $${t.priceUSD} USDC (BASE)`
                          : `ONE-CLICK PAY ${ethAmountInput} ETH (BASE)`}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Broadcast receipt card */}
            {txHash && (
              <div className="border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2 font-mono text-[11px]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>ON-CHAIN TRANSACTION BROADCAST</span>
                  </div>
                  <button
                    onClick={copyTxHash}
                    className="flex items-center gap-1 text-[10px] text-white/60 hover:text-white border border-white/10 px-2 py-0.5 rounded"
                  >
                    {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'COPIED' : 'COPY'}</span>
                  </button>
                </div>
                <p className="break-all text-white/70 text-[10px] font-mono select-all bg-black/40 p-2 border border-white/5">
                  {txHash}
                </p>
                <div className="flex items-center gap-4 pt-1">
                  <a
                    href={`https://basescan.org/tx/${txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sky-300 underline hover:text-sky-200 text-[10px]"
                  >
                    <span>VIEW ON BASESCAN</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <span className="text-white/30 text-[10px]">·</span>
                  <span className="text-emerald-300/80 text-[10px]">Claim submitted for verification</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="border border-amber-300/25 bg-amber-300/[0.05] p-4 space-y-2 font-mono text-[11px]">
            <p className="text-white/50">IBAN: <span className="select-all text-amber-200">{PAYMENT.iban.iban}</span></p>
            <p className="text-white/50">AMOUNT: <span className="text-amber-200">${t.priceUSD}</span> · memo: your email handle</p>
            <p className="text-white/30 text-[10px]">{PAYMENT.iban.note}</p>
          </div>
        )}

        {/* Verification reference input (manual fallback or auto-filled) */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <label className="font-mono text-[10px] tracking-widest text-white/40 uppercase">
            Verification Reference (Tx Hash / Wire Ref)
          </label>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="0x… or wire confirmation code"
            className="w-full h-11 px-4 border border-white/10 bg-white/5 text-sm font-mono placeholder-white/25 focus:outline-none focus:border-sky-300/50"
          />
          <button
            onClick={() => submitClaim()}
            disabled={!reference.trim() || statusStage === 'signing' || statusStage === 'broadcasting'}
            className="w-full h-11 border border-emerald-400/40 bg-emerald-400/15 text-emerald-200 font-mono text-[11px] tracking-[0.2em] hover:bg-emerald-400/25 disabled:opacity-40 transition-colors"
          >
            SUBMIT FOR VERIFICATION
          </button>
          {msg && (
            <p className={`text-xs font-mono text-center pt-1 ${msg.startsWith('✓') ? 'text-emerald-400' : 'text-amber-300'}`}>
              {msg}
            </p>
          )}
          <p className="text-[9px] font-mono text-white/30 text-center leading-relaxed">
            Verification is human-reviewed (anti-fraud) — typically &lt;24h. Your dashboard unlocks automatically on approval.
          </p>
        </div>

        {/* Investor Docs Link cleanly integrated */}
        <div className="pt-2 text-center border-t border-white/5">
          <a
            href="https://artifactvirtual.gitbook.io/home"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-emerald-400/80 hover:text-emerald-300 font-mono text-[10px] tracking-widest transition-colors uppercase"
          >
            <span>Read Investor Documentation</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
}

