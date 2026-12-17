export enum SectionId {
  RD = 'rd',
  ML = 'ml',
  FT = 'ft',
  ST = 'st',
  IM = 'im',
  CATALOG = 'catalog',
  CONTACT = 'contact'
}

export interface DimensionConfig {
  id: SectionId;
  title: string;
  subtitle: string;
  description: string;
  bgGradient: string;
  accentColor: string;
  sourceUrls: string[];
}

export interface GeminiResponse {
  insight: string;
  visionaryQuote: string;
}

export interface GitHubContent {
  name: string;
  path: string;
  type: 'file' | 'dir';
  size: number;
  download_url: string | null;
}

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  stargazers_count: number;
  language: string | null;
  html_url: string;
}

export interface GitHubDocEntry {
  name: string;
  path: string;
  type: 'file' | 'dir';
  size: number;
  html_url: string | null;
}

export interface GitHubDocFile {
  name: string;
  path: string;
  content: string;
  size: number;
  html_url: string | null;
}

export interface GitHubReleaseAsset {
  name: string;
  size: number;
  download_count: number;
  browser_download_url: string;
}

export interface GitHubRelease {
  id: number;
  tag_name: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  created_at: string;
  html_url: string;
  author: { login: string; avatar_url?: string } | null;
  assets: GitHubReleaseAsset[];
}

export interface GitHubDeployment {
  id: number;
  environment: string;
  description: string | null;
  state: string;
  created_at: string;
  updated_at: string;
  creator: { login: string; avatar_url?: string } | null;
  target_url: string | null;
}

export interface ProjectState {
  repoPath: string;
  repoDetails: GitHubRepo | null;
  contents: GitHubContent[];
}
