// All page copy, links and sample data. Components hold no text of their own.

export const OWNER = 'chethanyadav456';
const REPO = `https://github.com/${OWNER}/oppwire`;

// Site-relative links ('#faq', 'docs/') need the base path, or they break away from the home page.
export const href = (to: string, base: string) => (to.startsWith('https:') ? to : base.replace(/\/?$/, '/') + to);

export const docs = {
  label: 'Documentation',
  menu: 'Docs menu',
  onThisPage: 'On this page',
  prev: 'Previous',
  next: 'Next',
  edit: 'Edit this page on GitHub',
  editBase: `${REPO}/edit/main/landing/src/pages/docs/`,
  groups: [
    { title: 'Start here', pages: [
      { slug: '', title: 'Introduction' },
      { slug: 'getting-started', title: 'Getting started' },
    ] },
    { title: 'Using Oppwire', pages: [
      { slug: 'collecting', title: 'Collecting posts' },
      { slug: 'ranking', title: 'Ranking and rules' },
      { slug: 'ai', title: 'Classifier and AI' },
      { slug: 'media', title: 'Images and video' },
      { slug: 'shortcuts', title: 'Keyboard shortcuts' },
    ] },
    { title: 'Reference', pages: [
      { slug: 'privacy', title: 'Privacy and data' },
      { slug: 'troubleshooting', title: 'Troubleshooting' },
      { slug: 'development', title: 'Architecture and development' },
    ] },
  ],
};

export const links = {
  repo: REPO,
  download: `${REPO}/releases/latest`,
  extension: 'https://chromewebstore.google.com/detail/oppwire/foanlkecblbgdabeegkhljbbfmlbninf',
  licence: `${REPO}/blob/main/LICENSE`,
  issues: `${REPO}/issues`,
  starsBadge: `https://img.shields.io/github/stars/${OWNER}/oppwire?style=flat-square&label=GitHub%20stars`,
};

const asset = (name: string) => `${REPO}/releases/latest/download/Oppwire-${name}`;

export const downloads = {
  files: {
    mac: { os: 'macOS', label: 'macOS (Apple Silicon)', url: asset('macos-arm64.dmg') },
    macIntel: { os: 'macOS', label: 'macOS (Intel)', url: asset('macos-x64.dmg') },
    windows: { os: 'Windows', label: 'Windows', url: asset('windows-x64-setup.exe') },
    linux: { os: 'Linux', label: 'Linux AppImage', url: asset('x86_64.AppImage') },
    deb: { os: 'Linux', label: 'Linux .deb', url: asset('linux-x64.deb') },
  },
  button: 'Download',
  buttonFor: 'Download for',
  others: 'All downloads:',
  extension: 'Add the Chrome extension',
};

export const meta = {
  title: 'Oppwire: your feeds, filtered into opportunities',
  description:
    "Oppwire turns your social feeds and public opportunity sites into real-time alerts for the events, opportunities and new ideas you'd otherwise miss. Open source, local-first desktop app.",
  ogAlt: 'Oppwire: your feeds, filtered into opportunities',
};

export const ui = {
  skip: 'Skip to content',
  home: 'Oppwire home',
  menu: 'Menu',
  primaryNav: 'Main',
  themeToggle: 'Switch between dark and light',
};

export const nav = {
  items: [
    { label: 'How it works', href: '#how' },
    { label: 'Features', href: '#features' },
    { label: 'Self-host', href: '#self-host' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Docs', href: 'docs/' },
  ],
};

export const hero = {
  title: 'Your feeds, filtered into opportunities.',
  sub: "Oppwire turns your social feeds, plus public listings from Devfolio, Unstop and Luma, into real-time alerts for the events, opportunities and new ideas you'd otherwise miss.",
  secondary: 'View on GitHub',
  note: 'Open source. Runs on your machine. No account.',
};

export type Category = 'opportunity' | 'event' | 'concept' | 'news' | 'noise';
export const categoryLabel: Record<Category, string> = {
  opportunity: 'Opportunity',
  event: 'Event',
  concept: 'Concept',
  news: 'News',
  noise: 'Noise',
};

export type Source = 'youtube' | 'instagram' | 'linkedin' | 'x' | 'devfolio' | 'unstop' | 'luma';
export const sourceName: Record<Source, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  x: 'X',
  devfolio: 'Devfolio',
  unstop: 'Unstop',
  luma: 'Luma',
};

export interface Alert {
  source: Source;
  author: string;
  seen: string;
  priority: number;
  title: string;
  summary: string;
  category: Category;
  deadline?: { tone: 'error' | 'warn' | 'neutral'; text: string; num: string };
  tags?: string[];
}

