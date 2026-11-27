import { invoke, isTauri } from '@tauri-apps/api/core';

export type DesktopStatus = {
  version: string;
  maxInputBytes: number;
};

export type InspectionAction = 'allow' | 'redact' | 'block';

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

export function inspectionErrorMessage(error: unknown, maxInputBytes: number): string {
  switch (error) {
    case 'input_too_large':
      return `Use at most ${maxInputBytes.toLocaleString()} bytes of UTF-8 text.`;
    case 'verification_failed':
      return 'The redacted result could not be verified. Edit the draft and try again.';
    default:
      return 'The local inspection could not complete. Try again.';
  }
}
