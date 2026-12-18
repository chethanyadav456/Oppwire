/** "2h", "3d": the DS appends " ago" itself ("seen 2h ago"). */
export function relAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  const m = Math.max(1, Math.floor(s / 60)); // under a minute reads as "1m"
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/** Whole days and leftover hours until `iso` (plus `minutesLeft` under 1h); negative days once past. */
export function until(iso: string | null | undefined, now = Date.now()): { daysLeft: number; hoursLeft: number; minutesLeft?: number } | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (Number.isNaN(ms)) return null;
  if (ms < 0) return { daysLeft: -1, hoursLeft: 0 };
  if (ms < 3_600_000) return { daysLeft: 0, hoursLeft: 0, minutesLeft: Math.max(1, Math.floor(ms / 60_000)) };
  const hours = Math.floor(ms / 3_600_000);
  return { daysLeft: Math.floor(hours / 24), hoursLeft: hours % 24 };
}

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const TZ = new Intl.DateTimeFormat('en-IN', { timeZoneName: 'short' });

/** Absolute date for the detail panel: "Fri 18 Dec, 23:59 IST". */
export function absDate(iso: string): string {
  const d = new Date(iso);
  const tz = TZ.formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
  return `${DAY.format(d).replace(',', '')}, ${TIME.format(d)} ${tz}`.trim();
}

export const clockTime = (iso: string): string => TIME.format(new Date(iso));
