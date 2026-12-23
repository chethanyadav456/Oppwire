// Talks to the local Python backend. The Rust shell captures the one-time admin token and hands (port, token) over `backend_info`.
import { invoke } from '@tauri-apps/api/core';
import type { CustomFeed, LearningView, LlmSettings, LlmTestResult, LlmView, LumaPlace, MediaView, OpportunitySettings, OpportunityView, PairedBrowser, Post } from './types';
import type { FeedbackPatch } from '../lib/feedbackSync';
import { relAgo } from '../lib/time.ts';
import { mediaSync } from '../lib/mediaSync.ts';

export const inTauri = (): boolean => '__TAURI_INTERNALS__' in window;

interface Conn { base: string; token: string }
let conn: Conn | null = null;

type Info = { port: number } & ({ status: 'starting' } | { status: 'ready'; token: string } | { status: 'failed'; error: string });

/** Resolves once the shell reports the backend ready. Throws if it failed to start. */
export async function connect(): Promise<void> {
  for (;;) {
    const info = await invoke<Info>('backend_info');
    if (info.status === 'failed') throw new Error(info.error);
    if (info.status === 'ready') { conn = { base: `http://127.0.0.1:${info.port}`, token: info.token }; return; }
    await new Promise((r) => setTimeout(r, 250));
  }
}

export async function health(): Promise<boolean> {
  if (!conn) return false;
  try {
    const r = await fetch(`${conn.base}/health`);
    return ((await r.json()) as { ok?: boolean }).ok === true;
  } catch {
    return false;
  }
}

async function api<T>(path: string, init: { method?: string; body?: unknown } = {/* empty */}): Promise<T> {
  if (!conn) throw new Error('Backend is not connected');
  const r = await fetch(conn.base + path, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${conn.token}`, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {/* empty */}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try {
      const d = ((await r.json()) as { detail?: unknown }).detail;
      if (typeof d === 'string') msg = d;
    } catch { /* keep the status text */ }
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return (r.status === 204 ? null : await r.json()) as T;
}

// ---- posts ----
interface RawPost {
  id: string; kind: Post['kind']; source: Post['source']; author: string; text: string; url: string | null; seen_at: string; media: { type: string }[];
  media_text: string | null; media_status: Post['mediaStatus'];
  video_text: string | null; video_source: Post['videoSource']; video_status: Post['videoStatus'];
  classification: null | { provider: string; model: string | null; summary: string; category: Post['category']; priority: number; deadline: string | null; tags: string[]; confidence: number | null; error: string | null; corrected?: boolean; taste?: number };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

const LISTING_SOURCES = new Set<Post['source']>(['devfolio', 'unstop', 'luma']);

/** Structured listings carry their place as a labeled line because posts have no separate location column. */
function listedLocation(source: Post['source'], text: string): string | undefined {
  if (!LISTING_SOURCES.has(source)) return undefined;
  const line = text.split('\n').find((l) => l.startsWith('Location:'));
  const value = line?.slice('Location:'.length).trim();
  return value || undefined;
}

function toPost(r: RawPost): Post {
  const c = r.classification && !r.classification.error ? r.classification : null;
  const prio = Math.max(1, Math.min(5, c?.priority ?? 1)) as Post['priority'];
  const classifiedTags = c?.tags ?? [];
  const tags = r.kind && !classifiedTags.includes(r.kind) ? [r.kind, ...classifiedTags] : classifiedTags;
  return {
    id: r.id, kind: r.kind ?? null, source: r.source, author: r.author || 'Unknown author', summary: c?.summary || clip(r.text, 220), text: r.text,
    category: c?.category ?? 'noise', priority: prio, deadline: c?.deadline ?? null, deadlineVerb: c?.category === 'event' && r.kind !== 'workshop' ? 'Starts' : 'Closes',
    location: listedLocation(r.source, r.text),
    seenAt: r.seen_at, url: r.url, tags,
    media: (r.media ?? []).filter((m) => m.type === 'image' || m.type === 'video').map((m) => ({ kind: m.type as 'image' | 'video', alt: m.type === 'video' ? 'Video' : 'Image' })),
    classifier: c ? { provider: c.provider, model: c.model, confidence: c.confidence == null ? null : Math.round(c.confidence * 100), matched: c.tags, boosts: [], corrected: c.corrected, taste: c.taste } : null,
    error: r.classification?.error ?? null,
    mediaText: r.media_text ?? undefined, mediaStatus: r.media_status,
    videoText: r.video_text ?? undefined, videoSource: r.video_source, videoStatus: r.video_status,
  };
}

const MAX_POSTS = 5000;

/** Follows the keyset cursor so the feed is not capped at one page. shortcut: newest 5000 only, add server-side filtering past that. */
export async function fetchPosts(): Promise<Post[]> {
  const out: RawPost[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: RawPost[]; next_cursor: string | null } = await api(`/admin/posts?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    out.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor && out.length < MAX_POSTS);
  return out.map(toPost);
}
const MAX_SEARCH_HITS = 500;