export const alerts = {
  hackathon: {
    source: 'linkedin',
    author: 'City Developer Circle',
    seen: 'seen 2h ago',
    priority: 5,
    title: 'Hackathon: deadline in 3 days',
    summary: 'Teams of up to four. Online first round, finals in person. Registration closes Friday.',
    category: 'opportunity',
    deadline: { tone: 'error', text: 'Closes in', num: '3 days' },
    tags: ['hackathon'],
  },
  grant: {
    source: 'x',
    author: 'Open Tools Fund',
    seen: 'seen 5h ago',
    priority: 4,
    title: 'Grant open: small open-source tools',
    summary: 'Applications are open to solo maintainers. Short form, no pitch deck needed.',
    category: 'opportunity',
    deadline: { tone: 'neutral', text: 'Closes in', num: '12 days' },
    tags: ['grant'],
  },
  concept: {
    source: 'youtube',
    author: 'Systems Notes',
    seen: 'seen 1d ago',
    priority: 3,
    title: 'New concept trending: local-first sync',
    summary: 'Mentioned in videos and posts you follow. Heard in the audio, read from the slides.',
    category: 'concept',
    tags: ['4 posts'],
  },
  meetup: {
    source: 'instagram',
    author: 'Design Meetup',
    seen: 'seen 3h ago',
    priority: 4,
    title: 'Portfolio review night',
    summary: 'Free entry, limited seats. Venue and time were read from the poster image.',
    category: 'event',
    deadline: { tone: 'warn', text: 'Starts in', num: '6 days' },
  },
} satisfies Record<string, Alert>;

export const app = {
  label: 'The Oppwire desktop app showing three ranked alerts from sample data',
  windowTitle: 'Oppwire',
  nav: ['Today', 'Feed', 'Calendar', 'Saved', 'Hackathons', 'Sources', 'AI settings', 'Preferences'],
  heading: 'Today',
  status: 'All sources synced',
  hidden: '142 low-priority posts hidden',
};

export const sources = {
  title: 'Read your feeds and opportunity sites, locally.',
  live: ['youtube', 'instagram', 'linkedin', 'x', 'devfolio', 'unstop', 'luma'] as Source[],
  soonLabel: 'Coming soon',
  soon: ['Telegram', 'Discord', 'Email newsletters'],
};

export const problem = {
  title: "You don't need more feed. You need the 3 posts that matter.",
  body: 'Good things hide in noisy feeds and across opportunity sites: inside videos, on poster images, repeated across apps. Oppwire does the reading so you can close the tabs.',
  noise: [
    'Ten habits that changed my mornings',
    'You will not believe this setup',
    'Humbled to announce something',
    'Reply with a fire emoji for the template',
    'Hot take on tabs and spaces',
  ],
  signal: [
    { title: 'Hackathon registration closes Friday', category: 'opportunity' as Category },
    { title: 'Portfolio review night, free entry', category: 'event' as Category },
    { title: 'Local-first sync keeps coming up', category: 'concept' as Category },
  ],
};

export const how = {
  title: 'From feed to alert in four steps.',
  body: 'Extraction, classification and prioritisation are built in-house and run on your computer.',
  steps: [
    { name: 'Collect', text: 'A browser extension reads your feeds, while the app polls public opportunity listings.' },
    { name: 'Categorise', text: 'Each item is sorted into opportunity, event, concept, news or noise.' },
    { name: 'Prioritise', text: 'A score from 1 to 5 puts urgent and relevant items first.' },
    { name: 'Alert', text: 'The ones that matter surface inside the app.' },
  ],
};

export const features = {
  title: 'Built to be quiet.',
  local: {
    title: 'Local-first and private',
    text: 'Posts are processed and stored on your machine. There is no Oppwire server and no account.',
    flow: ['Your browser', '127.0.0.1', 'SQLite on disk'],
  },
  priorities: {
    title: 'Your priorities, your filters',
    text: 'Boost what you care about. Block what you do not. Pin custom feeds for hackathons, events or anything else.',
    boost: ['hackathon', 'grant', 'rust'],
    boostLabel: 'Boost',
    block: ['giveaway', 'crypto'],
    blockLabel: 'Block',
  },
  categories: {
    title: 'Smart categories',
    text: 'Everything lands in one of five buckets, noise included.',
  },
  media: {
    title: 'Media transcription and OCR',
    text: 'Audio is transcribed and on-screen text is read, both locally.',
    heard: 'heard: "applications close on the 18th"',
    read: 'read: VENUE HALL B, 6 PM',
  },
  llm: {
    title: 'Optional LLM, your key',
    text: 'Off by default. Add a Claude, Gemini, OpenRouter or OpenAI-compatible key for richer summaries; post text then goes to that provider.',
    state: 'LLM plugin: off',
    keychain: 'Keys stay in your OS keychain',
  },
  inApp: {
    title: 'In-app alerts',
    text: 'Alerts appear inside Oppwire only. Nothing buzzes your phone.',
    samples: [
      { tone: 'error', text: 'Closes in', num: '3 days' },
      { tone: 'warn', text: 'Starts in', num: '6 days' },
      { tone: 'neutral', text: 'Closes in', num: '12 days' },
    ] as const,
  },
};

