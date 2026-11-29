import { useEffect, useState } from 'react';
import { FlaskConical, LayoutGrid, LockKeyhole, ScanLine, Settings2, ShieldCheck } from 'lucide-react';
import { getDesktopStatus, isDesktop } from './desktop-api';
import type { DesktopStatus } from './desktop-api';
import { Overview } from './Overview';
import { Playground } from './Playground';
import { Management } from './Management';
import { PromptMonitor } from './PromptMonitor';
import { loadLocale, saveLocale, translations } from './i18n';
import type { Locale } from './i18n';

const navigation = [
  { id: 'overview', icon: LayoutGrid },
  { id: 'playground', icon: FlaskConical },
  { id: 'monitor', icon: ScanLine },
  { id: 'management', icon: Settings2 },
] as const;

type View = (typeof navigation)[number]['id'];

export function App() {
  const [view, setView] = useState<View>('overview');
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [managementMutationPending, setManagementMutationPending] = useState(false);
  const [locale, setLocale] = useState(loadLocale);
  const messages = translations[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (!isDesktop) return;

    let active = true;
    getDesktopStatus().then(
      (response) => { if (active) setStatus(response); },
      () => { if (active) setStatusError(true); },
    );
    return () => { active = false; };
  }, []);

  const runtimeLabel = status ? messages.connected : !isDesktop ? messages.browserPreview :
    statusError ? messages.unavailable : messages.connecting;

  function selectLocale(next: Locale) {
    setLocale(next);
    saveLocale(next);
  }

  function selectView(next: View) {
    if (!managementMutationPending && next !== view) {
      setView(next);
      requestAnimationFrame(() => document.getElementById(`${next}-title`)?.focus());
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><ShieldCheck size={22} aria-hidden="true" /></span>
          <span className="brand-name">veilox<span>.</span></span>
        </div>
        <nav aria-label={messages.workspace} className="nav-list">
          {navigation.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-button"
              aria-current={view === id ? 'page' : undefined}
              disabled={managementMutationPending && view !== id}
              onClick={() => selectView(id)}
            >
              <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
              {messages[id]}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <LockKeyhole size={15} aria-hidden="true" />
          <span>{messages.localWorkspace}</span>
          {status && <span className="ml-auto font-mono text-xs">v{status.version}</span>}
        </div>
      </aside>

      <div className="min-w-0">
        <header className="workspace-header">
          <div className="workspace-path"><span>{messages.workspace}</span><span aria-hidden="true">/</span><strong>{messages[view]}</strong></div>
          <div className="flex flex-wrap items-center gap-2">
            <div className={`runtime-pill ${status ? 'runtime-ready' : ''}`} role="status">
              <span aria-hidden="true" className="runtime-dot" />
              {runtimeLabel}
            </div>
            <select
              className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-medium text-ink"
              aria-label={messages.language}
              value={locale}
              onChange={(event) => selectLocale(event.currentTarget.value === 'vi' ? 'vi' : 'en')}
            >
              <option value="en" lang="en">English</option>
              <option value="vi" lang="vi">Tiếng Việt</option>
            </select>
          </div>
        </header>

        <main className="workspace-content">
          <section hidden={view !== 'overview'} aria-labelledby="overview-title">
            <Overview status={status} runtimeLabel={runtimeLabel} openPlayground={() => selectView('playground')} messages={messages} />
          </section>
          <section hidden={view !== 'playground'} aria-labelledby="playground-title">
            <Playground active={view === 'playground'} status={status} runtimeLabel={runtimeLabel} locale={locale} messages={messages} />
          </section>
          {view === 'monitor' && (
            <section aria-labelledby="monitor-title">
              <PromptMonitor enabled={status?.externalPromptMonitor === true} locale={locale} messages={messages} />
            </section>
          )}
          {view === 'management' && (
            <section aria-labelledby="management-title">
              <Management setMutationPending={setManagementMutationPending} locale={locale} messages={messages} />
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