/** Server-side search across every post, however old. The feed only keeps the newest 5000 in memory, so text search past that window has to ask the backend. */
export async function searchPosts(q: string): Promise<Post[]> {
  const out: RawPost[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: RawPost[]; next_cursor: string | null } = await api(
      `/admin/posts?limit=200&q=${encodeURIComponent(q)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    out.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor && out.length < MAX_SEARCH_HITS);
  return out.map(toPost);
}

export const reclassifyPost = (id: string) => api<{ reset: number }>(`/admin/posts/${encodeURIComponent(id)}/reclassify`, { method: 'POST' });

export const putFeedback = (id: string, patch: FeedbackPatch) => api<null>(`/admin/posts/${encodeURIComponent(id)}/feedback`, { method: 'PUT', body: patch });
export const getLearning = () => api<LearningView>('/admin/learning');

// ---- paired browsers (one row per browser profile's extension install) ----
interface RawExtension { id: number; browser: string; profile_label: string; paired_at: string; last_seen_at: string | null; status: string }
const ONLINE_MS = 2 * 60_000;

export async function fetchDevices(): Promise<PairedBrowser[]> {
  const rows = await api<RawExtension[]>('/admin/extensions');
  return rows.map((d) => ({
    id: d.id, name: d.profile_label, meta: `${d.browser}, paired ${new Date(d.paired_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`,
    online: d.last_seen_at != null && Date.now() - Date.parse(d.last_seen_at) < ONLINE_MS,
    lastSeen: d.last_seen_at ? `${relAgo(d.last_seen_at)} ago` : 'never', current: false,
  }));
}
export const revokeDevice = (id: number | string) => api<null>(`/admin/extensions/${id}`, { method: 'DELETE' });
export const createPairingCode = () => api<{ code: string; expires_at: string }>('/admin/pairing-code', { method: 'POST' });

// ---- AI settings ----
export const getLlm = () => api<LlmView>('/admin/settings/llm');
export const putLlm = (s: LlmSettings) => api<LlmView>('/admin/settings/llm', { method: 'PUT', body: s });
export const testLlm = () => api<LlmTestResult>('/admin/llm/test', { method: 'POST' });
export const reclassify = () => api<{ reset: number }>('/admin/llm/reclassify', { method: 'POST' });
// The key goes straight to the backend, which stores it in the OS keychain. It is never kept in UI state.
export const putSecret = (provider: string, apiKey: string) => api<null>(`/admin/secrets/${provider}`, { method: 'PUT', body: { api_key: apiKey } });
export const deleteSecret = (provider: string) => api<null>(`/admin/secrets/${provider}`, { method: 'DELETE' });

// ---- media reading ----
const media = mediaSync(() => api<MediaView>('/admin/settings/media'), (s) => api<MediaView>('/admin/settings/media', { method: 'PUT', body: s }));
export const getMedia = media.read;
export const updateMedia = media.update;
/** The app owns the blocked-author list; the backend needs a copy so it does not read their images. */
export const syncBlockedAuthors = (blocked_authors: string[]) => media.update({ blocked_authors });

// ---- custom sidebar feeds ----
export const getCustomFeeds = async () => (await api<{ feeds: CustomFeed[] }>('/admin/custom-feeds')).feeds;
export const putCustomFeeds = async (feeds: CustomFeed[]) => (await api<{ feeds: CustomFeed[] }>('/admin/custom-feeds', { method: 'PUT', body: { feeds } })).feeds;

// ---- public opportunity-site collection ----
export const getOpportunities = () => api<OpportunityView>('/admin/opportunities/settings');
export const putOpportunities = (settings: OpportunitySettings) => api<OpportunityView>('/admin/opportunities/settings', { method: 'PUT', body: settings });
export const syncOpportunities = (source?: 'devfolio' | 'unstop' | 'luma') =>
  api<{ started: boolean; worker: OpportunityView['worker'] }>(`/admin/opportunities/sync${source ? `?source=${source}` : ''}`, { method: 'POST' });
export const getLumaPlaces = () => api<{ places: LumaPlace[] }>('/admin/opportunities/luma-places');
