import {
  GitHubRepo,
  GitHubDocEntry,
  GitHubDocFile,
  GitHubRelease,
  GitHubDeployment,
} from "../types";

const repoCache = new Map<string, { data: GitHubRepo | null; timestamp: number }>();
const docsListCache = new Map<string, { data: GitHubDocEntry[]; timestamp: number }>();
const docsFileCache = new Map<string, { data: GitHubDocFile | null; timestamp: number }>();
const releasesCache = new Map<string, { data: GitHubRelease[]; timestamp: number }>();
const deploymentsCache = new Map<string, { data: GitHubDeployment[]; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000;

export const fetchRepoDetails = async (fullName: string): Promise<GitHubRepo | null> => {
  const cached = repoCache.get(fullName);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const [owner, repo] = fullName.split("/");
  if (!owner || !repo) return null;
  try {
    const response = await fetch(`/api/github/repo/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
    if (!response.ok) return null;
    const data = await response.json();
    repoCache.set(fullName, { data, timestamp: Date.now() });
    return data;
  } catch {
    return null;
  }
};

export const fetchRepoDocsList = async (
  fullName: string,
  path: string = "docs",
): Promise<GitHubDocEntry[]> => {
  const normalized = path.trim() || "docs";
  const cacheKey = `${fullName}:${normalized}`;
  const cached = docsListCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const [owner, repo] = fullName.split("/");
  if (!owner || !repo) return [];
  try {
    const response = await fetch(
      `/api/github/docs/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}?path=${encodeURIComponent(normalized)}`,
    );
    if (!response.ok) return [];
    const data = await response.json();
    const entries = Array.isArray(data?.entries) ? (data.entries as GitHubDocEntry[]) : [];
    docsListCache.set(cacheKey, { data: entries, timestamp: Date.now() });
    return entries;
  } catch {
    return [];
  }
};

export const fetchRepoDocMarkdown = async (
  fullName: string,
  filePath: string,
): Promise<GitHubDocFile | null> => {
  const cacheKey = `${fullName}:${filePath}`;
  const cached = docsFileCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const [owner, repo] = fullName.split("/");
  if (!owner || !repo) return null;
  try {
    const response = await fetch(
      `/api/github/docs/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}?path=${encodeURIComponent(filePath)}`,
    );
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.kind === "file" && data.file) {
      docsFileCache.set(cacheKey, { data: data.file as GitHubDocFile, timestamp: Date.now() });
      return data.file as GitHubDocFile;
    }
    return null;
  } catch {
    return null;
  }
};

export const fetchRepoReleases = async (fullName: string): Promise<GitHubRelease[]> => {
  const cached = releasesCache.get(fullName);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const [owner, repo] = fullName.split("/");
  if (!owner || !repo) return [];
  try {
    const response = await fetch(
      `/api/github/releases/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    );
    if (!response.ok) return [];
    const data = await response.json();
    const result = Array.isArray(data) ? (data as GitHubRelease[]) : [];
    releasesCache.set(fullName, { data: result, timestamp: Date.now() });
    return result;
  } catch {
    return [];
  }
};

export const fetchRepoDeployments = async (fullName: string): Promise<GitHubDeployment[]> => {
  const cached = deploymentsCache.get(fullName);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const [owner, repo] = fullName.split("/");
  if (!owner || !repo) return [];
  try {
    const response = await fetch(
      `/api/github/deployments/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    );
    if (!response.ok) return [];
    const data = await response.json();
    const result = Array.isArray(data) ? (data as GitHubDeployment[]) : [];
    deploymentsCache.set(fullName, { data: result, timestamp: Date.now() });
    return result;
  } catch {
    return [];
  }
};

export const fetchTrendingRepositories = async (): Promise<GitHubRepo[]> => {
  try {
    const response = await fetch(
      `https://api.github.com/search/repositories?q=stars:>10000&sort=stars&order=desc&per_page=6`,
    );
    if (!response.ok) return [];
    const data = await response.json();
    return (data.items || []) as GitHubRepo[];
  } catch {
    return [];
  }
};
