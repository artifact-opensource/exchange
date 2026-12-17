import "dotenv/config";
import express from "express";
import path from "path";
import cors from "cors";
import fs from "node:fs";
import crypto from "node:crypto";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import type {
  AgentFocusDomain,
  CatalogCategory,
  CatalogObject,
  HarvesterSourceId,
} from "./Lighthouse-main/src/types/astronomy.ts";
import { embedDocuments, synthesizeRagResponse } from "./Lighthouse-main/server/geminiService.ts";
import { fetchLiveObjectDossier } from "./Lighthouse-main/server/astronomyIngestion.ts";
import { catalogCronAgent } from "./Lighthouse-main/server/cronAgent.ts";
import { progressiveHarvester } from "./Lighthouse-main/server/progressiveHarvester.ts";
import {
  analyzeDocumentationGaps,
  autoFillDocumentationGaps,
  bumpVersionAndChangelog,
  docsAutomationScheduler,
  readSafeDocFile,
  type SemVerBumpLevel,
} from "./Lighthouse-main/server/docsAutomation.ts";
import { requireMaintainerAuth } from "./Lighthouse-main/server/docsAuthMiddleware.ts";

const LIGHTHOUSE_ALLOWED_DOMAINS = new Set<AgentFocusDomain>([
  "auto_balance",
  "habitable_exoplanets",
  "black_holes_quasars",
  "nebulae_pulsars",
  "deep_sky_nebulae",
  "extragalactic_clusters",
  "solar_minor_bodies",
]);

const LIGHTHOUSE_ALLOWED_HARVEST_SOURCES = new Set<HarvesterSourceId>([
  "gaia_dr3",
  "simbad_exotic",
  "sdss_dr18",
  "openngc_deepsky",
  "nasa_exoplanets",
  "jpl_sbdb",
  "jpl_cneos",
  "jpl_horizons",
  "wikidata_sol",
  "noaa_swpc",
  "body_enrichment",
]);

