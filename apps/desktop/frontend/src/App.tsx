import { useEffect, useState } from 'react';
import { FlaskConical, LayoutGrid, Monitor, Settings2, ShieldCheck } from 'lucide-react';
import appIcon from './assets/veilox.png';
import { getDesktopStatus, isDesktop } from './desktop-api';
import type { DesktopStatus } from './desktop-api';
import { Overview } from './Overview';
import { Playground } from './Playground';
import { Management } from './Management';

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'playground', label: 'Playground', icon: FlaskConical },
  { id: 'management', label: 'Management', icon: Settings2 },
] as const;

type View = (typeof navigation)[number]['id'];

export function App() {
  const [view, setView] = useState<View>('overview');
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [managementMutationPending, setManagementMutationPending] = useState(false);

  useEffect(() => {
    if (!isDesktop) return;

    let active = true;
    getDesktopStatus().then(
      (response) => { if (active) setStatus(response); },
      () => { if (active) setStatusError(true); },
    );
    return () => { active = false; };
  }, []);

  const runtimeLabel = status ? 'Core connected' : !isDesktop ? 'Browser preview' :
    statusError ? 'Core unavailable' : 'Connecting to Core';

  function selectView(next: View) {
    if (!managementMutationPending && next !== view) {
      setView(next);
      requestAnimationFrame(() => document.getElementById(`${next}-title`)?.focus());
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand flex items-center gap-3">
          <img src={appIcon} alt="" width="38" height="38" />
          <div>
            <div className="text-[17px] font-bold tracking-[.13em] text-ink">VEILOX</div>
            <div className="text-xs text-muted">Security harness</div>
          </div>
        </div>
        <nav aria-label="Workspace" className="nav-list">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-button"
              aria-current={view === id ? 'page' : undefined}
              disabled={managementMutationPending && view !== id}
              onClick={() => selectView(id)}
            >
              <Icon size={17} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <ShieldCheck size={16} className="text-accent" aria-hidden="true" />
          <span>Local inspection</span>
          {status && <span className="ml-auto font-mono text-xs text-muted">v{status.version}</span>}
        </div>
      </aside>

      <div className="min-w-0">
        <header className="workspace-header">
          <div className="flex items-center gap-2.5 text-sm text-muted">
            <Monitor size={16} aria-hidden="true" />
            <span>Desktop workspace</span>
          </div>
          <div className={`runtime-pill ${status ? 'runtime-ready' : ''}`} role="status">
            <span aria-hidden="true" className="runtime-dot" />
            {runtimeLabel}
          </div>
        </header>

        <main className="workspace-content">
          <section hidden={view !== 'overview'} aria-labelledby="overview-title">
            <Overview status={status} runtimeLabel={runtimeLabel} openPlayground={() => selectView('playground')} />
          </section>
          <section hidden={view !== 'playground'} aria-labelledby="playground-title">
            <Playground status={status} runtimeLabel={runtimeLabel} />
          </section>
          {view === 'management' && (
            <section aria-labelledby="management-title">
              <Management setMutationPending={setManagementMutationPending} />
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
