import { GitHubRepo, GitHubContent } from "../types";

const repoCache = new Map<string, { data: GitHubRepo | null, timestamp: number }>();
const contentsCache = new Map<string, { data: GitHubContent[], timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

export const fetchRepoDetails = async (fullName: string): Promise<GitHubRepo | null> => {
  const cached = repoCache.get(fullName);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const [owner, repo] = fullName.split('/');
  try {
    const response = await fetch(`/api/github/repo/${owner}/${repo}`);
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    repoCache.set(fullName, { data, timestamp: Date.now() });
    return data;
  } catch (error) {
    return null;
  }
};

export const fetchRepoContents = async (fullName: string, path: string = ''): Promise<GitHubContent[]> => {
  const cacheKey = `${fullName}:${path}`;
  const cached = contentsCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const [owner, repo] = fullName.split('/');
  try {
    const response = await fetch(`/api/github/contents/${owner}/${repo}?path=${encodeURIComponent(path)}`);
    if (!response.ok) {
      return [];
    }
    const data = await response.json();
    const result = Array.isArray(data) ? data : [data];
    contentsCache.set(cacheKey, { data: result, timestamp: Date.now() });
    return result;
  } catch (error) {
    return [];
  }
};

export const fetchTrendingRepositories = async (): Promise<GitHubRepo[]> => {
  try {
    const response = await fetch(`https://api.github.com/search/repositories?q=stars:>10000&sort=stars&order=desc&per_page=6`);
    if (!response.ok) return [];
    const data = await response.json();
    return (data.items || []) as GitHubRepo[];
  } catch (error) {
    return [];
  }
};
