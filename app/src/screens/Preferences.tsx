import { useRef, useState } from 'react';
import { useStore } from '../data/store';
import { NOTIFY_DEFAULTS, type NotifySettings } from '../app/useNotifications';
import { getSetting, setSetting } from '../lib/settings';
import { composeCondition, INTEREST_LIMIT, interestTotal, matchesRule, parseCondition, validateCondition, type Clause } from '../lib/rank';
import type { BoostRule as BoostRuleType } from '../data/types';
import { downloadText } from '../lib/export';
import { parsePrefsBackup, prefsBackupToJSON } from '../lib/prefsBackup';
import { useTheme, type ThemePref } from '../lib/theme';
import { BoostRule, Button, ChipInput, Dialog, EmptyState, RadioGroup, Select, Slider, Switch, TextField } from '../ui';

export function Preferences() {
  const { prefs, setPrefs, rules, setRules, posts, mode, toast } = useStore();
  const filePick = useRef<HTMLInputElement>(null);
  const exportBackup = () => {
    downloadText(`oppwire-preferences-${new Date().toISOString().slice(0, 10)}.json`, prefsBackupToJSON(prefs, rules), 'application/json');
  };
  const importBackup = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parsePrefsBackup(await file.text());
    if (!parsed.ok) { toast({ title: 'Import failed', body: parsed.error, tone: 'error' }); return; }
    setPrefs(parsed.prefs);
    setRules(parsed.rules);
    toast({ title: 'Preferences imported', body: `${parsed.rules.length} boost rules restored.`, tone: 'ok' });
  };
  const { pref, setPref } = useTheme();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<BoostRuleType | null>(null);
  const [notify, setNotify] = useState<NotifySettings>(() => ({ ...NOTIFY_DEFAULTS, ...getSetting('notify', NOTIFY_DEFAULTS) }));
  const setN = (n: Partial<NotifySettings>) => { const next = { ...notify, ...n }; setNotify(next); setSetting('notify', next); };
  const week = posts.filter((p) => Date.now() - Date.parse(p.seenAt) < 7 * 86_400_000);
  const field = (key: keyof typeof prefs) => ({ value: prefs[key], onChange: (v: string[]) => setPrefs({ ...prefs, [key]: v }) });
  return (
    <div className="screen">
      <div className="screen__head"><h1 className="title-lg">Preferences</h1></div>

      <section className="section" aria-label="What to surface">
        <h2 className="overline">What to surface</h2>
        <div className="panel panel--pad form">
          <ChipInput label="Keywords" placeholder="Add a keyword" hint="Press Enter to add. Posts that match rank higher." {...field('keywords')} />
          <ChipInput label="Topics" placeholder="Add a topic" {...field('topics')} />
          <ChipInput label="Locations" placeholder="Add a city" {...field('locations')} />
          <ChipInput label="Role types" placeholder="Add a role" {...field('roleTypes')} />
          {interestTotal(prefs) > INTEREST_LIMIT ? (
            <p className="body-sm" role="status">{`Only the first ${INTEREST_LIMIT} combined interests reach the classifier. You have ${interestTotal(prefs)} listed, so the rest are dropped.`}</p>
          ) : null}
        </div>
      </section>

      <section className="section" aria-label="What to hide">
        <h2 className="overline">What to hide</h2>
        <div className="panel panel--pad form">
          <ChipInput label="Blocked authors" tone="block" placeholder="Add an author" hint="Their posts never appear in lists." {...field('blockedAuthors')} />
          <ChipInput label="Blocked keywords" tone="block" placeholder="Add a keyword" {...field('blockedKeywords')} />
        </div>
      </section>

      <section className="section" aria-label="Boost rules">
        <div className="section__head"><h2 className="overline">Boost rules</h2><span className="spacer" /><Button size="sm" icon="plus" onClick={() => setAdding(true)}>Add rule</Button></div>
        {rules.length ? (
          <div className="panel">
            {rules.map((r) => (
              <BoostRule key={r.id} condition={r.condition} boost={r.boost} matches={mode === 'live' ? week.filter((p) => matchesRule(p, r.condition)).length : r.matches} isDisabled={r.disabled}
                onToggle={(on) => setRules(rules.map((x) => (x.id === r.id ? { ...x, disabled: !on } : x)))} onEdit={() => setEditing(r)} onDelete={() => setRules(rules.filter((x) => x.id !== r.id))} />
            ))}
          </div>
        ) : <EmptyState icon="sliders-horizontal" title="No boost rules">Rules raise or lower a post's priority when its text matches.</EmptyState>}
        <p className="body-sm screen__sub">{`Rules change priority right away. Keywords, topics, locations and roles guide the classifier for new posts (first ${INTEREST_LIMIT} combined).`}</p>
      </section>

      <section className="section" aria-label="Backup">
        <h2 className="overline">Backup</h2>
        <div className="panel panel--pad form">
          <p className="body-sm">Preferences and boost rules stay on this machine. Export them to move to a new one, or import a backup you made before.</p>
          <div className="rowflex">
            <Button variant="secondary" size="sm" icon="download" onClick={exportBackup}>Export JSON</Button>
            <Button variant="secondary" size="sm" icon="plus" onClick={() => filePick.current?.click()}>Import JSON</Button>
            <input ref={filePick} type="file" accept="application/json,.json" className="ow-sr" tabIndex={-1} aria-label="Import a preferences backup"
              onChange={(e) => { void importBackup(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
      </section>

      <section className="section" aria-label="Notifications">
        <h2 className="overline">Notifications</h2>
        <div className="panel panel--pad form">
          <Switch label="Desktop notifications" isChecked={notify.on} onChange={(on) => setN({ on })} />
          <Select label="Minimum priority" selected={[String(notify.minPriority)]} onChange={([v]) => setN({ minPriority: Number(v) })} options={[2, 3, 4, 5].map((n) => ({ value: String(n), label: `P${n} and above` }))} />
          <Select label="Deadline warning" selected={[String(notify.leadHours)]} onChange={([v]) => setN({ leadHours: Number(v) })} options={[[3, '3 hours'], [24, '1 day'], [72, '3 days'], [168, '1 week']].map(([h, l]) => ({ value: String(h), label: `${l} before` }))} />
          <p className="body-sm">Applies to new posts and deadlines at or above the minimum priority. Each post notifies once. Closing the window keeps Oppwire running in the tray so these still arrive.</p>
        </div>
      </section>

      <section className="section" aria-label="Appearance">
        <h2 className="overline">Theme</h2>
        <RadioGroup label="Theme" value={pref} onChange={(v) => setPref(v as ThemePref)} options={[
          { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System', hint: 'Follows your operating system.' }]} />
      </section>
      {adding ? <RuleEditor onClose={() => setAdding(false)} onSave={(r) => { setRules([...rules, r]); setAdding(false); }} /> : null}
      {editing ? <RuleEditor existing={editing} onClose={() => setEditing(null)} onSave={(r) => { setRules(rules.map((x) => (x.id === r.id ? r : x))); setEditing(null); }} /> : null}
    </div>
  );
}

const FIELDS: { value: Clause['field']; label: string }[] = [
  { value: 'phrase', label: 'Phrase' }, { value: 'location', label: 'Location' }, { value: 'category', label: 'Category' },
  { value: 'author', label: 'Author' }, { value: 'source', label: 'Source' }, { value: 'deadline', label: 'Deadline' },
];
const CATEGORY_OPTIONS = ['opportunity', 'event', 'concept', 'news', 'noise'].map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }));
const SOURCE_NAMES: Record<string, string> = { linkedin: 'LinkedIn', x: 'X', instagram: 'Instagram', youtube: 'YouTube' };
const SOURCE_OPTIONS = ['linkedin', 'x', 'instagram', 'youtube'].map((s) => ({ value: s, label: SOURCE_NAMES[s] }));

function ClauseValue({ clause, onChange }: { clause: Clause; onChange: (value: string) => void }) {
  if (clause.field === 'category') return <Select label="Value" selected={[clause.value]} onChange={(v) => onChange(v[0])} options={CATEGORY_OPTIONS} />;
  if (clause.field === 'source') return <Select label="Value" selected={[clause.value]} onChange={(v) => onChange(v[0])} options={SOURCE_OPTIONS} />;
  if (clause.field === 'deadline') return <TextField label="Within days" inputMode="numeric" value={clause.value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} placeholder="7" />;
  return <TextField label="Value" value={clause.value} onChange={(e) => onChange(e.target.value)} placeholder={clause.field === 'phrase' ? 'rust' : clause.field === 'location' ? 'Hyderabad' : 'growth.daily'} />;
}

function RuleEditor({ onClose, onSave, existing }: { onClose: () => void; onSave: (r: BoostRuleType) => void; existing?: BoostRuleType }) {
  const [condition, setCondition] = useState(existing?.condition ?? '');
  const [boost, setBoost] = useState(existing?.boost ?? 1);
  const [clauses, setClauses] = useState<Clause[]>(() => parseCondition(existing?.condition ?? '') ?? []);
  const error = condition.trim() ? validateCondition(condition) : 'The condition is empty.';
  const formId = existing ? 'edit-rule-form' : 'add-rule-form';

  const updateClauses = (next: Clause[]) => { setClauses(next); setCondition(composeCondition(next)); };
  const setClause = (i: number, patch: Partial<Clause>) => {
    const merged = { ...clauses[i], ...patch };
    if (patch.field) {
      if (patch.field === 'category' && !CATEGORY_OPTIONS.some((o) => o.value === merged.value)) merged.value = 'opportunity';
      else if (patch.field === 'source' && !SOURCE_OPTIONS.some((o) => o.value === merged.value)) merged.value = 'linkedin';
      else if (patch.field === 'deadline' && !/^\d+$/.test(merged.value)) merged.value = '7';
    }
    updateClauses(clauses.map((c, j) => (j === i ? merged : c)));
  };
  const submit = () => {
    if (error) return;
    onSave({ id: existing?.id ?? `r${Date.now()}`, condition: condition.trim(), boost, matches: existing?.matches ?? 0, disabled: existing?.disabled ?? false });
  };

  return (
    <Dialog size="sm" title={existing ? 'Edit boost rule' : 'Add boost rule'} description="Build clauses below, or edit the condition text directly. The builder replaces the text when used." onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form={formId} variant="primary" disabled={!!error}>{existing ? 'Save rule' : 'Add rule'}</Button></>}>
      <form id={formId} className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {clauses.map((c, i) => (
          <div key={i} className="rowflex">
            {i > 0 ? <span className="body-sm screen__sub">and</span> : null}
            <Select label="Field" selected={[c.field]} onChange={(v) => setClause(i, { field: v[0] as Clause['field'] })} options={FIELDS} />
            <ClauseValue clause={c} onChange={(value) => setClause(i, { value })} />
            <Button variant="ghost" size="sm" isIconOnly icon="x" aria-label="Remove clause" onClick={() => updateClauses(clauses.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div className="rowflex">
          <Button variant="ghost" size="sm" icon="plus" onClick={() => updateClauses([...clauses, { field: 'phrase', value: '' }])}>Add clause</Button>
        </div>
        <TextField label="Condition" placeholder="location is Hyderabad" value={condition} onChange={(e) => setCondition(e.target.value)}
          error={condition.trim() && error ? error : undefined} hint="Use a word or phrase, or: author is, category is, source is, location is, deadline < 7 days. Join with and." />
        <Slider label="Priority change" min={-3} max={3} value={boost} onChange={setBoost} format={(v) => (v > 0 ? `+${v}` : String(v))} />
      </form>
    </Dialog>
  );
}
