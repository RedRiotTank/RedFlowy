import { ViewExtra } from '@/application/types';

export type DocumentWidthMode = 'default' | 'full' | 'custom';

export interface DocumentWidthSetting {
  mode: DocumentWidthMode;
  width: number;
}

export const DEFAULT_DOCUMENT_WIDTH = 952;
export const MIN_DOCUMENT_WIDTH = 360;
export const MAX_DOCUMENT_WIDTH = 2400;

export function clampDocumentWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_DOCUMENT_WIDTH;
  return Math.round(Math.min(MAX_DOCUMENT_WIDTH, Math.max(MIN_DOCUMENT_WIDTH, width)));
}

export function getDocumentWidthSetting(extra?: ViewExtra | null): DocumentWidthSetting {
  const raw = (extra as (ViewExtra & {
    document_width?: {
      mode?: DocumentWidthMode;
      width?: number;
    };
  }) | null | undefined)?.document_width;

  const mode: DocumentWidthMode =
    raw?.mode === 'full' || raw?.mode === 'custom' || raw?.mode === 'default' ? raw.mode : 'default';

  return {
    mode,
    width: clampDocumentWidth(Number(raw?.width) || DEFAULT_DOCUMENT_WIDTH),
  };
}

export function getDocumentContentWidth(setting: DocumentWidthSetting): number | 'full' {
  if (setting.mode === 'full') return 'full';
  if (setting.mode === 'custom') return clampDocumentWidth(setting.width);
  return DEFAULT_DOCUMENT_WIDTH;
}
