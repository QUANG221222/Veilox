import { invoke, isTauri } from '@tauri-apps/api/core';

export type DesktopStatus = {
  version: string;
  maxInputBytes: number;
};

export type InspectionAction = 'allow' | 'redact' | 'block';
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

export function loadManagement(): Promise<ManagementState> {
  return invoke('load_management');
}

export function savePolicy(expectedRevision: number, emailAction: EmailAction): Promise<PolicyState> {
  return invoke('save_policy', { expectedRevision, emailAction });
}

export function purgeHistory(): Promise<void> {
  return invoke('purge_history');
}

export function inspectionErrorMessage(error: unknown, maxInputBytes: number): string {
  switch (error) {
    case 'input_too_large':
      return `Use at most ${maxInputBytes.toLocaleString()} bytes of UTF-8 text.`;
    case 'verification_failed':
      return 'The redacted result could not be verified. Edit the draft and try again.';
    case 'stale_policy':
      return 'The policy changed during this action. Reload the current settings and try again.';
    case 'unsupported_storage':
      return 'The database belongs to another application or version. Use the matching VEILOX version.';
    case 'storage_unavailable':
      return 'VEILOX could not access local storage. Try again.';
    default:
      return 'The local inspection could not complete. Try again.';
  }
}
