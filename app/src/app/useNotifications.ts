import { useEffect } from 'react';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { inTauri } from '../data/backend';
import { useStore } from '../data/store';
import { getSetting, setSetting } from '../lib/settings';
import { dueNotifications, notificationsToSend, type NotifySettings } from '../lib/notificationPlan';

export type { NotifySettings } from '../lib/notificationPlan';
export const NOTIFY_DEFAULTS: NotifySettings = { on: true, minPriority: 4, leadHours: 24 };
const KEEP = 10_000;

/** Desktop notifications for new high-priority posts and close deadlines. Each post notifies once per kind. */
export function useNotifications() {
  const { posts, mode } = useStore();
  useEffect(() => {
    if (mode !== 'live' || !inTauri()) return;
    const run = async () => {
      const cfg = { ...NOTIFY_DEFAULTS, ...getSetting('notify', NOTIFY_DEFAULTS) };
      if (!cfg.on || !posts.length) return;
      const seen = getSetting<string[] | null>('notified', null);
      const done = new Set(seen ?? []);
      const due = dueNotifications(posts, cfg, done);
      // First run: what is already in the feed is not news.
      const send = seen !== null && (await isPermissionGranted() || (await requestPermission()) === 'granted');
      if (send) notificationsToSend(due).forEach((d) => sendNotification({ title: d.title, body: d.body }));
      if (seen === null || due.length) setSetting('notified', [...done, ...due.map((d) => d.key)].slice(-KEEP));
    };
    void run().catch(() => {/* notifications unavailable: the feed still works */});
    const id = setInterval(() => void run().catch(() => {/* empty */}), 60_000); // deadlines approach with no new poll
    return () => clearInterval(id);
  }, [posts, mode]);
}
