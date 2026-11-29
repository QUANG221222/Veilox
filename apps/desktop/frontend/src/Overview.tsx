import { useState } from 'react';
import { ArrowRight, ChevronDown, FileCode2, Globe2, Monitor, ScanLine, ShieldAlert } from 'lucide-react';
import { inspectText, inspectionErrorMessage, isDesktop } from './desktop-api';
import type { DesktopStatus, InspectionResult } from './desktop-api';
import type { Messages } from './i18n';

const sampleLog = [
  'level=error event=db.connect',
  'message="connection refused"',
  'DB_PASSWORD=fixture-db-password',
];

type DemoScan =
  | { state: 'idle' | 'pending' }
  | { state: 'complete'; result: InspectionResult }
  | { state: 'failed'; error: unknown };

export function Overview({ status, runtimeLabel, openPlayground, messages }: {
  status: DesktopStatus | null;
  runtimeLabel: string;
  openPlayground: () => void;
  messages: Messages;
}) {
  const [demo, setDemo] = useState<DemoScan>({ state: 'idle' });
  const page = messages.overviewPage;
  const action = demo.state === 'complete' ? demo.result.action : null;
  const blocked = action === 'block';
  let feedback = isDesktop ? runtimeLabel : page.demoDesktop;
  if (action) {
    feedback = blocked ? page.passwordDetected : messages.playgroundPage.descriptions[action];
  } else if (demo.state === 'pending') {
    feedback = messages.playgroundPage.checking;
  } else if (demo.state === 'failed' && status) {
    feedback = inspectionErrorMessage(demo.error, String(status.maxInputBytes), messages);
  } else if (status) {
    feedback = page.demoReady;
  }

  async function scanSample() {
    if (!status || demo.state === 'pending') return;
    setDemo({ state: 'pending' });
    try {
      const result = await inspectText(sampleLog.join('\n'));
      setDemo({ state: 'complete', result });
    } catch (error) {
      setDemo({ state: 'failed', error });
    }
  }

  return (
    <>
      <div className="page-heading">
        <h1 id="overview-title" tabIndex={-1}>{messages.overview}</h1>
      </div>

      <section className="overview-hero" aria-labelledby="overview-inspect">
        <div className="hero-copy">
          <h2 id="overview-inspect">{page.headline[0]}<br />{page.headline[1]}<span>.</span></h2>
          <p>{page.intro}</p>
          <button type="button" className="hero-link" onClick={openPlayground}>
            {page.open} <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
        <figure className="inspection-preview">
          <figcaption><FileCode2 size={17} aria-hidden="true" /><span>{page.sample}</span><span className="ml-auto font-mono text-xs">server.log</span></figcaption>
          <div className="preview-code">
            {sampleLog.map((line) => (
              <div key={line} className={blocked && line.startsWith('DB_PASSWORD=') ? 'preview-flag' : undefined}>
                {line}
              </div>
            ))}
          </div>
          <div className="preview-result">
            <div role="status" className="flex items-start gap-2.5">
              {blocked && <span className="preview-result-icon"><ShieldAlert size={19} aria-hidden="true" /></span>}
              <div>
                {action && <strong className={blocked ? 'preview-blocked' : undefined}>{messages.actions[action]}</strong>}
                <div>{feedback}</div>
              </div>
            </div>
            <button type="button" className="button-primary hero-action" onClick={() => void scanSample()} disabled={!status || demo.state === 'pending'}>
              <ScanLine size={17} aria-hidden="true" />
              {demo.state === 'pending' ? messages.playgroundPage.inspecting : page.tryNow}
            </button>
          </div>
        </figure>
      </section>

      <section className="mt-8" aria-labelledby="coverage-title">
        <h2 id="coverage-title" className="section-title">{page.coverage}</h2>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <article className="coverage-card">
            <div className="coverage-heading">
              <span className="surface-icon"><Monitor size={19} aria-hidden="true" /></span>
              <div><h3>{page.desktopTitle}</h3><p>{page.desktopScope}</p></div>
            </div>
            <p>{page.desktopDetails}</p>
            {status && <p className="coverage-meta">{page.draftLimit(String(status.maxInputBytes / 1024))}</p>}
          </article>
          <article className="coverage-card">
            <div className="coverage-heading">
              <span className="surface-icon"><Globe2 size={19} aria-hidden="true" /></span>
              <div><h3>{page.chromeTitle}</h3><p>{page.chromeScope}</p></div>
            </div>
            <p>{page.chromeDetails}</p>
            <details className="setup-details">
              <summary>{page.setup} <ChevronDown size={15} aria-hidden="true" /></summary>
              <ol>
                <li>{page.setupRun[0]}<code>pnpm chatgpt:setup</code>{page.setupRun[1]}</li>
                <li>{page.setupLoad[0]}<code>chrome://extensions</code>{page.setupLoad[1]}<code>apps/extension/stage-2</code>{page.setupLoad[2]}</li>
                <li>{page.setupVerify}</li>
              </ol>
            </details>
          </article>
        </div>
      </section>
    </>
  );
}
