import type { BoostRule, CustomFeed, PairedBrowser, Post, Preferences, Provider, SourceInfo } from './types';

const H = 3_600_000;
const at = (hoursFromNow: number) => new Date(Date.now() + hoursFromNow * H).toISOString();
const base = { url: 'https://example.com/post', media: [] as Post['media'], error: null, location: undefined as string | undefined };
const clf = (matched: string[], boosts: string[] = [], confidence = 90): Post['classifier'] => ({ provider: 'builtin', model: null, confidence, matched, boosts });

export const MOCK_POSTS: Post[] = [
  { ...base, id: 'm1', source: 'linkedin', author: 'HackHyd', title: 'HackHyd 2027: 48-hour build sprint', category: 'opportunity', priority: 5, deadline: at(70), deadlineVerb: 'Closes', location: 'T-Hub, Hyderabad', seenAt: at(-2),
    summary: '48-hour build sprint at T-Hub, teams of 2–4, ₹5L prize pool. Student teams welcome; applications close Friday 23:59 IST.', text: 'We are opening applications for HackHyd 2027.\n48 hours at T-Hub, Hyderabad. Teams of 2–4. Tracks: devtools, security, climate.\nApply by Friday 23:59 IST. Link in comments.', tags: ['hackathon', 'hyderabad', 'web3'], media: [{ kind: 'image', alt: 'Event poster' }], classifier: clf(['hackathon', 'hyderabad', 'deadline < 14 days'], ['deadline < 7 days → +2', 'location: Hyderabad → +1'], 92) },
  { ...base, id: 'm2', source: 'linkedin', author: 'Razorpay Careers', title: 'Software engineering internship, summer 2027', category: 'opportunity', priority: 4, deadline: at(5 * 24), deadlineVerb: 'Closes', location: 'Bengaluru, hybrid', seenAt: at(-6),
    summary: 'Six-month paid internship on the payments platform team. Open to students graduating in 2027. Applications close in five days.', text: 'Applications for the 2027 internship cohort are open. Six months, paid, hybrid in Bengaluru.', tags: ['internship', 'backend'], classifier: clf(['internship', 'student'], ['deadline < 7 days → +2'], 88) },
  { ...base, id: 'm3', source: 'x', author: 'Rust Hyderabad', title: 'December meetup: async Rust in production', category: 'event', priority: 4, deadline: at(9 * 24), deadlineVerb: 'Starts', location: 'Gachibowli', seenAt: at(-26),
    summary: 'Async Rust in production and a Tauri plugin deep-dive. Free, 40 seats, RSVP required.', text: 'December meetup: async Rust in production and a Tauri plugin deep-dive. Free, 40 seats, RSVP required.', tags: ['rust', 'meetup'], classifier: clf(['meetup', 'hyderabad', 'rust'], ['location: Hyderabad → +1'], 86) },
  { ...base, id: 'm4', source: 'linkedin', author: 'IIIT Hyderabad', title: 'Research grant for open-source infrastructure', category: 'opportunity', priority: 4, deadline: at(12 * 24), deadlineVerb: 'Closes', seenAt: at(-30),
    summary: 'Grants of up to ₹3L for open-source infrastructure projects maintained by students or recent graduates.', text: 'Grants of up to ₹3L for open-source infrastructure projects.', tags: ['grant', 'open-source'], classifier: clf(['grant', 'open-source'], [], 81) },
  { ...base, id: 'm5', source: 'youtube', author: 'Local-first Weekly', title: 'CRDTs for desktop apps', category: 'concept', priority: 3, deadline: null, deadlineVerb: 'Closes', seenAt: at(-5),
    summary: 'Walkthrough of CRDT-based sync for desktop apps: Automerge vs Yjs trade-offs, and when a plain SQLite log is enough.', text: 'Walkthrough of CRDT-based sync for desktop apps.', tags: ['crdt', 'sync'], media: [{ kind: 'video', alt: 'Talk recording' }], classifier: clf(['crdt', 'local-first'], [], 84) },
  { ...base, id: 'm6', source: 'x', author: 'Simon Willison', title: 'Notes on sandboxing LLM tool calls', category: 'concept', priority: 3, deadline: null, deadlineVerb: 'Closes', seenAt: at(-9),
    summary: 'A short write-up on why tool calls need their own permission boundary, with three failure cases from real agents.', text: 'A short write-up on tool call permissions.', tags: ['llm', 'security'], classifier: clf(['llm', 'security'], [], 78) },
  { ...base, id: 'm7', source: 'linkedin', author: 'T-Hub', title: 'Founder office hours, Thursday', category: 'event', priority: 3, deadline: at(40), deadlineVerb: 'Starts', location: 'T-Hub, Hyderabad', seenAt: at(-12),
    summary: 'Open office hours with two seed investors. Sign up for a 15-minute slot.', text: 'Open office hours with two seed investors.', tags: ['startup'], classifier: clf(['hyderabad', 'startup'], [], 80) },
  { ...base, id: 'm8', source: 'instagram', author: 'hyd.tech.meetups', title: 'Weekend design systems workshop', category: 'event', priority: 2, deadline: at(6 * 24), deadlineVerb: 'Starts', location: 'Madhapur', seenAt: at(-20),
    summary: 'Half-day hands-on workshop on building a token-based design system. 25 seats.', text: 'Half-day workshop on design systems.', tags: ['design'], classifier: clf(['workshop'], [], 72) },
  { ...base, id: 'm9', source: 'x', author: 'The Pragmatic Engineer', title: 'Hiring freezes ease at large tech firms', category: 'news', priority: 2, deadline: null, deadlineVerb: 'Closes', seenAt: at(-3),
    summary: 'Several large companies have resumed entry-level hiring after a year-long pause.', text: 'Several large companies have resumed entry-level hiring.', tags: ['jobs'], classifier: clf(['hiring'], [], 70) },
  { ...base, id: 'm10', source: 'youtube', author: 'Fireship', title: 'SQLite gets a new query planner', category: 'news', priority: 2, deadline: null, deadlineVerb: 'Closes', seenAt: at(-14),
    summary: 'The latest SQLite release changes join ordering. Most queries are unaffected; a few need new indexes.', text: 'SQLite release notes.', tags: ['sqlite'], classifier: clf(['sqlite'], [], 69) },
  { ...base, id: 'm11', source: 'linkedin', author: 'Anita Rao', title: 'Referral: platform engineer role', category: 'opportunity', priority: 3, deadline: at(20 * 24), deadlineVerb: 'Closes', seenAt: at(-48),
    summary: 'A referral link for a platform engineer opening at a Hyderabad fintech. Closes at the end of the month.', text: 'Platform engineer role, referral link in comments.', tags: ['jobs', 'hyderabad'], classifier: clf(['hyderabad', 'engineer'], [], 74) },
  { ...base, id: 'm12', source: 'instagram', author: 'growth.daily', category: 'noise', priority: 1, deadline: null, deadlineVerb: 'Closes', seenAt: at(-4),
    summary: 'Ten tips to grow your audience this week.', text: 'Ten tips to grow your audience this week.', tags: [], classifier: clf([], [], 60) },
  { ...base, id: 'm13', source: 'x', author: 'Hacktoberfest Hyd', title: 'Community hack night', category: 'event', priority: 2, deadline: at(-48), deadlineVerb: 'Starts', location: 'Hyderabad', seenAt: at(-96),
    summary: 'A casual evening of open-source hacking. RSVP closed two days ago.', text: 'Hack night this week. Bring a laptop.', tags: ['meetup'], classifier: clf(['meetup'], [], 70) },
  { ...base, id: 'm14', source: 'devfolio', kind: 'hackathon', author: 'Devfolio', title: 'Global AI Agents Hackathon', category: 'opportunity', priority: 5, deadline: at(4 * 24), deadlineVerb: 'Closes', location: 'Online', seenAt: at(-3),
    summary: 'Online hackathon for agentic developer tools. Teams of up to four, registration closes soon.', text: 'Global AI Agents Hackathon\nType: Hackathon\nMode: Online\nRegistration closes soon.', tags: ['hackathon', 'ai'], classifier: clf(['hackathon', 'ai'], ['deadline < 7 days → +2'], 91) },
  { ...base, id: 'm15', source: 'unstop', kind: 'internship', author: 'Acme', title: 'Backend engineering internship', category: 'opportunity', priority: 4, deadline: at(9 * 24), deadlineVerb: 'Closes', location: 'Remote', seenAt: at(-7),
    summary: 'Paid remote backend internship for students graduating in 2027.', text: 'Backend engineering internship\nType: Internship\nApplication closes soon.', tags: ['internship', 'backend'], classifier: clf(['internship', 'backend'], [], 85) },
  { ...base, id: 'm16', source: 'luma', kind: 'event', author: 'Builders Club', title: 'AI builders meetup', category: 'event', priority: 3, deadline: at(32), deadlineVerb: 'Starts', location: 'Hyderabad', seenAt: at(-5),
    summary: 'A free evening meetup with demos from local AI builders.', text: 'AI builders meetup\nType: Event\nRegistration: open.', tags: ['meetup', 'ai'], classifier: clf(['meetup', 'hyderabad'], [], 79) },
];

