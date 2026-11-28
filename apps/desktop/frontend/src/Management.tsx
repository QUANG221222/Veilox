import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { History, Settings2 } from 'lucide-react';
import { isDesktop, loadManagement, purgeHistory, savePolicy } from './desktop-api';
import type { EmailAction, ManagementState } from './desktop-api';

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
const actions = { allow: 'Allow', redact: 'Redact', block: 'Block' };

function errorMessage(failure: unknown) {
  if (failure === 'stale_policy') return 'This policy changed elsewhere. Refresh before saving again.';
  if (failure === 'unsupported_storage') return 'Open these settings in a compatible VEILOX version.';
  return 'VEILOX could not access local storage. Try again.';
}

export function Management({ setMutationPending }: { setMutationPending: (pending: boolean) => void }) {
  const [data, setData] = useState<ManagementState | null>(null);
  const [emailAction, setEmailAction] = useState<EmailAction>('redact');
  const [busy, setBusy] = useState(isDesktop);
  const [refresh, setRefresh] = useState(0);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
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
        setFailure(errorMessage(error));
        setBusy(false);
      },
    );
    return () => { active = false; };
  }, [refresh]);

  function refreshData() {
    setBusy(true);
    setFailure('');
    setNotice('');
    setConfirmPurge(false);
    setRefresh((version) => version + 1);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || busy || stale) return;
    setBusy(true);
    setMutationPending(true);
    setFailure('');
    setNotice('');
    try {
      const policy = await savePolicy(data.policy.revision, emailAction);
      setData({ ...data, policy });
      setNotice('Policy saved.');
    } catch (error) {
      setFailure(errorMessage(error));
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
    setFailure('');
    setNotice('');
    try {
      await purgeHistory();
      setData({ ...data, history: [] });
      setConfirmPurge(false);
      setNotice('Local decision history cleared.');
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(false);
      setMutationPending(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <h1 id="management-title" tabIndex={-1}>Management</h1>
        <p>Manage the shared policy for Playground and Chrome, and review local decisions.</p>
      </div>
      {!isDesktop && <p className="text-sm text-muted">Open the desktop app to manage local settings.</p>}
      {isDesktop && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <button type="button" className="button-secondary" disabled={busy} onClick={refreshData}>Refresh</button>
            <p role="status" className="text-sm text-muted">{busy ? 'Working…' : notice}</p>
            {failure && <p role="alert" className="text-sm text-blocked">{failure}</p>}
          </div>
          {data && (
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(16rem,0.7fr)_minmax(0,1.3fr)]">
              <form className="panel" onSubmit={handleSave}>
                <h2 className="panel-heading flex items-center gap-2 font-semibold">
                  <Settings2 size={18} className="text-accent" aria-hidden="true" /> Policy
                </h2>
                <div className="space-y-3 p-4 sm:p-5">
                  <label htmlFor="email-action" className="block text-sm font-medium">Email addresses</label>
                  <select
                    id="email-action"
                    className="min-h-11 w-full rounded-lg border border-line bg-field px-3 text-sm"
                    value={emailAction}
                    disabled={busy}
                    onChange={(event) => setEmailAction(event.currentTarget.value === 'block' ? 'block' : 'redact')}
                  >
                    <option value="redact">Redact matched addresses</option>
                    <option value="block">Block drafts with addresses</option>
                  </select>
                  <p className="text-sm text-muted">Recognized credentials always block.</p>
                  <p className="font-mono text-xs text-muted">Revision {data.policy.revision}</p>
                </div>
                <div className="panel-footer">
                  <button type="submit" className="button-primary" disabled={busy || stale || emailAction === data.policy.emailAction}>
                    Save policy
                  </button>
                </div>
              </form>

              <section className="panel min-w-0" aria-labelledby="history-title">
                <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
                  <h2 id="history-title" className="flex items-center gap-2 font-semibold">
                    <History size={18} className="text-accent" aria-hidden="true" /> Decision history
                  </h2>
                  <button type="button" className="button-secondary" disabled={busy || !data.history.length || confirmPurge} onClick={() => setConfirmPurge(true)}>
                    Clear history
                  </button>
                </div>
                {confirmPurge && (
                  <div className="space-y-2 border-b border-line p-4 text-sm">
                    <p>Delete all local decision records? This cannot be undone.</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="button-secondary" disabled={busy} onClick={() => setConfirmPurge(false)}>Keep history</button>
                      <button type="button" className="button-secondary text-blocked" disabled={busy} onClick={handlePurge}>Delete records</button>
                    </div>
                  </div>
                )}
                {data.history.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-field text-xs text-muted">
                        <tr>
                          {['Time', 'Source', 'Decision', 'Findings', 'Policy'].map((label) => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {data.history.map((entry, index) => (
                          <tr key={index} className="border-b border-line last:border-b-0">
                            <td className="whitespace-nowrap px-3 py-3">{dates.format(entry.timestampSeconds * 1000)}</td>
                            <td className="px-3 py-3">{entry.source === 'chrome' ? 'Chrome' : 'Desktop'}</td>
                            <td className={'px-3 py-3 decision-' + entry.action}>{actions[entry.action]}</td>
                            <td className="px-3 py-3">{entry.findingCount}</td>
                            <td className="px-3 py-3">{entry.policyRevision}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="p-5 text-sm text-muted">No local decisions recorded.</p>}
              </section>
            </div>
          )}
        </>
      )}
    </>
  );
}
