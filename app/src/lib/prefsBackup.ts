import type { BoostRule, Preferences } from '../data/types';
import { validateCondition } from './rank.ts';

export const BACKUP_VERSION = 1;
const LIST_CAP = 200;
const STRING_CAP = 200;
const RULE_CAP = 100;
const CONDITION_CAP = 300;

const PREF_KEYS = ['keywords', 'topics', 'locations', 'roleTypes', 'blockedAuthors', 'blockedKeywords'] as const;

export interface PrefsBackup { version: number; exportedAt: string; prefs: Preferences; rules: BoostRule[] }

export function prefsBackupToJSON(prefs: Preferences, rules: BoostRule[], now = new Date()): string {
  const backup: PrefsBackup = { version: BACKUP_VERSION, exportedAt: now.toISOString(), prefs, rules };
  return JSON.stringify(backup, null, 2) + '\n';
}

export type ParsedBackup = { ok: true; prefs: Preferences; rules: BoostRule[] } | { ok: false; error: string };
const fail = (error: string): ParsedBackup => ({ ok: false, error });

/** Strictly validates an imported backup before anything is applied. Unknown extra keys are ignored. */
export function parsePrefsBackup(text: string): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail('The file is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('The file is not an Oppwire preferences backup.');
  const root = data as Record<string, unknown>;
  if (root.version !== BACKUP_VERSION) return fail(`Unknown backup version. This app reads version ${BACKUP_VERSION}.`);
  const rawPrefs = root.prefs as Record<string, unknown> | undefined;
  if (!rawPrefs || typeof rawPrefs !== 'object') return fail('The backup has no preferences.');
  for (const key of PREF_KEYS) {
    if (!(key in rawPrefs)) return fail(`The preferences are missing "${key}".`);
    if (!Array.isArray(rawPrefs[key])) return fail(`"${key}" must be a list.`);
    if ((rawPrefs[key] as unknown[]).length > LIST_CAP) return fail(`"${key}" has more than ${LIST_CAP} entries.`);
    if (!(rawPrefs[key] as unknown[]).every((s) => typeof s === 'string' && (s as string).length <= STRING_CAP)) {
      return fail(`"${key}" must be a list of short strings.`);
    }
  }
  const rawRules = root.rules;
  if (!Array.isArray(rawRules)) return fail('The backup has no rules list.');
  if (rawRules.length > RULE_CAP) return fail(`The backup has more than ${RULE_CAP} rules.`);
  const rules: BoostRule[] = [];
  for (const [i, r] of rawRules.entries()) {
    if (!r || typeof r !== 'object') return fail(`Rule ${i + 1} is not an object.`);
    const rule = r as Record<string, unknown>;
    if (typeof rule.condition !== 'string' || !rule.condition.trim()) return fail(`Rule ${i + 1} has no condition.`);
    if (rule.condition.length > CONDITION_CAP) return fail(`Rule ${i + 1} has a condition longer than ${CONDITION_CAP} characters.`);
    const syntax = validateCondition(rule.condition);
    if (syntax) return fail(`Rule ${i + 1}: ${syntax}`);
    if (typeof rule.boost !== 'number' || !Number.isInteger(rule.boost) || rule.boost < -3 || rule.boost > 3) return fail(`Rule ${i + 1} has a boost outside -3 to +3.`);
    if (typeof rule.disabled !== 'boolean') return fail(`Rule ${i + 1} is missing its enabled state.`);
    rules.push({ id: typeof rule.id === 'string' && rule.id ? rule.id : `r${Date.now()}-${i}`, condition: rule.condition.trim(), boost: rule.boost, matches: 0, disabled: rule.disabled });
  }
  const prefs = Object.fromEntries(PREF_KEYS.map((k) => [k, (rawPrefs[k] as string[]).map((s) => s.trim()).filter(Boolean)])) as unknown as Preferences;
  return { ok: true, prefs, rules };
}
