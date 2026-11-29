import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { History, RefreshCw, Settings2 } from 'lucide-react';
import { isDesktop, loadManagement, purgeHistory, savePolicy } from './desktop-api';
import type { EmailAction, ManagementState } from './desktop-api';

import type { Locale, Messages } from './i18n';

function errorMessage(failure: unknown, messages: Messages) {
  if (failure === 'stale_policy') return messages.managementPage.stalePolicy;
  if (failure === 'unsupported_storage') return messages.managementPage.unsupportedStorage;
  return messages.storageUnavailable;
}

export function Management({ setMutationPending, locale, messages }: {
  setMutationPending: (pending: boolean) => void;
  locale: Locale;
  messages: Messages;
}) {
  const page = messages.managementPage;
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' });
  const [data, setData] = useState<ManagementState | null>(null);
  const [emailAction, setEmailAction] = useState<EmailAction>('redact');
  const [busy, setBusy] = useState(isDesktop);
  const [refresh, setRefresh] = useState(0);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [notice, setNotice] = useState<'saved' | 'deleted' | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    loadManagement().then(
      (next) => {
        if (!active) return;
        setData(next);
        setEmailAction(next.policy.emailAction);
        setStale(false);
        setBusy(false);
      },
      (error) => {
        if (!active) return;
        setFailure({ error });
        setBusy(false);
      },
    );
    return () => { active = false; };
  }, [refresh]);

  function refreshData() {
    setBusy(true);
    setFailure(null);
    setNotice(null);
    setConfirmPurge(false);
    setRefresh((version) => version + 1);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || busy || stale) return;
    setBusy(true);
    setMutationPending(true);
    setFailure(null);
    setNotice(null);
    try {
      const policy = await savePolicy(data.policy.revision, emailAction);
      setData({ ...data, policy });
      setNotice('saved');
    } catch (error) {
      setFailure({ error });
      if (error === 'stale_policy') setStale(true);
    } finally {
      setBusy(false);
      setMutationPending(false);
    }
  }

  async function handlePurge() {
    if (!data || busy || !confirmPurge) return;
    setBusy(true);
    setMutationPending(true);
    setFailure(null);
    setNotice(null);
    try {
      await purgeHistory();
      setData({ ...data, history: [] });
      setConfirmPurge(false);
      setNotice('deleted');
    } catch (error) {
      setFailure({ error });
    } finally {
      setBusy(false);
      setMutationPending(false);
    }
  }

  return (
    <>
      <div className="page-heading flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 id="management-title" tabIndex={-1}>{messages.management}</h1>
          <p>{page.intro}</p>
        </div>
        {isDesktop && <button type="button" className="button-secondary" disabled={busy} onClick={refreshData}><RefreshCw size={15} aria-hidden="true" /> {page.refresh}</button>}
      </div>
      {!isDesktop && <p className="text-sm text-muted">{page.openDesktop}</p>}
      {isDesktop && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p role="status" className="mb-4 rounded-lg border border-line bg-panel px-4 py-2.5 text-sm text-muted empty:sr-only">{busy ? page.working : notice && page[notice]}</p>
            {failure && <p role="alert" className="mb-4 text-sm text-blocked">{errorMessage(failure.error, messages)}</p>}
          </div>
          {data && (
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(15rem,0.72fr)_minmax(0,1.28fr)]">
              <form className="panel" onSubmit={handleSave}>
                <h2 className="panel-heading flex items-center gap-2 font-semibold">
                  <Settings2 size={18} className="text-accent" aria-hidden="true" /> {page.policy}
                </h2>
                <div className="space-y-3 p-4 sm:p-5">
                  <label htmlFor="email-action" className="block text-sm font-medium">{page.emails}</label>
                  <select
                    id="email-action"
                    className="min-h-11 w-full rounded-lg border border-line bg-field px-3 text-sm"
                    value={emailAction}
                    disabled={busy}
                    onChange={(event) => setEmailAction(event.currentTarget.value === 'block' ? 'block' : 'redact')}
                  >
                    <option value="redact">{page.redactEmails}</option>
                    <option value="block">{page.blockEmails}</option>
                  </select>
                  <p className="text-sm text-muted">{page.credentials}</p>
                  <p className="font-mono text-xs text-muted">{page.revision} {data.policy.revision.toLocaleString(locale)}</p>
                </div>
                <div className="panel-footer">
                  <button type="submit" className="button-primary" disabled={busy || stale || emailAction === data.policy.emailAction}>
                    {page.save}
                  </button>
                </div>
              </form>

              <section className="panel min-w-0" aria-labelledby="history-title">
                <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
                  <h2 id="history-title" className="flex items-center gap-2 font-semibold">
                    <History size={18} className="text-accent" aria-hidden="true" /> {page.history}
                  </h2>
                  <button type="button" className="button-secondary" disabled={busy || !data.history.length || confirmPurge} onClick={() => setConfirmPurge(true)}>
                    {page.clear}
                  </button>
                </div>
                {confirmPurge && (
                  <div className="space-y-2 border-b border-line p-4 text-sm">
                    <p>{page.confirmClear}</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirmPurge(false)}>{page.keep}</button>
                      <button type="button" className="button-secondary text-blocked" disabled={busy} onClick={handlePurge}>{page.delete}</button>
                    </div>
                  </div>
                )}
                {data.history.length ? (
                  <div className="overflow-x-auto rounded-b-xl" tabIndex={0} role="region" aria-label={page.recent}>
                    <table className="history-table">
                      <thead>
                        <tr>
                          {page.columns.map((label) => <th key={label} scope="col">{label}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {data.history.map((entry, index) => (
                          <tr key={index}>
                            <td className="whitespace-nowrap">{dates.format(entry.timestampSeconds * 1000)}</td>
                            <td>{entry.source === 'chrome' ? 'Chrome' : page.desktopSource}</td>
                            <td className={'font-semibold decision-' + entry.action}>{messages.actions[entry.action]}</td>
                            <td>{entry.findingCount.toLocaleString(locale)}</td>
                            <td>{entry.policyRevision.toLocaleString(locale)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="p-5 text-sm text-muted">{page.empty}</p>}
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}
