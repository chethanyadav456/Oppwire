import type { Category, IconName, Source } from '../ui';

export type { Category, Source };

export type OpportunityKind = 'job' | 'internship' | 'hackathon' | 'competition' | 'event' | 'workshop' | 'quiz';

export interface Post {
  id: string;
  source: Source;
  kind?: OpportunityKind | null;
  author: string;
  title?: string;
  summary: string;
  text: string;
  category: Category;
  priority: 1 | 2 | 3 | 4 | 5;
  /** ISO timestamp of the deadline or start time, if the classifier found one. */
  deadline: string | null;
  deadlineVerb: 'Closes' | 'Starts';
  location?: string;
  seenAt: string;
  url: string | null;
  tags: string[];
  media: { kind: 'image' | 'video'; alt: string }[];
  /** Text the backend read from the post's images. */
  mediaText?: string;
  mediaStatus?: 'done' | 'failed' | 'skipped' | null;
  /** Text the backend read from the post's video. */
  videoText?: string;
  videoSource?: 'captions' | 'speech' | null;
  videoStatus?: 'done' | 'failed' | 'skipped' | null;
  classifier: { provider: string; model: string | null; confidence: number | null; matched: string[]; boosts: string[]; corrected?: boolean; taste?: number } | null;
  error: string | null;
}

/** Per-post state the user sets. No backend endpoint stores it yet, so it lives in local settings. */
export interface PostFlags { saved?: boolean; dismissed?: boolean; done?: boolean; seen?: boolean; notes?: string }

export type Health = 'ok' | 'degraded' | 'broken';

export interface SourceInfo { source: Source; enabled: boolean; lastSynced: string; postsToday: number; health: Health; healthLabel?: string }

export interface PairedBrowser { id: number | string; name: string; meta: string; online: boolean; lastSeen: string; current: boolean }

export type ProviderId = 'off' | 'claude_cli' | 'anthropic' | 'openai_compat' | 'gemini' | 'openrouter' | 'ollama';

export interface Provider {
  id: ProviderId;
  name: string;
  description: string;
  icon: IconName;
  /** Post text leaves this machine. */
  cloud: boolean;
  /** Takes an API key held in the OS keychain by the backend. */
  keyed: boolean;
  defaultModel: string;
  defaultBaseUrl: string;
}

export interface BoostRule { id: string; condition: string; boost: number; matches: number; disabled: boolean }

export interface Preferences {
  keywords: string[];
  topics: string[];
  locations: string[];
  roleTypes: string[];
  blockedAuthors: string[];
  blockedKeywords: string[];
}

/** What the in-house classifier has learned from, and whether its model is loaded. */
export interface LearningView { model: 'downloading' | 'ready' | 'unavailable'; corrections: number; kept: number; dismissed: number }

export interface LlmSettings {
  provider: ProviderId;
  model: string;
  base_url: string;
  batch_size: number;
  priority_threshold: number;
  confidence_threshold: number;
  max_batches_per_hour: number;
  timeout_seconds: number;
  prefs: { interests: string[]; avoid: string[] };
}

export interface LlmView {
  settings: LlmSettings;
  has_key: Record<string, boolean>;
  worker: { last_run_at: number | null; last_error: string | null; classified_total: number; batches_last_hour: number; paused_for_seconds: number };
}

export interface LlmTestResult {
  health: { provider: string; ok: boolean; message: string };
  test: { ran: boolean; ok?: boolean; error?: string | null; latency_ms?: number };
}

export type MediaReader = 'tesseract' | 'ai' | 'tesseract_then_ai';

export type CookieBrowser = 'none' | 'chrome' | 'firefox' | 'safari' | 'edge' | 'brave';

export interface MediaSettings { images: boolean; reader: MediaReader; captions: boolean; speech: boolean; cookie_browser: CookieBrowser; max_ai_images_per_hour: number; blocked_authors: string[] }

export interface MediaView {
  settings: MediaSettings;
  tools: { tesseract: boolean; yt_dlp: boolean; whisper: boolean };
  /** The chosen AI provider can read images. */
  ai_reading: boolean;
  last_error: string | null;
  last_video_error: string | null;
}


export interface CustomFeed {
  id: string;
  name: string;
  icon: string;
  sources: Source[];
  categories: Category[];
  kinds: OpportunityKind[];
  query: string;
  has_deadline: boolean;
}

export interface OpportunitySettings {
  enabled: boolean;
  interval_hours: number;
  devfolio: { enabled: boolean };
  unstop: { enabled: boolean };
  luma: { enabled: boolean; local: boolean; places: string[] };
}

export interface OpportunitySourceStatus {
  running: boolean;
  last_started_at: string | null;
  last_finished_at: string | null;
  last_error: string | null;
  seen: number;
  accepted: number;
  updated: number;
  pages: number;
  truncated: boolean;
  duration_ms: number;
}

export interface OpportunityView {
  settings: OpportunitySettings;
  worker: {
    running: boolean;
    next_run_at: string | null;
    sources: Record<'devfolio' | 'unstop' | 'luma', OpportunitySourceStatus>;
  };
}

export interface LumaPlace {
  slug: string;
  name: string;
  api_id: string | null;
  event_count: number | null;
  timezone: string | null;
  latitude: number | null;
  longitude: number | null;
}