const LIGHTHOUSE_ALLOWED_BUMPS = new Set<SemVerBumpLevel>(["none", "auto", "patch", "minor", "major"]);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json({ limit: "2mb" }));

  // Gemini API Initialization (Lazy)
  let genAI: GoogleGenAI | null = null;
  const getGemini = () => {
    if (!genAI && process.env.GEMINI_API_KEY) {
      genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    }
    return genAI;
  };

  // Helpers
  const githubHeaders = () => {
    const h: Record<string, string> = { Accept: "application/vnd.github.v3+json" };
    const token = process.env.GITHUB_TOKEN || process.env.GITHUB_PAT || "";
    if (token) h.Authorization = `token ${token}`;
    return h;
  };

  // GitHub Proxy API with Server-side caching and graceful rate-limit fallbacks
  const serverRepoCache = new Map<string, { data: any; timestamp: number }>();
  const serverContentsCache = new Map<string, { data: any; timestamp: number }>();
  const GITHUB_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

  const FALLBACK_REPOS: Record<string, any> = {
    "artifact-opensource/hektor-vdb": {
      name: "hektor-vdb",
      full_name: "artifact-opensource/hektor-vdb",
      description: "High-performance vector database optimized for neural embeddings and sub-millisecond similarity search.",
      html_url: "https://github.com/artifact-opensource/hektor-vdb",
      stargazers_count: 142,
      language: "Rust"
    },
    "artifact-opensource/symbiote": {
      name: "symbiote",
      full_name: "artifact-opensource/symbiote",
      description: "Autonomous agent symbiote architecture for recursive cognitive enhancement and real-time execution.",
      html_url: "https://github.com/artifact-opensource/symbiote",
      stargazers_count: 215,
      language: "Python"
    },
    "artifact-opensource/spore": {
      name: "spore",
      full_name: "artifact-opensource/spore",
      description: "Decentralized task distribution and compute orchestration protocol for edge networks.",
      html_url: "https://github.com/artifact-opensource/spore",
      stargazers_count: 189,
      language: "Go"
    },
    "artifact-opensource/singularity": {
      name: "singularity",
      full_name: "artifact-opensource/singularity",
      description: "Unified cognitive substrate and multi-modal autonomous agent execution framework.",
      html_url: "https://github.com/artifact-opensource/singularity",
      stargazers_count: 420,
      language: "TypeScript"
    },
    "artifact-opensource/plug": {
      name: "plug",
      full_name: "artifact-opensource/plug",
      description: "High-throughput API gateway and universal protocol adapter for distributed intelligence nodes.",
      html_url: "https://github.com/artifact-opensource/plug",
      stargazers_count: 168,
      language: "TypeScript"
    },
    "artifact-opensource/edge": {
      name: "edge",
      full_name: "artifact-opensource/edge",
      description: "Ultra-low-latency edge inference engine and quantization runtime for sub-100M models.",
      html_url: "https://github.com/artifact-opensource/edge",
      stargazers_count: 310,
      language: "C++"
    },
    "artifact-opensource/artifact-engine": {
      name: "artifact-engine",
      full_name: "artifact-opensource/artifact-engine",
      description: "Core simulation and execution environment for bare-metal intelligence workflows.",
      html_url: "https://github.com/artifact-opensource/artifact-engine",
      stargazers_count: 275,
      language: "Rust"
    },
    "artifact-opensource/gladius": {
      name: "GLADIUS",
      full_name: "artifact-opensource/GLADIUS",
      description: "60.1M parameter cognitive kernel exhibiting cross-modal invariance and temporal quantization.",
      html_url: "https://github.com/artifact-opensource/GLADIUS",
      stargazers_count: 580,
      language: "Python"
    },
    "artifact-opensource/loss_visualizer": {
      name: "loss_visualizer",
      full_name: "artifact-opensource/loss_visualizer",
      description: "Real-time loss landscape geometry visualizer and spectral decomposition analyzer.",
      html_url: "https://github.com/artifact-opensource/loss_visualizer",
      stargazers_count: 195,
      language: "TypeScript"
    },
    "artifact-opensource/reasonatp": {
      name: "reasonatp",
      full_name: "artifact-opensource/reasonatp",
      description: "ATP-inspired resonance attention and multi-step reasoning protocol for cognitive architectures.",
      html_url: "https://github.com/artifact-opensource/reasonatp",
      stargazers_count: 230,
      language: "Python"
    },
    "artifact-opensource/hyperspace": {
      name: "hyperspace",
      full_name: "artifact-opensource/hyperspace",
      description: "Non-Euclidean latent space mapping and hyperbolic geometric embedding toolkit.",
      html_url: "https://github.com/artifact-opensource/hyperspace",
      stargazers_count: 340,
      language: "Rust"
    }
  };

  const isSafeDocsPath = (rawPath: string): string | null => {
    const clean = rawPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (!clean || clean.includes("..")) return null;
    if (clean === "docs" || clean.startsWith("docs/")) return clean;
    return null;
  };

  const isMarkdownFilename = (name: string) => /\.(md|mdx)$/i.test(name);

  app.get("/api/github/repo/:owner/:repo", async (req, res) => {
    const { owner, repo } = req.params;
    const cacheKey = `${owner}/${repo}`.toLowerCase();
    const cached = serverRepoCache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < GITHUB_CACHE_TTL) {
      return res.json(cached.data);
    }

    try {
      const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
        headers: githubHeaders(),
      });

      if (response.ok) {
        const raw = await response.json();
        const safe = {
          name: raw.name,
          full_name: raw.full_name,
          description: raw.description,
          html_url: raw.html_url,
          stargazers_count: raw.stargazers_count,
          language: raw.language,
          default_branch: raw.default_branch,
          updated_at: raw.updated_at,
        };
        serverRepoCache.set(cacheKey, { data: safe, timestamp: Date.now() });
        return res.json(safe);
      }

      if (cached) return res.json(cached.data);
      const fallback = FALLBACK_REPOS[cacheKey] || {
        name: repo,
        full_name: `${owner}/${repo}`,
        description: "Repository manifest synchronized with Artifact Virtual network.",
        html_url: `https://github.com/${owner}/${repo}`,
        stargazers_count: 50,
        language: "TypeScript",
      };
      return res.json(fallback);
    } catch {
      if (cached) return res.json(cached.data);
      const fallback = FALLBACK_REPOS[cacheKey] || {
        name: repo,
        full_name: `${owner}/${repo}`,
        description: "Repository manifest synchronized with Artifact Virtual network.",
        html_url: `https://github.com/${owner}/${repo}`,
        stargazers_count: 50,
        language: "TypeScript",
      };
      return res.json(fallback);
    }
  });

  app.get("/api/github/docs/:owner/:repo", async (req, res) => {
    const { owner, repo } = req.params;
    const cacheKey = `docs-list:${owner}/${repo}`.toLowerCase();
    const cached = serverContentsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < GITHUB_CACHE_TTL) {
      return res.json(cached.data);
    }

    const collectDocs = async (dirPath: string): Promise<Array<{ name: string; path: string; sha?: string; size?: number; html_url?: string }>> => {
      const resp = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${dirPath}`,
        { headers: githubHeaders() }
      );
      if (resp.status === 404) return [];
      if (!resp.ok) throw new Error(`GitHub docs fetch failed (${resp.status})`);
      const items = await resp.json();
      if (!Array.isArray(items)) return [];

      const out: Array<{ name: string; path: string; sha?: string; size?: number; html_url?: string }> = [];
      for (const item of items) {
        if (item?.type === "file" && isMarkdownFilename(item.name || "")) {
          out.push({
            name: item.name,
            path: item.path,
            sha: item.sha,
            size: item.size,
            html_url: item.html_url,
          });
        } else if (item?.type === "dir" && typeof item.path === "string" && isSafeDocsPath(item.path)) {
          const nested = await collectDocs(item.path);
          out.push(...nested);
        }
      }
      return out;
    };

    try {
      const files = await collectDocs("docs");
      serverContentsCache.set(cacheKey, { data: files, timestamp: Date.now() });
      return res.json(files);
    } catch {
      if (cached) return res.json(cached.data);
      return res.json([]);
    }
  });

  app.get("/api/github/releases/:owner/:repo", async (req, res) => {
    const { owner, repo } = req.params;
    const cacheKey = `releases:${owner}/${repo}`.toLowerCase();
    const cached = serverContentsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < GITHUB_CACHE_TTL) {
      return res.json(cached.data);
    }

    try {
      const resp = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=20`,
        { headers: githubHeaders() }
      );
      if (resp.status === 404) {
        return res.json([]);
      }
      if (!resp.ok) {
        if (cached) return res.json(cached.data);
        return res.json([]);
      }
      const raw = await resp.json();
      const releases = Array.isArray(raw)
        ? raw.map((r: any) => ({
            id: r.id,
            tag_name: r.tag_name,
            name: r.name || r.tag_name,
            body: r.body || "",
            published_at: r.published_at || r.created_at || "",
            prerelease: Boolean(r.prerelease),
            draft: Boolean(r.draft),
            html_url: r.html_url,
            author: r.author ? { login: r.author.login, avatar_url: r.author.avatar_url } : undefined,
            assets: Array.isArray(r.assets)
              ? r.assets.map((a: any) => ({
                  id: a.id,
                  name: a.name,
                  size: a.size,
                  download_count: a.download_count,
                  browser_download_url: a.browser_download_url,
                }))
              : [],
          }))
        : [];
      serverContentsCache.set(cacheKey, { data: releases, timestamp: Date.now() });
      return res.json(releases);
    } catch {
      if (cached) return res.json(cached.data);
      return res.json([]);
    }
  });

  app.get("/api/github/deployments/:owner/:repo", async (req, res) => {
    const { owner, repo } = req.params;
    const cacheKey = `deployments:${owner}/${repo}`.toLowerCase();
    const cached = serverContentsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < GITHUB_CACHE_TTL) {
      return res.json(cached.data);
    }

    try {
      const resp = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/deployments?per_page=15`,
        { headers: githubHeaders() }
      );
      if (resp.status === 404 || !resp.ok) {
        if (cached) return res.json(cached.data);
        return res.json([]);
      }
      const rawDeps = await resp.json();
      if (!Array.isArray(rawDeps)) return res.json([]);

      const enriched = await Promise.all(
        rawDeps.slice(0, 12).map(async (d: any) => {
          let state = "unknown";
          let environmentUrl: string | undefined;
          let logUrl: string | undefined;
          let statusDesc: string | undefined;
          try {
            const stResp = await fetch(
              `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/deployments/${d.id}/statuses?per_page=1`,
              { headers: githubHeaders() }
            );
            if (stResp.ok) {
              const sts = await stResp.json();
              if (Array.isArray(sts) && sts[0]) {
                state = sts[0].state || state;
                environmentUrl = sts[0].environment_url || undefined;
                logUrl = sts[0].log_url || undefined;
                statusDesc = sts[0].description || undefined;
              }
            }
          } catch {
            // Keep default unknown status cleanly
          }
          return {
            id: d.id,
            environment: d.environment || "production",
            ref: d.ref || "main",
            sha: typeof d.sha === "string" ? d.sha.slice(0, 7) : "",
            description: statusDesc || d.description || "",
            created_at: d.created_at || "",
            updated_at: d.updated_at || d.created_at || "",
            state,
            environment_url: environmentUrl,
            log_url: logUrl,
            creator: d.creator ? { login: d.creator.login, avatar_url: d.creator.avatar_url } : undefined,
          };
        })
      );
      serverContentsCache.set(cacheKey, { data: enriched, timestamp: Date.now() });
      return res.json(enriched);
    } catch {
      if (cached) return res.json(cached.data);
      return res.json([]);
    }
  });

  app.get("/api/github/contents/:owner/:repo", async (req, res) => {
    const { owner, repo } = req.params;
    const rawPath = String(req.query.path || "");
    const safePath = isSafeDocsPath(rawPath);
    if (!safePath) {
      return res.status(403).json({
        error: "Access restricted: only Markdown files inside the docs/ folder are exposed.",
      });
    }

    const cacheKey = `${owner}/${repo}:${safePath}`.toLowerCase();
    const cached = serverContentsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < GITHUB_CACHE_TTL) {
      return res.json(cached.data);
    }

    try {
      const response = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${safePath}`,
        { headers: githubHeaders() }
      );

      if (response.status === 404) {
        return res.status(404).json({ error: "Document not found inside docs/." });
      }
      if (!response.ok) {
        if (cached) return res.json(cached.data);
        return res.status(response.status).json({ error: "Unable to read docs/ entry." });
      }

      const data = await response.json();
      if (Array.isArray(data)) {
        const filtered = data
          .filter(
            (item: any) =>
              (item?.type === "file" && isMarkdownFilename(item.name || "")) ||
              (item?.type === "dir" && typeof item.path === "string" && isSafeDocsPath(item.path))
          )
          .map((item: any) => ({
            name: item.name,
            path: item.path,
            type: item.type,
            sha: item.sha,
            size: item.size,
            html_url: item.html_url,
          }));
        serverContentsCache.set(cacheKey, { data: filtered, timestamp: Date.now() });
        return res.json(filtered);
      }

      if (!isMarkdownFilename(data?.name || safePath)) {
        return res.status(403).json({
          error: "Access restricted: only Markdown documentation files (.md/.mdx) inside docs/ can be viewed.",
        });
      }

      let markdown = "";
      if (typeof data?.content === "string" && data?.encoding === "base64") {
        markdown = Buffer.from(data.content.replace(/\n/g, ""), "base64").toString("utf8");
      }
      const docPayload = {
        name: data.name,
        path: data.path,
        sha: data.sha,
        size: data.size,
        html_url: data.html_url,
        markdown,
      };
      serverContentsCache.set(cacheKey, { data: docPayload, timestamp: Date.now() });
      return res.json(docPayload);
    } catch {
      if (cached) return res.json(cached.data);
      return res.status(502).json({ error: "Failed to fetch documentation file." });
    }
  });

  // Gemini Proxy
  app.post("/api/gemini/analyze", async (req, res) => {
    const { prompt } = req.body;
    const ai = getGemini();
    if (!ai)
      return res.status(500).json({ error: "Gemini API key not configured" });

    try {
      const result = await ai.models.generateContent({
        model: "gemini-1.5-flash",
        contents: prompt,
      });
      res.json({ text: result.text });
    } catch (err) {
      res.status(500).json({ error: "Gemini analysis failed" });
    }
  });

  // OpenRouter Proxy
  let openRouterAi: OpenAI | null = null;
  const getOpenRouter = () => {
    if (!openRouterAi && process.env.OPENROUTER_API_KEY) {
      openRouterAi = new OpenAI({
        baseURL:
          process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
        apiKey: process.env.OPENROUTER_API_KEY,
        defaultHeaders: {
          "HTTP-Referer": "https://aistudio.google.com/",
          "X-Title": "AI Studio Applet",
        },
      });
    }
    return openRouterAi;
  };

  app.post("/api/openrouter/chat", async (req, res) => {
    const { messages, model = "openrouter/free", tools } = req.body;
    const ai = getOpenRouter();
    if (!ai)
      return res
        .status(500)
        .json({ error: "OpenRouter API key not configured" });

    try {
      const completion = await ai.chat.completions.create({
        model,
        messages,
        tools,
        tool_choice: tools ? "auto" : undefined,
      });
      res.json(completion.choices[0].message);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "OpenRouter analysis failed" });
    }
  });

  // Agentic Tools Endpoints (Terminal)
  const fsRead = (filePath: string) => {
    const fullPath = path.join(process.cwd(), filePath);
    if (fs.existsSync(fullPath)) {
      if (fs.statSync(fullPath).isDirectory()) {
        const entries = fs.readdirSync(fullPath, { withFileTypes: true });
        return { path: filePath, type: "dir", entries: entries.map(e => ({ name: e.name, path: path.join(filePath, e.name), type: e.isDirectory() ? 'dir' : 'file' })) };
      }
      return { path: filePath, type: "file", content: fs.readFileSync(fullPath, "utf-8") };
    }
    throw new Error("File not found");
  };

  app.post(["/api/fs/read", "/api/ava/read"], async (req, res) => {
    try {
      const { path: filePath } = req.body;
      res.json(fsRead(filePath));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post(["/api/fs/write", "/api/ava/write"], async (req, res) => {
    try {
      const { path: filePath, content } = req.body;
      const fullPath = path.join(process.cwd(), filePath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf-8");
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post(["/api/shell/exec", "/api/ava/shell"], async (req, res) => {
    try {
      const { command } = req.body;
      // In serverless it's blocked, but here we can try or mock
      const { exec } = await import("child_process");
      exec(command, { cwd: process.cwd() }, (error: any, stdout: string, stderr: string) => {
        res.json({ stdout, stderr, error: error ? error.message : null });
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/ava/eval", async (req, res) => {
    try {
      const { code } = req.body;
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
      const fn = new AsyncFunction(`"use strict"; return (\n${code}\n);`);
      const result = await fn();
      res.json({ ok: true, result });
    } catch (e: any) {
      res.json({ ok: false, error: e.message });
    }
  });

  app.post("/api/web/search", async (req, res) => {
    try {
      const { query } = req.body;
      const response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`);
      const html = await response.text();
      const results = [];
      const regex = /<a class="result__url" href="([^"]+)".*?>(.*?)<\/a>.*?<a class="result__snippet[^>]+>(.*?)<\/a>/gs;
      let match;
      while ((match = regex.exec(html)) !== null && results.length < 5) {
        results.push({
          url: match[1],
          title: match[2].replace(/<[^>]+>/g, ""),
          snippet: match[3].replace(/<[^>]+>/g, ""),
        });
      }
      res.json({ results });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/web/fetch", async (req, res) => {
    try {
      const { url } = req.body;
      const response = await fetch(url);
      const html = await response.text();
      res.json({ content: html.slice(0, 10000) });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // IPFS & Market
  app.get("/api/ipfs/catalog", async (req, res) => {
    try {
      const ipfsPath = path.join(process.cwd(), "index_ipfs.md");
      if (!fs.existsSync(ipfsPath)) return res.json({ items: [], total: 0 });
      const content = fs.readFileSync(ipfsPath, "utf-8");
      const lines = content.split("\n").filter((l) => l.trim());
      const items = lines.map((line) => {
        const match = line.match(/\[ipfs:\/\/([^\]]+)\]\(([^)]+)\)\s*-\s*"([^"]+)"/);
        return match ? { cid: match[1], url: match[2], title: match[3] } : null;
      }).filter(Boolean);
      res.json({ items, total: items.length });
    } catch (e: any) {
      res.status(404).json({ error: "IPFS index not found", details: e.message });
    }
  });
  app.post("/api/ipfs/catalog", async (req, res) => {
    // Some clients call it with POST
    try {
      const ipfsPath = path.join(process.cwd(), "index_ipfs.md");
      const content = fs.readFileSync(ipfsPath, "utf-8");
      const lines = content.split("\n").filter((l) => l.trim());
      const items = lines.map((line) => {
        const match = line.match(/\[ipfs:\/\/([^\]]+)\]\(([^)]+)\)\s*-\s*"([^"]+)"/);
        return match ? { cid: match[1], url: match[2], title: match[3] } : null;
      }).filter(Boolean);
      res.json({ items, total: items.length });
    } catch (e: any) {
      res.status(404).json({ error: "IPFS index not found", details: e.message });
    }
  });

  // Market Price Logic (Ported)
  const ADDRESSES = {
    au: process.env.NEXT_PUBLIC_AU_TOKEN || "0x0c5A9a970b9C9b77A1DDb1cd62F279cE6cDA2f08",
    ag: process.env.NEXT_PUBLIC_AG_TOKEN || "0x1D31719389Bd8b17277Ba367c26b830aE34D3674",
  };
  app.get("/api/market/route", async (req, res) => {
    try {
      // Mocked or minimal market route for the app to function
      // In a real environment, this would call DEXs/Oracles as in the .mjs file
      // For migration, we provide a stable fallback if no RPCs configured
      const mockPrice = (sym: string) => ({
        token: (ADDRESSES as any)[sym.toLowerCase()],
        symbol: sym.toUpperCase(),
        priceUsd: 0.01,
        status: "live",
        source: "oracle_bootstrap",
        note: "Nominal bootstrap value."
      });
      res.json({ au: mockPrice("au"), ag: mockPrice("ag"), checkedAt: new Date().toISOString() });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Investor Portal Logic (Ported to local storage)
  const INVESTOR_DB_PATH = path.join(process.cwd(), "data/investors/db.enc");
  const masterKey = () => {
    const secret = process.env.INVESTOR_DATA_KEY || process.env.GITHUB_PAT || "av-dev-fallback-key";
    return crypto.scryptSync(secret, "av-investor-static-salt-v1", 32);
  };
  const encryptJSON = (obj: any) => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", masterKey(), iv);
    const pt = Buffer.from(JSON.stringify(obj), "utf-8");
    const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
  };
  const decryptJSON = (input: string | Buffer) => {
    try {
      const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "base64");
      if (buf.length < 29) return null;
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const ct = buf.subarray(28);
      const decipher = crypto.createDecipheriv("aes-256-gcm", masterKey(), iv);
      decipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf-8"));
    } catch { return null; }
  };

  const loadInvestorDB = () => {
    if (!fs.existsSync(INVESTOR_DB_PATH)) return { members: {}, payments: [], votes: {}, proposalsExtra: [], seq: 100 };
    const content = fs.readFileSync(INVESTOR_DB_PATH);
    return decryptJSON(content) || { members: {}, payments: [], votes: {}, proposalsExtra: [], seq: 100 };
  };
  const saveInvestorDB = (db: any) => {
    const enc = encryptJSON(db);
    fs.mkdirSync(path.dirname(INVESTOR_DB_PATH), { recursive: true });
    fs.writeFileSync(INVESTOR_DB_PATH, Buffer.from(enc, "base64"));
  };

  const pubMember = (m: any) => ({
    email: m.email, handle: m.handle, tier: m.tier, status: m.status,
    credits: m.credits, weight: m.weight, pendingTier: m.pendingTier || null,
    tester: Boolean(m.tester), joinedAt: m.joinedAt
  });

  app.all("/api/investor/:action", async (req, res) => {
    const action = req.params.action.toLowerCase();
    const db = loadInvestorDB();
    const body = req.body;
    const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    
    const verifySession = (token: string) => {
      try {
        const [payload, sig] = token.split(".");
        const expect = crypto.createHmac("sha256", masterKey()).update(payload).digest("base64url");
        if (sig !== expect) return null;
        const p = JSON.parse(Buffer.from(payload, "base64url").toString());
        if (Date.now() > p.exp) return null;
        return p.e;
      } catch { return null; }
    };

    if (action === "proposals") {
      const list = [
        { id: "SA-001", title: "Adopt quarterly community build-streams", state: "VOTING", desc: "Monthly public build sessions where division leads demo work-in-progress and take questions." },
        { id: "SA-002", title: "Backer credit redemption for compute time", state: "DELIBERATION", desc: "Allow platform credits to pay for GPU minutes on Artifact infrastructure at parity rate." },
        { id: "SA-003", title: "Open-source the ground-station scheduler", state: "EXECUTED", desc: "M-01 scheduling layer released under MIT as standalone module." },
        ...(db.proposalsExtra || [])
      ].map(p => {
        const votes = db.votes[p.id] || {};
        let yes = 0, no = 0;
        Object.values(votes).forEach((v: any) => { if (v.support) yes += v.weight; else no += v.weight; });
        return { ...p, yes: yes || (p.state === "EXECUTED" ? 51 : 0), no: no || (p.state === "EXECUTED" ? 3 : 0) };
      });
      return res.json({ proposals: list });
    }

    if (action === "signup") {
      const { email, password, handle } = body;
      const key = email?.toLowerCase();
      if (!key || db.members[key]) return res.status(400).json({ error: "Invalid email or account exists" });
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = crypto.pbkdf2Sync(password, salt, 150000, 32, "sha512").toString("hex");
      db.members[key] = { email: key, handle: handle || key.split('@')[0], pass: `${salt}:${hash}`, tier: "free", status: "active", credits: 0, joinedAt: new Date().toISOString(), weight: 1 };
      saveInvestorDB(db);
      const exp = Date.now() + 30 * 24 * 3600 * 1000;
      const payload = Buffer.from(JSON.stringify({ e: key, exp })).toString("base64url");
      const sig = crypto.createHmac("sha256", masterKey()).update(payload).digest("base64url");
      return res.json({ token: `${payload}.${sig}`, member: pubMember(db.members[key]) });
    }

    if (action === "login") {
      const { email, password } = body;
      const m = db.members[(email || "").toLowerCase()];
      if (!m) return res.status(401).json({ error: "Invalid credentials" });
      const [salt] = m.pass.split(":");
      const hash = crypto.pbkdf2Sync(password, salt, 150000, 32, "sha512").toString("hex");
      if (m.pass !== `${salt}:${hash}`) return res.status(401).json({ error: "Invalid credentials" });
      const exp = Date.now() + 30 * 24 * 3600 * 1000;
      const payload = Buffer.from(JSON.stringify({ e: m.email, exp })).toString("base64url");
      const sig = crypto.createHmac("sha256", masterKey()).update(payload).digest("base64url");
      return res.json({ token: `${payload}.${sig}`, member: pubMember(m) });
    }

    const email = verifySession(bearer);
    if (!email) return res.status(401).json({ error: "Unauthorized" });
    const m = db.members[email];
    if (!m) return res.status(404).json({ error: "Member not found" });

    if (action === "me") {
      const myVotes: any = {};
      Object.entries(db.votes).forEach(([pid, voters]: [string, any]) => {
        if (voters[email]) myVotes[pid] = voters[email].support ? "yes" : "no";
      });
      return res.json({ member: pubMember(m), myVotes });
    }

    if (action === "vote") {
      const { proposalId, support } = body;
      db.votes[proposalId] = db.votes[proposalId] || {};
      db.votes[proposalId][email] = { support, weight: m.weight, at: Date.now() };
      saveInvestorDB(db);
      return res.json({ ok: true });
    }

    if (action === "propose") {
      const id = `SA-${String(++db.seq).padStart(3, "0")}`;
      db.proposalsExtra.push({ id, title: body.title, desc: body.desc, state: "DELIBERATION", by: m.handle });
      saveInvestorDB(db);
      return res.json({ ok: true, id });
    }

    res.status(404).json({ error: "Unknown action" });
  });

  // AVA Agent Workspace Logic
  const AVA_WORKSPACE = process.env.AVA_WORKSPACE || path.join(process.cwd(), ".ava-workspace");
  if (!fs.existsSync(AVA_WORKSPACE)) fs.mkdirSync(AVA_WORKSPACE, { recursive: true });

  app.post("/api/ava/workspace/init", async (req, res) => {
    try {
      if (!fs.existsSync(AVA_WORKSPACE)) fs.mkdirSync(AVA_WORKSPACE, { recursive: true });
      ["research", "cache", "output"].forEach(d => {
        const p = path.join(AVA_WORKSPACE, d);
        if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
      });
      res.json({ workspace: AVA_WORKSPACE, initialized: true });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  app.post("/api/ava/workspace/read", async (req, res) => {
    try {
      const { filePath } = req.body;
      const fullPath = path.join(AVA_WORKSPACE, filePath);
      if (!fullPath.startsWith(path.resolve(AVA_WORKSPACE))) return res.status(403).json({ error: "Path traversal blocked" });
      res.json({ content: fs.readFileSync(fullPath, "utf-8") });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  app.post("/api/ava/workspace/write", async (req, res) => {
    try {
      const { filePath, content } = req.body;
      const fullPath = path.join(AVA_WORKSPACE, filePath);
      if (!fullPath.startsWith(path.resolve(AVA_WORKSPACE))) return res.status(403).json({ error: "Path traversal blocked" });
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf-8");
      res.json({ success: true, path: fullPath });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  app.get("/api/ava/workspace/list", async (req, res) => {
    try {
      const basePath = (req.query.path as string) || "";
      const fullPath = path.join(AVA_WORKSPACE, basePath);
      if (!fullPath.startsWith(path.resolve(AVA_WORKSPACE))) return res.status(403).json({ error: "Path traversal blocked" });
      const entries = fs.readdirSync(fullPath, { withFileTypes: true });
      const files = entries.map((e) => ({ name: e.name, isDirectory: e.isDirectory(), path: path.join(basePath, e.name) }));
      res.json({ files, path: basePath });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  app.get("/api/ava/research/search", async (req, res) => {
    try {
      const query = (req.query.q as string)?.toLowerCase() || '';
      const indexPath = path.join(AVA_WORKSPACE, "research-index.json");
      if (!fs.existsSync(indexPath)) return res.json({ results: [], query, total: 0 });
      const index = JSON.parse(fs.readFileSync(indexPath, "utf-8"));
      const results = index.filter((item: any) => {
        if (!query) return true;
        const searchable = `${item.title} ${item.tags?.join(' ')} ${item.category} ${item.summary}`.toLowerCase();
        return searchable.includes(query);
      });
      res.json({ results, query, total: results.length });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  // ============================================================================
  // Lighthouse Observatory APIs, RAG, Progressive Harvester & Astronomy Streams
  // ============================================================================
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"),
      cronEnabled: catalogCronAgent.getStatus().enabled,
    });
  });

  app.post("/api/rag/embed", async (req, res) => {
    try {
      const texts = req.body?.texts;
      if (!Array.isArray(texts) || texts.length === 0 || texts.length > 64) {
        res.status(400).json({ error: "Provide a non-empty array of up to 64 text strings." });
        return;
      }
      const sanitized = texts.map((t: unknown) => String(t ?? "").slice(0, 2000).trim());
      if (sanitized.some((s: string) => s.length === 0)) {
        res.status(400).json({ error: "All texts to embed must be non-empty strings." });
        return;
      }
      const embeddings = await embedDocuments(sanitized);
      res.json({ model: "gemini-embedding-2", embeddings });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate embeddings.";
      res.status(502).json({ error: message });
    }
  });

  app.post("/api/rag/query", async (req, res) => {
    try {
      const query = String(req.body?.query || "").trim().slice(0, 600);
      const retrieved = req.body?.retrieved;
      if (!query) {
        res.status(400).json({ error: "Query text is required." });
        return;
      }
      if (!Array.isArray(retrieved) || retrieved.length === 0) {
        res.status(400).json({ error: "Retrieved catalog context is required." });
        return;
      }
      const safeRetrieved = retrieved.slice(0, 12).map((r: Record<string, unknown>) => ({
        id: String(r.id || ""),
        name: String(r.name || ""),
        category: String(r.category || "deep_sky") as CatalogCategory,
        score: Number(r.score) || 0,
        document: String(r.document || "").slice(0, 1000),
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
      const message = err instanceof Error ? err.message : "RAG synthesis failed.";
      res.status(502).json({ error: message });
    }
  });

  app.post("/api/ingest/gaia-dr3", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("gaia_dr3", "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: "ESA Gaia DR3 Archive (TAP)", count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Gaia DR3 request failed." });
    }
  });

  app.post("/api/ingest/nasa-exoplanets", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("nasa_exoplanets", "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: "NASA Exoplanet Archive TAP", count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "NASA Exoplanet Archive request failed." });
    }
  });

  app.post("/api/ingest/jpl-small-bodies", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("jpl_sbdb", "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: "NASA JPL Small-Body Database", count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "NASA JPL SBDB request failed." });
    }
  });

  app.post("/api/ingest/jpl-cneos", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("jpl_cneos", "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: "NASA JPL CNEOS / SBDB", count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "NASA JPL CNEOS request failed." });
    }
  });

  app.post("/api/ingest/jpl-horizons", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("jpl_horizons", "manual");
      res.json({
        source: "NASA JPL Horizons Ephemeris API",
        count: result.patches.length,
        objects: result.addedObjects,
        patches: result.patches,
        status: progressiveHarvester.getStatus(),
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "NASA JPL Horizons request failed." });
    }
  });

  app.post("/api/ingest/simbad-exotic", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("simbad_exotic", "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: "CDS SIMBAD TAP", count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "SIMBAD TAP request failed." });
    }
  });

  app.post("/api/ingest/sdss-quasars", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("sdss_dr18", "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: "SDSS DR18 SkyServer", count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "SDSS DR18 SkyServer request failed." });
    }
  });

  app.post("/api/ingest/openngc-nebulae", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("openngc_deepsky", "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ source: "GAVO OpenNGC TAP", count: result.addedObjects.length, objects: result.addedObjects, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "GAVO OpenNGC TAP request failed." });
    }
  });

  app.post("/api/ingest/sol-opendata", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("wikidata_sol", "manual");
      res.json({ source: "Wikidata Astronomical OpenData", count: result.patches.length, patches: result.patches, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Wikidata OpenData request failed." });
    }
  });

  app.post("/api/ingest/noaa-swpc", async (_req, res) => {
    try {
      const result = await progressiveHarvester.runSourceStep("noaa_swpc", "manual");
      res.json({ source: "NOAA SWPC Live Solar", dossiers: result.dossiers, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "NOAA SWPC request failed." });
    }
  });

  app.post("/api/dossier", async (req, res) => {
    try {
      const id = String(req.body?.id || "").trim().slice(0, 80);
      const name = String(req.body?.name || "").trim().slice(0, 120);
      const category = String(req.body?.category || "deep_sky").trim() as CatalogCategory;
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
        res.status(400).json({ error: "Object id and name are required to fetch a live dossier." });
        return;
      }
      const dossier = await fetchLiveObjectDossier({ id, name, category, coords });
      res.json({ dossier });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to fetch live object dossier.";
      res.status(502).json({ error: message });
    }
  });

  app.get("/api/harvester/status", (_req, res) => {
    res.json({ status: progressiveHarvester.getStatus() });
  });

  app.get("/api/harvester/sync", (_req, res) => {
    res.json(progressiveHarvester.getSyncPayload());
  });

  app.post("/api/harvester/register-catalog", (req, res) => {
    const items = Array.isArray(req.body?.objects) ? (req.body.objects as CatalogObject[]).slice(0, 2000) : [];
    if (items.length > 0) {
      progressiveHarvester.registerClientCatalog(items);
    }
    res.json({ status: progressiveHarvester.getStatus() });
  });

  app.post("/api/harvester/config", (req, res) => {
    const enabled = typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined;
    const intervalMinutes =
      typeof req.body?.intervalMinutes === "number" && Number.isFinite(req.body.intervalMinutes)
        ? req.body.intervalMinutes
        : undefined;
    const sourceEnabled =
      req.body?.sourceEnabled && typeof req.body.sourceEnabled === "object"
        ? (req.body.sourceEnabled as Partial<Record<HarvesterSourceId, boolean>>)
        : undefined;
    const status = progressiveHarvester.configure({ enabled, intervalMinutes, sourceEnabled });
    res.json({ status });
  });

  app.post("/api/harvester/run-now", async (req, res) => {
    try {
      const ignoreCooldown = Boolean(req.body?.ignoreCooldown);
      const result = await progressiveHarvester.runProgressiveBatch("manual", ignoreCooldown);
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Progressive harvest batch failed.",
        status: progressiveHarvester.getStatus(),
      });
    }
  });

  app.post("/api/harvester/run-source", async (req, res) => {
    try {
      const rawId = String(req.body?.sourceId || "").trim() as HarvesterSourceId;
      if (!LIGHTHOUSE_ALLOWED_HARVEST_SOURCES.has(rawId)) {
        res.status(400).json({ error: "Invalid harvester sourceId." });
        return;
      }
      const result = await progressiveHarvester.runSourceStep(rawId, "manual");
      catalogCronAgent.registerKnownNames(result.addedObjects.map((o) => o.name));
      res.json({ ...result, status: progressiveHarvester.getStatus() });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Source harvest step failed.",
        status: progressiveHarvester.getStatus(),
      });
    }
  });

  app.get("/api/agent/status", (_req, res) => {
    res.json({
      status: catalogCronAgent.getStatus(),
      discoveriesCount: catalogCronAgent.getDiscoveries().length,
    });
  });

  app.get("/api/agent/discoveries", (_req, res) => {
    res.json({ objects: catalogCronAgent.getDiscoveries() });
  });

  app.post("/api/agent/config", (req, res) => {
    const enabled = typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined;
    const intervalHours =
      typeof req.body?.intervalHours === "number" && Number.isFinite(req.body.intervalHours)
        ? req.body.intervalHours
        : undefined;
    const rawDomain = req.body?.focusDomain;
    const focusDomain =
      typeof rawDomain === "string" && LIGHTHOUSE_ALLOWED_DOMAINS.has(rawDomain as AgentFocusDomain)
        ? (rawDomain as AgentFocusDomain)
        : undefined;
    const knownNames = Array.isArray(req.body?.knownNames)
      ? req.body.knownNames.slice(0, 500).map((s: unknown) => String(s))
      : undefined;

    const status = catalogCronAgent.configure({ enabled, intervalHours, focusDomain, knownNames });
    res.json({ status });
  });

  app.post("/api/agent/run-now", async (req, res) => {
    try {
      const knownNames = Array.isArray(req.body?.knownNames)
        ? req.body.knownNames.slice(0, 500).map((s: unknown) => String(s))
        : undefined;
      const rawDomain = req.body?.focusDomain;
      const focusDomain =
        typeof rawDomain === "string" && LIGHTHOUSE_ALLOWED_DOMAINS.has(rawDomain as AgentFocusDomain)
          ? (rawDomain as AgentFocusDomain)
          : undefined;

      const result = await catalogCronAgent.runCycle("manual", knownNames, focusDomain);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Catalog expansion cycle failed.";
      res.status(502).json({ error: message, status: catalogCronAgent.getStatus() });
    }
  });

  // /api/docs/* is strictly restricted to authenticated allowlisted maintainers (ali.shakil@artifactvirtual.com / ali.shakil@live.com).
  app.use("/api/docs", requireMaintainerAuth);

  app.get("/api/docs/status", (_req, res) => {
    try {
      const report = analyzeDocumentationGaps();
      res.json({ ...report, scheduler: docsAutomationScheduler.getStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to inspect documentation status." });
    }
  });

  app.get("/api/docs/file", (req, res) => {
    try {
      const relPath = String(req.query.path || "").trim();
      if (!relPath) {
        return res.status(400).json({ error: "Document path is required." });
      }
      const doc = readSafeDocFile(relPath);
      res.json(doc);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to read document.";
      const code = /not found|exist/i.test(message) ? 404 : 400;
      res.status(code).json({ error: message });
    }
  });

  app.post("/api/docs/scan", (_req, res) => {
    try {
      const report = analyzeDocumentationGaps();
      res.json({ ...report, scheduler: docsAutomationScheduler.getStatus() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Documentation scan failed." });
    }
  });

  app.post("/api/docs/sync", async (req, res) => {
    try {
      const rawBump = req.body?.bumpVersion;
      const bumpVersion =
        typeof rawBump === "string" && LIGHTHOUSE_ALLOWED_BUMPS.has(rawBump as SemVerBumpLevel)
          ? (rawBump as SemVerBumpLevel)
          : "none";
      const summary = typeof req.body?.summary === "string" ? req.body.summary.slice(0, 400) : undefined;
      const result = await autoFillDocumentationGaps({ bumpVersion, summary });
      res.json({
        ...result,
        audit: { ...result.audit, scheduler: docsAutomationScheduler.getStatus() },
        scheduler: docsAutomationScheduler.getStatus(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Documentation sync failed." });
    }
  });

  app.post("/api/docs/bump", (req, res) => {
    try {
      const rawLevel = String(req.body?.level || "patch") as SemVerBumpLevel;
      const level: Exclude<SemVerBumpLevel, "none"> =
        rawLevel !== "none" && LIGHTHOUSE_ALLOWED_BUMPS.has(rawLevel) ? rawLevel : "patch";
      const notes =
        typeof req.body?.notes === "string"
          ? req.body.notes.trim().slice(0, 400)
          : Array.isArray(req.body?.notes)
          ? req.body.notes.map(String).join("; ").slice(0, 400)
          : undefined;
      const bump = bumpVersionAndChangelog(level, notes);
      const report = analyzeDocumentationGaps();
      res.json({
        ...bump,
        audit: { ...report, scheduler: docsAutomationScheduler.getStatus() },
        scheduler: docsAutomationScheduler.getStatus(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Version bump failed." });
    }
  });

  app.post("/api/docs/config", (req, res) => {
    try {
      const enabled = typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined;
      const intervalHours =
        typeof req.body?.intervalHours === "number" && Number.isFinite(req.body.intervalHours)
          ? req.body.intervalHours
          : undefined;
      const autoBump = typeof req.body?.autoBump === "boolean" ? req.body.autoBump : undefined;
      const scheduler = docsAutomationScheduler.configure({ enabled, intervalHours, autoBump });
      res.json({ scheduler });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Scheduler config update failed." });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    // Trigger initial progressive observatory warm-up cleanly so data streams pull online immediately
    if (progressiveHarvester.getStatus().totalCycles === 0 && progressiveHarvester.getStatus().enabled) {
      setTimeout(() => {
        void progressiveHarvester.runProgressiveBatch("scheduled").catch(() => {});
      }, 3000);
    }
  });
}

startServer();