export const rows: { title: string; text: string; alert: Alert }[] = [
  {
    title: 'Deadlines find you.',
    text: 'Dates are pulled out of the post, the caption or the poster, and counted down for you.',
    alert: alerts.hackathon,
  },
  {
    title: 'Opportunities stop slipping past.',
    text: 'Jobs, grants, hackathons, competitions, workshops and roles rise to the top while filler stays hidden.',
    alert: alerts.grant,
  },
  {
    title: 'New ideas, noticed early.',
    text: 'When a concept keeps showing up across your feeds, you hear about it once.',
    alert: alerts.concept,
  },
];

export const selfHost = {
  title: 'Open source. Run it yourself.',
  body: 'Read the code, build it, change it. You need Node 22+, Rust and Python 3.12 with uv.',
  terminalLabel: 'Install steps',
  steps: [
    { cmd: `git clone ${REPO}.git` },
    { cmd: 'cd oppwire/app && npm install' },
    { cmd: 'npm run tauri:build' },
    { comment: 'then in Chrome: chrome://extensions, Load unpacked, oppwire/extension' },
  ],
  repo: 'View the repository',
  licence: 'Read the licence',
  badgeAlt: 'GitHub star count',
};

export const contributors = {
  title: 'Built by contributors.',
  body: 'Thank you to everyone who has sent code or reports.',
  // shortcut: used only if the GitHub API is unreachable at build time
  fallback: ['chethanyadav456', 'jwalith4418-Mj', 'Surgoz'],
};

export const faq = {
  title: 'Questions',
  items: [
    {
      q: 'Is my data private?',
      a: 'Posts are stored in a database on your computer, and the local backend only listens on 127.0.0.1. If you turn on a hosted LLM, post text is sent to that provider. It is off by default.',
    },
    {
      q: 'Does it need the cloud?',
      a: 'No. Collection, classification, transcription and OCR run locally. You still need to be online to browse your feeds.',
    },
    {
      q: 'What does it cost?',
      a: 'The app is free and open source. An AI provider key, if you add one, is billed by that provider.',
    },
    {
      q: 'Which platforms does it read?',
      a: 'YouTube, Instagram, LinkedIn, X, Devfolio, Unstop and Luma. Telegram, Discord and email newsletters are on the roadmap.',
    },
    {
      q: 'Which operating systems and browsers work?',
      a: 'The desktop app runs on macOS, Windows and Linux, and the collector is an extension for Chrome and other Chromium browsers. An unsigned build makes your system warn you on first launch.',
    },
    {
      q: 'Is this allowed by the platforms?',
      a: 'Oppwire is for personal use on your own account and reads what you scroll past, at a human pace. Automated collection may still conflict with a platform\'s terms, so check them. You are responsible for how you use it.',
    },
    {
      q: 'How can I contribute?',
      a: 'Open an issue to report a bug or suggest a source, or send a pull request on GitHub.',
    },
  ],
};

export const cta = {
  title: 'Stop scrolling. Start catching.',
  body: 'Download Oppwire and let your feeds report to you.',
};

export const footer = {
  blurb: 'Your feeds, filtered into opportunities.',
  columns: [
    {
      title: 'Product',
      items: [
        { label: 'How it works', href: '#how' },
        { label: 'Features', href: '#features' },
        { label: 'Download', href: links.download },
      ],
    },
    {
      title: 'Open source',
      items: [
        { label: 'GitHub', href: links.repo },
        { label: 'Licence', href: links.licence },
        { label: 'Issues', href: links.issues },
      ],
    },
    {
      title: 'Help',
      items: [
        { label: 'Docs', href: 'docs/' },
        { label: 'FAQ', href: '#faq' },
        { label: 'Self-host', href: '#self-host' },
      ],
    },
  ],
  legal: '© 2026 Oppwire. Platform names and logos belong to their owners. Oppwire is not affiliated with them.',
};
