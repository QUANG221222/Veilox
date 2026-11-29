import { useEffect, useState } from 'react';
import { ScanLine, ShieldAlert } from 'lucide-react';
import { controlPromptMonitor, getPromptMonitorStatus, isDesktop } from './desktop-api';
import type { PromptMonitorStatus } from './desktop-api';
import { translations } from './i18n';
import type { Locale, Messages } from './i18n';

function useMonitorStatus(enabled: boolean) {
  const [status, setStatus] = useState<PromptMonitorStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const next = await getPromptMonitorStatus();
        if (active) {
          setStatus(next);
          setFailed(false);
        }
      } catch {
        if (active) {
          setStatus(null);
          setFailed(true);
        }
      } finally {
        if (active) timer = window.setTimeout(poll, 300);
      }
    }
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [enabled]);

  return { status, failed };
}

export function PromptMonitor({ enabled, locale, messages }: {
  enabled: boolean;
  locale: Locale;
  messages: Messages;
}) {
  const page = messages.monitorPage;
  const { status, failed } = useMonitorStatus(enabled);
  const [pending, setPending] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const state = status?.state ?? 'idle';
  const canChoose = !['arming', 'chosen', 'watching', 'paused', 'tooLarge'].includes(state) && !status?.program;
  const description = failed ? page.refreshError : state === 'arming' ? page.waiting(status?.seconds ?? 0) : page[state];

  async function control(action: 'arm' | 'confirm' | 'stop') {
    setPending(true);
    setActionFailed(false);
    try {
      await controlPromptMonitor(action, locale);
    } catch {
      setActionFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <h1 id="monitor-title" tabIndex={-1}>{messages.monitor}</h1>
        <p>{page.intro}</p>
      </div>
      <section className="panel max-w-2xl">
        <div className="panel-heading flex items-center gap-2 font-semibold">
          <ScanLine size={18} className="text-accent" aria-hidden="true" />
          {page.choose}
        </div>
        <div className="space-y-3 p-5 text-sm">
          <p className="leading-relaxed text-muted">{enabled ? page.steps : page.unsupported}</p>
          {enabled && <p role="status" className="font-medium">{description}</p>}
          {status?.program && <p className="text-muted">{page.active} <strong className="ml-1 font-mono text-ink">{status.program}</strong></p>}
          {actionFailed && <p role="alert" className="text-blocked">{page.actionError}</p>}
        </div>
        {enabled && (
          <div className="panel-footer flex flex-wrap gap-2">
            {(!canChoose || status?.program) && (
              <button type="button" className="button-secondary" disabled={pending} onClick={() => void control('stop')}>{page.stop}</button>
            )}
            {state === 'chosen' && (
              <button type="button" className="button-primary" disabled={pending} onClick={() => void control('confirm')}>{page.confirm}</button>
            )}
            {canChoose && (
              <button type="button" className="button-primary" disabled={pending} onClick={() => void control('arm')}>{page.choose}</button>
            )}
          </div>
        )}
      </section>
    </>
  );
}

export function PromptAlert() {
  const { status } = useMonitorStatus(isDesktop);
  const locale = status?.locale === 'vi' ? 'vi' : 'en';
  const messages = translations[locale];
  if (!status?.lines.length) return null;

  return (
    <div role="status" lang={locale} className="h-screen overflow-hidden border border-[#e2b5a5] bg-[#fff6f0] px-4 py-3 text-sm text-blocked">
      <strong className="flex items-center gap-2"><ShieldAlert size={17} aria-hidden="true" /> {messages.monitorPage.alert}</strong>
      <ul className="mt-2 space-y-0.5 text-ink">
        {status.lines.map(({ line, ruleId }) => (
          <li key={`${line}-${ruleId}`}>{messages.playgroundPage.lineNumber(line.toLocaleString(locale))} · {messages.playgroundPage.ruleLabels[ruleId]}</li>
        ))}
      </ul>
      {status.truncated && <p className="mt-1 text-xs">{messages.monitorPage.more}</p>}
    </div>
  );
}
