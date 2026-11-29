import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CircleAlert, ClipboardList, Copy, FileCheck, FileCode2, ScanLine, ShieldCheck, ShieldX, Sparkles } from 'lucide-react';
import { inspectLines, inspectText, inspectionErrorMessage, rewritePrompt } from './desktop-api';
import type { DesktopStatus, InspectionResult, LineFinding, RewriteResult } from './desktop-api';
import type { Locale, Messages } from './i18n';

const decisionIcons = { allow: ShieldCheck, redact: FileCheck, block: ShieldX };
type CopyFeedback = 'copied' | 'copyFailed' | null;

export function Playground({ active, status, runtimeLabel, locale, messages }: {
  active: boolean;
  status: DesktopStatus | null;
  runtimeLabel: string;
  locale: Locale;
  messages: Messages;
}) {
  const page = messages.playgroundPage;
  const rewrite = messages.rewrite;
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState<InspectionResult | null>(null);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [pending, setPending] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback>(null);
  const [rewriteCopyFeedback, setRewriteCopyFeedback] = useState<CopyFeedback>(null);
  const [liveScan, setLiveScan] = useState<LineFinding[] | 'failed' | null>(null);
  const [proposal, setProposal] = useState<RewriteResult | null>(null);
  const [rewriteFailure, setRewriteFailure] = useState<{ error: unknown } | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const draftRevision = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const rewriteHeadingRef = useRef<HTMLHeadingElement>(null);
  const byteCount = new TextEncoder().encode(draft).byteLength;
  const formattedLimit = status?.maxInputBytes.toLocaleString(locale) ?? '';
  const error = failure ? inspectionErrorMessage(failure.error, formattedLimit, messages) : '';
  const tooLarge = status !== null && byteCount > status.maxInputBytes;
  const rewriteLimit = status?.maxRewriteInputBytes;
  const exceedsRewriteLimit = rewriteLimit !== undefined && byteCount > rewriteLimit;
  const rewriteError = rewriteFailure?.error;
  const rewriteMessage = rewriteFailure && (
    rewriteError === 'rewrite_input_too_large' && rewriteLimit !== undefined
      ? rewrite.limit(rewriteLimit.toLocaleString(locale))
      : typeof rewriteError === 'string' && Object.hasOwn(rewrite.errors, rewriteError)
        ? rewrite.errors[rewriteError as keyof typeof rewrite.errors]
        : inspectionErrorMessage(rewriteError, formattedLimit, messages)
  );

  useEffect(() => {
    if (!active || !status || tooLarge || !draft.trim()) return;
    let current = true;
    const timer = window.setTimeout(() => {
      inspectLines(draft).then(
        (lines) => { if (current) setLiveScan(lines); },
        () => { if (current) setLiveScan('failed'); },
      );
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [active, draft, status, tooLarge]);

  const flagged = new Map<number, Set<string>>();
  for (const { line, ruleId } of Array.isArray(liveScan) ? liveScan : []) {
    const labels = flagged.get(line) ?? new Set<string>();
    labels.add(page.ruleLabels[ruleId]);
    flagged.set(line, labels);
  }

  function syncMirror() {
    const input = inputRef.current;
    const mirror = mirrorRef.current;
    if (input && mirror) {
      mirror.scrollTop = input.scrollTop;
      mirror.scrollLeft = input.scrollLeft;
    }
  }

  useLayoutEffect(syncMirror, [liveScan]);

  useEffect(() => {
    const heading = rewriteHeadingRef.current;
    if (!active || !proposal || !heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  }, [active, proposal]);

  function updateDraft(value: string) {
    draftRevision.current++;
    setProposal(null);
    setRewriteFailure(null);
    setRewriteCopyFeedback(null);
    setDraft(value);
    if (value !== draft) setLiveScan(null);
    setResult(null);
    setFailure(null);
    setCopyFeedback(null);
  }

  async function handleRewrite(text = draft) {
    if (!status || !text.trim() || pending || rewriting || new TextEncoder().encode(text).byteLength > status.maxRewriteInputBytes) return;
    const revision = draftRevision.current;
    setRewriteFailure(null);
    setRewriteCopyFeedback(null);
    setProposal(null);
    setRewriting(true);
    try {
      const next = await rewritePrompt(text);
      if (draftRevision.current === revision) setProposal(next);
    } catch (error) {
      if (draftRevision.current === revision) setRewriteFailure({ error });
    } finally {
      setRewriting(false);
    }
  }

  function chooseDraft(text: string) {
    updateDraft(text);
    inputRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!status || tooLarge || pending || !draft.trim()) return;

    setFailure(null);
    setResult(null);
    setCopyFeedback(null);
    setPending(true);
    try {
      const decision = await inspectText(draft);
      setResult(decision);
      if (decision.action === 'block') inputRef.current?.focus();
    } catch (error) {
      setFailure({ error });
      inputRef.current?.focus();
    } finally {
      setPending(false);
    }
  }

  const DecisionIcon = result ? decisionIcons[result.action] : null;
  const findings = result ? page.findings(result.findingCount, result.findingCount.toLocaleString(locale)) : '';
  const sanitizedText = result?.sanitizedText ?? null;

  async function copyText(text: string, setFeedback: (feedback: CopyFeedback) => void) {
    const revision = draftRevision.current;
    try {
      await navigator.clipboard.writeText(text);
      if (draftRevision.current === revision) setFeedback('copied');
    } catch {
      if (draftRevision.current === revision) setFeedback('copyFailed');
    }
  }

  return (
    <>
      <div className="page-heading">
        <h1 id="playground-title" tabIndex={-1}>{messages.playground}</h1>
        <p>{page.intro}</p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
        <form className="panel min-w-0" onSubmit={handleSubmit}>
          <div className="panel-heading flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="draft" className="flex items-center gap-2 font-semibold text-ink"><FileCode2 size={17} className="text-accent" aria-hidden="true" /> {page.draft}</label>
            <button
              type="button"
              className="button-secondary"
              disabled={pending}
              onClick={() => { updateDraft(page.sample); inputRef.current?.focus(); }}
            >
              {page.loadSample}
            </button>
          </div>
          <div className="p-4 sm:p-5">
            <div className="draft-editor">
              {flagged.size > 0 && (
                <div className="draft-mirror" ref={mirrorRef} aria-hidden="true">
                  {draft.split('\n').map((line, index) => (
                    <Fragment key={index}>
                      {index > 0 && '\n'}
                      {flagged.has(index + 1) ? <mark>{line}</mark> : line}
                    </Fragment>
                  ))}
                  {'\n'}
                </div>
              )}
              <textarea
                id="draft"
                ref={inputRef}
                className="draft-input"
                value={draft}
                onChange={(event) => updateDraft(event.target.value)}
                onScroll={syncMirror}
                readOnly={pending}
                spellCheck={false}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                data-gramm="false"
                aria-invalid={tooLarge}
                aria-describedby={tooLarge ? 'draft-size draft-error' : 'draft-size draft-live-status'}
                placeholder={page.placeholder}
              />
            </div>
            <p id="draft-live-status" role="status" className="mt-3 text-sm text-muted">
              {flagged.size > 0 ? page.flaggedLines(flagged.size)
                : liveScan === 'failed' ? page.liveUnavailable : status && !tooLarge ? page.liveReady : ''}
            </p>
            {flagged.size > 0 && (
              <ul aria-label={page.flaggedList} className="draft-findings">
                {[...flagged].map(([line, labels]) => (
                  <li key={line}>
                    <strong>{page.lineNumber(line.toLocaleString(locale))}</strong>
                    <span>{[...labels].join(' · ')}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span id="draft-size" className={`font-mono text-xs ${tooLarge ? 'text-blocked' : 'text-muted'}`}>
                {byteCount.toLocaleString(locale)}{status && ` / ${formattedLimit}`} {page.byteUnit}
              </span>
              <button
                type="button"
                className="button-secondary"
                disabled={pending || !draft}
                onClick={() => { updateDraft(''); inputRef.current?.focus(); }}
              >
                {page.clear}
              </button>
            </div>
            {tooLarge && (
              <p id="draft-error" role="alert" className="mt-3 text-sm text-blocked">
                {page.shorten}
              </p>
            )}
            {!status && (
              <p className="mt-3 text-sm text-muted">
                {runtimeLabel}. {page.openDesktop[0]}<code className="font-mono text-xs">pnpm dev</code>{page.openDesktop[1]}
              </p>
            )}
            <p role="status" className="mt-3 text-sm text-muted empty:sr-only">
              {rewriting ? rewrite.pending : proposal ? rewrite.ready
                : exceedsRewriteLimit && rewriteLimit !== undefined ? rewrite.limit(rewriteLimit.toLocaleString(locale)) : ''}
            </p>
            {rewriteMessage && <p role="alert" className="mt-3 text-sm text-blocked">{rewriteMessage}</p>}
          </div>
          <div className="panel-footer flex-wrap gap-2">
            {!draft.trim() ? (
              <button type="button" className="button-secondary" disabled={!status || pending || rewriting}
                onClick={() => { updateDraft(rewrite.exampleDraft); void handleRewrite(rewrite.exampleDraft); }}>
                <Sparkles size={17} aria-hidden="true" /> {rewrite.tryExample}
              </button>
            ) : (
              <button type="button" className="button-secondary" onClick={() => void handleRewrite()}
                disabled={!status || pending || rewriting || exceedsRewriteLimit}>
                <Sparkles size={17} aria-hidden="true" /> {rewrite.button}
              </button>
            )}
            <button type="submit" className="button-primary" disabled={!status || !draft.trim() || tooLarge || pending}>
              <ScanLine size={17} aria-hidden="true" />
              {pending ? page.inspecting : page.inspect}
            </button>
          </div>
        </form>

        <div className="panel min-w-0" aria-labelledby="result-title">
          <div className="panel-heading flex items-center gap-2">
            <ScanLine size={17} className="text-accent" aria-hidden="true" />
            <h2 id="result-title" className="font-semibold text-ink">{page.result}</h2>
          </div>
          <div className="result-body">
            <div className="sr-only" role="status">
              {pending ? page.checking : error || (result ? `${messages.actions[result.action]}. ${findings}.` : '')}
            </div>
            {pending ? (
              <div className="result-empty"><ScanLine size={24} aria-hidden="true" /><p>{page.checking}</p></div>
            ) : error ? (
              <div className="result-empty text-blocked"><CircleAlert size={24} aria-hidden="true" /><p>{error}</p></div>
            ) : result && DecisionIcon ? (
              <>
                <div className={`decision decision-${result.action}`}>
                  <DecisionIcon size={21} aria-hidden="true" />
                  <div>
                    <h3>{messages.actions[result.action]}</h3>
                    <p>{page.descriptions[result.action]}</p>
                  </div>
                </div>
                <p className="mt-4 font-mono text-xs text-muted">
                  {findings}
                </p>
                {sanitizedText !== null && (
                  <>
                    <div className="mt-5 mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-medium text-ink">{page.redacted}</h3>
                      <button type="button" className="button-secondary" onClick={() => void copyText(sanitizedText, setCopyFeedback)}>
                        <Copy size={15} aria-hidden="true" /> {page.copy}
                      </button>
                    </div>
                    <p role="status" className="mb-2 empty:sr-only text-xs text-muted">{copyFeedback && page[copyFeedback]}</p>
                    <pre className="output-text" tabIndex={0}>{sanitizedText}</pre>
                  </>
                )}
              </>
            ) : (
              <div className="result-empty">
                <span className="empty-icon"><ClipboardList size={23} aria-hidden="true" /></span>
                <p>{page.empty}</p>
              </div>
            )}
          </div>
        </div>
      </div>
      {proposal && (
        <section className="panel mt-4" aria-labelledby="rewrite-title">
          <h2 id="rewrite-title" ref={rewriteHeadingRef} tabIndex={-1} className="panel-heading scroll-mt-4 flex items-center gap-2 font-semibold">
            <Sparkles size={17} className="text-accent" aria-hidden="true" /> {rewrite.title}
          </h2>
          {proposal.inputRedacted && <p className="px-4 pt-4 text-sm text-muted sm:px-5">{rewrite.redacted}</p>}
          <div className="grid gap-4 p-4 md:grid-cols-2 sm:p-5">
            <div className="min-w-0">
              <h3 className="mb-2 text-sm font-medium">{rewrite.original}</h3>
              <pre className="output-text min-h-36" tabIndex={0}>{draft}</pre>
              <button type="button" className="button-secondary mt-3" onClick={() => chooseDraft(draft)}>{rewrite.keep}</button>
            </div>
            <div className="min-w-0">
              <h3 className="mb-2 text-sm font-medium">{rewrite.proposal}</h3>
              <pre className="output-text min-h-36" tabIndex={0}>{proposal.rewrittenText}</pre>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="button-primary" onClick={() => chooseDraft(proposal.rewrittenText)}>{rewrite.use}</button>
                <button type="button" className="button-secondary" onClick={() => void copyText(proposal.rewrittenText, setRewriteCopyFeedback)}>
                  <Copy size={15} aria-hidden="true" /> {rewrite.copy}
                </button>
              </div>
              <p role="status" className="mt-2 empty:sr-only text-xs text-muted">{rewriteCopyFeedback && rewrite[rewriteCopyFeedback]}</p>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
