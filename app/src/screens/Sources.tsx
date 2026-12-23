import { useState } from 'react';
import { relAgo } from '../lib/time';
import { BROWSER_SOURCES } from '../lib/sources';
import { useStore } from '../data/store';
import { Banner, BrowserRow, Button, EmptyState, SourceRow, StatusPill } from '../ui';
import { PairingDialog } from './PairingDialog';
import { OpportunitySources } from './OpportunitySources';

export function Sources() {
  const { sources, setSourceEnabled, devices, removeDevice, connection, retryIn, toast, posts, mode } = useStore();
  const [pairing, setPairing] = useState(false);
  const online = connection === 'online';
  return (
    <div className="screen">
      <div className="screen__head">
        <h1 className="title-lg">Sources & Sync</h1>
        <span className="spacer" />
        <Button variant="primary" icon="plus" onClick={() => setPairing(true)}>Pair new browser</Button>
      </div>

      <section className="section" aria-label="Sources">
        <h2 className="overline">Sources</h2>
        <div className="panel">
          {sources.filter((s) => BROWSER_SOURCES.includes(s.source)).map((s) => (
            <SourceRow key={s.source} {...s} isEnabled={s.enabled} onToggle={(on) => setSourceEnabled(s.source, on)}
              healthLabel={s.health === 'broken' ? 'Extractor broken' : s.healthLabel} />
          ))}
        </div>
        <p className="body-sm screen__sub">{mode === 'live' ? 'Counts come from stored posts. Turning a browser source off hides its posts here; pause collection itself from the extension popup.' : 'Sample data.'}</p>
      </section>

      <OpportunitySources />

      <section className="section" aria-label="Paired browsers">
        <h2 className="overline">Paired browsers</h2>
        {devices.length ? (
          <div className="panel">
            {devices.map((d) => (
              <BrowserRow key={d.id} name={d.name} meta={d.meta} isOnline={d.online} lastSeen={d.lastSeen} isCurrent={d.current}
                onRevoke={() => { removeDevice(d.id).then(() => toast({ title: 'Browser unpaired', body: d.name })).catch((e: Error) => toast({ title: 'Could not unpair', body: e.message, tone: 'error' })); }} />
            ))}
          </div>
        ) : <EmptyState icon="plug" title="No browsers paired" action={<Button variant="primary" onClick={() => setPairing(true)}>Pair new browser</Button>}>Pair a browser so the extension can send posts to this app.</EmptyState>}
      </section>

      <section className="section" aria-label="Backend health">
        <h2 className="overline">Queue and backend</h2>
        <div className="panel panel--pad stack--md stack">
          <div className="rowflex">
            <span className="body-strong">Backend</span>
            <StatusPill status={online ? 'ok' : 'offline'}>{online ? 'Running' : `Offline, retrying in ${retryIn}s`}</StatusPill>
          </div>
          <div className="rowflex"><span className="body-strong">Posts stored</span><span className="mono">{posts.length}</span></div>
          <div className="rowflex"><span className="body-strong">Last post received</span><span className="mono">{posts.length ? `${relAgo(posts.reduce((m, p) => (p.seenAt > m ? p.seenAt : m), ''))} ago` : 'never'}</span><span className="screen__sub body-sm">Posts the extension could not send yet wait in its own queue.</span></div>
          {!online ? <Banner tone="error" title="Backend offline.">Posts collected in the meantime stay queued in the extension.</Banner> : null}
        </div>
      </section>
      {pairing ? <PairingDialog onClose={() => setPairing(false)} /> : null}
    </div>
  );
}
