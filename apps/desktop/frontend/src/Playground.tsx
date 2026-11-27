import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CircleAlert, ClipboardList, FileCheck, ScanLine, ShieldCheck, ShieldX } from 'lucide-react';
import { inspectText, inspectionErrorMessage } from './desktop-api';
import type { DesktopStatus, InspectionResult } from './desktop-api';

const sample = 'Build log · example project\nNotify demo@example.com when the build completes.';

const decisionCopy = {
  allow: { title: 'Allow', description: 'No active rule matched this draft.', icon: ShieldCheck },
  redact: { title: 'Redact', description: 'Review the verified replacement below.', icon: FileCheck },
  block: { title: 'Block', description: 'Edit the original text before sharing it.', icon: ShieldX },
};

export function Playground({ status, runtimeLabel }: {
  status: DesktopStatus | null;
  runtimeLabel: string;
}) {
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState<InspectionResult | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const byteCount = new TextEncoder().encode(draft).byteLength;
  const tooLarge = status !== null && byteCount > status.maxInputBytes;

  function updateDraft(value: string) {
    setDraft(value);
    setResult(null);
    setError('');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!status || tooLarge || pending || !draft.trim()) return;

    setError('');
    setResult(null);
    setPending(true);
    try {
      const decision = await inspectText(draft);
      setResult(decision);
      if (decision.action === 'block') inputRef.current?.focus();
    } catch (failure) {
      setError(inspectionErrorMessage(failure, status.maxInputBytes));
      inputRef.current?.focus();
    } finally {
      setPending(false);
    }
  }

  const copy = result && decisionCopy[result.action];
  const DecisionIcon = copy?.icon;

  return (
    <>
      <div className="page-heading">
        <h1 id="playground-title" tabIndex={-1}>Playground</h1>
        <p>Run a one-off inspection with the local Rust harness.</p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.15fr_1fr]">
        <form className="panel min-w-0" onSubmit={handleSubmit}>
          <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="draft" className="font-semibold text-ink">Draft text</label>
            <button
              type="button"
              className="button-secondary"
              disabled={pending}
              onClick={() => { updateDraft(sample); inputRef.current?.focus(); }}
            >
              Load sample
            </button>
          </div>
          <div className="p-4 sm:p-5">
            <textarea
              id="draft"
              ref={inputRef}
              className="draft-input"
              value={draft}
              onChange={(event) => updateDraft(event.target.value)}
              readOnly={pending}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              data-gramm="false"
              aria-invalid={tooLarge}
              aria-describedby={tooLarge ? 'draft-size draft-error' : 'draft-size'}
              placeholder="Paste or type a draft here…"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span id="draft-size" className={`font-mono text-xs ${tooLarge ? 'text-blocked' : 'text-muted'}`}>
                {byteCount.toLocaleString()}{status && ` / ${status.maxInputBytes.toLocaleString()}`} bytes
              </span>
              <button
                type="button"
                className="button-secondary"
                disabled={pending || !draft}
                onClick={() => { updateDraft(''); inputRef.current?.focus(); }}
              >
                Clear
              </button>
            </div>
            {tooLarge && (
              <p id="draft-error" role="alert" className="mt-3 text-sm text-blocked">
                Shorten the draft before inspecting it.
              </p>
            )}
            {!status && <p className="mt-3 text-sm text-muted">{runtimeLabel}. Inspection requires the desktop runtime.</p>}
          </div>
          <div className="panel-footer">
            <button type="submit" className="button-primary" disabled={!status || !draft.trim() || tooLarge || pending}>
              <ScanLine size={17} aria-hidden="true" />
              {pending ? 'Inspecting…' : 'Inspect draft'}
            </button>
          </div>
        </form>

        <div className="panel min-w-0" aria-labelledby="result-title">
          <div className="panel-heading">
            <h2 id="result-title" className="font-semibold text-ink">Result</h2>
          </div>
          <div className="result-body">
            <div className="sr-only" role="status">
              {pending ? 'Checking the draft' : error || (result && copy ? `${copy.title}. ${result.findingCount} findings.` : '')}
            </div>
            {pending ? (
              <div className="result-empty"><ScanLine size={24} aria-hidden="true" /><p>Checking the draft…</p></div>
            ) : error ? (
              <div className="result-empty text-blocked"><CircleAlert size={24} aria-hidden="true" /><p>{error}</p></div>
            ) : result && copy && DecisionIcon ? (
              <>
                <div className={`decision decision-${result.action}`}>
                  <DecisionIcon size={21} aria-hidden="true" />
                  <div>
                    <h3>{copy.title}</h3>
                    <p>{copy.description}</p>
                  </div>
                </div>
                <p className="mt-4 font-mono text-xs text-muted">
                  {result.findingCount} {result.findingCount === 1 ? 'finding' : 'findings'}
                </p>
                {result.sanitizedText !== null && (
                  <>
                    <h3 className="mt-5 mb-2 text-sm font-medium text-ink">Redacted text</h3>
                    <pre className="output-text" tabIndex={0}>{result.sanitizedText}</pre>
                  </>
                )}
              </>
            ) : (
              <div className="result-empty">
                <span className="empty-icon"><ClipboardList size={23} aria-hidden="true" /></span>
                <p>Inspection results appear here.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
