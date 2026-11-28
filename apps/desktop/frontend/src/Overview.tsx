import { ArrowDown, ArrowRight, Braces, Chrome, Cpu, FileText, ScanLine, ShieldCheck } from 'lucide-react';
import type { DesktopStatus } from './desktop-api';

const flow = [
  { label: 'Draft', icon: FileText },
  { label: 'Rust Core', icon: Cpu },
  { label: 'Decision', icon: ShieldCheck },
];

export function Overview({ status, runtimeLabel, openPlayground }: {
  status: DesktopStatus | null;
  runtimeLabel: string;
  openPlayground: () => void;
}) {
  return (
    <>
      <div className="page-heading">
        <h1 id="overview-title" tabIndex={-1}>Overview</h1>
        <p>Inspect troubleshooting text locally before sharing it.</p>
      </div>

      <div className="overview-hero">
        <div className="min-w-0 p-6 sm:p-8 lg:p-9">
          <span className="feature-icon"><ScanLine size={23} aria-hidden="true" /></span>
          <h2 className="mt-5 text-[clamp(1.65rem,3vw,2.35rem)] leading-tight font-semibold tracking-[-.04em] text-ink">
            Check a draft
          </h2>
          <p className="mt-3 max-w-[37ch] text-sm leading-relaxed text-muted">
            Paste a log or configuration excerpt. The Rust harness checks supported fields for
            API keys, tokens, and passwords, along with email addresses and private key headers.
          </p>
          <button type="button" className="button-primary mt-6" onClick={openPlayground}>
            Open playground <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="flow-area" aria-label="Local inspection flow">
          <ol className="flow-card">
            {flow.map(({ label, icon: Icon }, index) => (
              <li key={label}>
                {index > 0 && <ArrowDown className="flow-arrow" size={15} aria-hidden="true" />}
                <div className={`flow-node ${index === 1 ? 'flow-core' : ''}`}>
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="mt-7 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <article className="detail-card">
          <Cpu size={20} className="text-accent" aria-hidden="true" />
          <h2>Inspection engine</h2>
          <p>{runtimeLabel}</p>
        </article>
        <article className="detail-card">
          <Chrome size={20} className="text-warning" aria-hidden="true" />
          <h2>Chrome protection</h2>
          <details className="mt-2 text-sm text-muted">
            <summary className="cursor-pointer text-accent">Set up Chrome protection</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-4">
              <li>Run <code>pnpm chatgpt:setup</code> from the VEILOX repository.</li>
              <li>At <code>chrome://extensions</code>, use Developer mode and Load unpacked to select
                <code className="ml-1 break-all">apps/extension/stage-2</code>.</li>
              <li>Reload ChatGPT and look for the VEILOX badge to confirm the scanner connection.
                Try a synthetic draft with Send and Enter to verify the composer.</li>
            </ol>
          </details>
        </article>
        <article className="detail-card">
          <Braces size={20} className="text-accent" aria-hidden="true" />
          <h2>Input budget</h2>
          <p>{status ? `${status.maxInputBytes / 1024} KiB · UTF-8 text` : 'Available in the desktop app'}</p>
        </article>
      </div>
    </>
  );
}