export const LOW_PRIORITY_HIDDEN = 142;

export const MOCK_SOURCES: SourceInfo[] = [
  { source: 'linkedin', enabled: true, lastSynced: '2h ago', postsToday: 14, health: 'ok' },
  { source: 'x', enabled: true, lastSynced: '4h ago', postsToday: 9, health: 'ok' },
  { source: 'instagram', enabled: false, lastSynced: '3d ago', postsToday: 0, health: 'ok' },
  { source: 'youtube', enabled: true, lastSynced: '1d ago', postsToday: 3, health: 'ok' },
  { source: 'devfolio', enabled: true, lastSynced: '1h ago', postsToday: 8, health: 'ok' },
  { source: 'unstop', enabled: true, lastSynced: '1h ago', postsToday: 31, health: 'ok' },
  { source: 'luma', enabled: true, lastSynced: '1h ago', postsToday: 4, health: 'ok' },
];

export const MOCK_CUSTOM_FEEDS: CustomFeed[] = [
  { id: 'hackathons', name: 'Hackathons', icon: 'trophy', sources: ['devfolio', 'unstop'], categories: [], kinds: ['hackathon'], query: '', has_deadline: true },
  { id: 'events', name: 'Events', icon: 'calendar', sources: [], categories: [], kinds: ['event'], query: '', has_deadline: true },
];

