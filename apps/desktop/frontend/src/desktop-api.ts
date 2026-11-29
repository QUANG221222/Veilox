import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Messages } from './i18n';

export type DesktopStatus = {
  version: string;
  maxInputBytes: number;
  maxRewriteInputBytes: number;
  externalPromptMonitor: boolean;
};

export type InspectionAction = 'allow' | 'redact' | 'block';
export type LineFinding = {
  line: number;
  ruleId:
    | 'pii.email'
    | 'credential.private_key_header'
    | 'credential.api_key_assignment'
    | 'credential.token_assignment'
    | 'credential.bearer_authorization'
    | 'credential.password_assignment';
};
export type EmailAction = 'redact' | 'block';

export type PolicyState = { revision: number; emailAction: EmailAction };
export type HistoryEntry = {
  timestampSeconds: number;
  source: 'desktop' | 'chrome';
  action: InspectionAction;
  findingCount: number;
  policyRevision: number;
};
export type ManagementState = { policy: PolicyState; history: HistoryEntry[] };

export type InspectionResult = {
  action: InspectionAction;
  findingCount: number;
  sanitizedText: string | null;
};

export const isDesktop = isTauri();

export function getDesktopStatus(): Promise<DesktopStatus> {
  return invoke('desktop_status');
}

export function inspectText(text: string): Promise<InspectionResult> {
  return invoke('inspect_text', { text });
}

export function inspectLines(text: string): Promise<LineFinding[]> {
  return invoke('inspect_lines', { text });
}

export type RewriteResult = { rewrittenText: string; inputRedacted: boolean };

export function rewritePrompt(text: string): Promise<RewriteResult> {
  return invoke('rewrite_prompt', { text });
}

export type PromptMonitorStatus = {
  state: 'idle' | 'arming' | 'chosen' | 'watching' | 'paused' | 'noTarget' | 'tooLarge' | 'unavailable' | 'unsupported';
  program: string | null;
  seconds: number;
  lines: LineFinding[];
  truncated: boolean;
  locale: string;
};

export function getPromptMonitorStatus(): Promise<PromptMonitorStatus> {
  return invoke('prompt_monitor_status');
}

export function controlPromptMonitor(action: 'arm' | 'confirm' | 'stop', locale: string): Promise<void> {
  return invoke('prompt_monitor_control', { action, locale });
}

export function loadManagement(): Promise<ManagementState> {
  return invoke('load_management');
}

export function savePolicy(expectedRevision: number, emailAction: EmailAction): Promise<PolicyState> {
  return invoke('save_policy', { expectedRevision, emailAction });
}

export function purgeHistory(): Promise<void> {
  return invoke('purge_history');
}

export function inspectionErrorMessage(error: unknown, formattedLimit: string, messages: Messages): string {
  switch (error) {
    case 'input_too_large':
      return messages.playgroundPage.inputTooLarge(formattedLimit);
    case 'verification_failed':
      return messages.playgroundPage.verificationFailed;
    case 'stale_policy':
      return messages.stalePolicy;
    case 'unsupported_storage':
      return messages.unsupportedStorage;
    case 'storage_unavailable':
      return messages.storageUnavailable;
    default:
      return messages.playgroundPage.inspectionFailed;
  }
}