export const MOCK_BROWSERS: PairedBrowser[] = [
  { id: 'b1', name: 'Chrome on MacBook Pro', meta: 'Paired 3 Dec', online: true, lastSeen: 'now', current: true },
  { id: 'b2', name: 'Brave on Linux desktop', meta: 'Paired 28 Nov', online: false, lastSeen: '2d ago', current: false },
];

export const PROVIDERS: Provider[] = [
  { id: 'off', name: 'Off', description: 'Posts are ranked by the in-house classifier only. Nothing leaves this machine.', icon: 'radio', cloud: false, keyed: false, defaultModel: '', defaultBaseUrl: '' },
  { id: 'claude_cli', name: 'Claude subscription', description: 'Uses the Claude Code CLI on this machine, signed in with your Claude account.', icon: 'command', cloud: true, keyed: false, defaultModel: 'haiku', defaultBaseUrl: '' },
  { id: 'anthropic', name: 'Anthropic API key', description: 'Calls the Anthropic API with a key you provide.', icon: 'key-round', cloud: true, keyed: true, defaultModel: 'claude-haiku-5-5', defaultBaseUrl: '' },
  { id: 'openai_compat', name: 'OpenAI-compatible', description: 'Any server that speaks the OpenAI chat API.', icon: 'plug', cloud: true, keyed: true, defaultModel: '', defaultBaseUrl: 'https://api.openai.com/v1' },
  { id: 'gemini', name: 'Gemini API key', description: 'Calls the Google Gemini API with a key you provide.', icon: 'key-round', cloud: true, keyed: true, defaultModel: 'gemini-3.5-flash-lite', defaultBaseUrl: '' },
  { id: 'openrouter', name: 'OpenRouter', description: 'Many models behind one key. Auto routing bills at the price of the model it picks.', icon: 'plug', cloud: true, keyed: true, defaultModel: 'openrouter/auto', defaultBaseUrl: '' },
  { id: 'ollama', name: 'Local (Ollama / LM Studio)', description: 'Runs a model on this machine. Post text stays here.', icon: 'cpu', cloud: false, keyed: false, defaultModel: '', defaultBaseUrl: 'http://127.0.0.1:11434' },
];

export const MOCK_RULES: BoostRule[] = [
  { id: 'r1', condition: 'location is Hyderabad', boost: 1, matches: 7, disabled: false },
  { id: 'r2', condition: 'category is Opportunity and deadline < 7 days', boost: 2, matches: 3, disabled: false },
  { id: 'r3', condition: 'author is growth.daily', boost: -2, matches: 4, disabled: true },
];

export const DEFAULT_PREFS: Preferences = {
  keywords: ['hackathon', 'internship', 'grant', 'meetup'],
  topics: ['rust', 'local-first', 'developer tools'],
  locations: ['Hyderabad', 'Remote'],
  roleTypes: ['Intern', 'Software engineer'],
  blockedAuthors: ['growth.daily'],
  blockedKeywords: ['giveaway', 'follow for follow'],
};
