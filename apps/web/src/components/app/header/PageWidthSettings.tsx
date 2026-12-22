import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { View, ViewIconType } from '@/application/types';
import { useAppHandlers } from '@/components/app/app.hooks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  clampDocumentWidth,
  DEFAULT_DOCUMENT_WIDTH,
  DocumentWidthMode,
  getDocumentWidthSetting,
  MAX_DOCUMENT_WIDTH,
  MIN_DOCUMENT_WIDTH,
} from '@/utils/document-width';

function PageWidthSettings({ view }: { view: View }) {
  const { updatePage } = useAppHandlers();
  const persisted = useMemo(() => getDocumentWidthSetting(view.extra), [view.extra]);
  const [mode, setMode] = useState<DocumentWidthMode>(persisted.mode);
  const [width, setWidth] = useState<number>(persisted.width);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMode(persisted.mode);
    setWidth(persisted.width);
  }, [persisted.mode, persisted.width, view.view_id]);

  const persist = useCallback(
    async (nextMode: DocumentWidthMode, nextWidth: number) => {
      if (!updatePage) return;
      const normalizedWidth = clampDocumentWidth(nextWidth);

      setSaving(true);
      try {
        await updatePage(view.view_id, {
          name: view.name || '',
          icon: view.icon || { ty: ViewIconType.Emoji, value: '' },
          extra: {
            ...(view.extra || {}),
            document_width: {
              mode: nextMode,
              width: normalizedWidth,
            },
          },
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (e: any) {
        toast.error(e?.message || 'Could not update page width');
        setMode(persisted.mode);
        setWidth(persisted.width);
      } finally {
        setSaving(false);
      }
    },
    [persisted.mode, persisted.width, updatePage, view.extra, view.icon, view.name, view.view_id]
  );

  const selectMode = (nextMode: DocumentWidthMode) => {
    setMode(nextMode);
    void persist(nextMode, width);
  };

  const commitWidth = () => {
    const normalized = clampDocumentWidth(width);

    setWidth(normalized);
    if (mode !== 'custom' || normalized === persisted.width) return;
    void persist('custom', normalized);
  };

  const options: { value: DocumentWidthMode; label: string }[] = [
    { value: 'default', label: 'Default' },
    { value: 'full', label: 'Full width' },
    { value: 'custom', label: 'Custom' },
  ];

  return (
    <div
      className={'flex flex-col gap-2 px-2 py-1.5 text-sm'}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className={'flex items-center justify-between gap-3'}>
        <span className={'font-medium text-text-primary'}>Page width</span>
        <span className={'text-xs text-text-tertiary'}>
          {mode === 'full' ? 'Full width' : mode === 'custom' ? `${width}px` : `${DEFAULT_DOCUMENT_WIDTH}px`}
        </span>
      </div>
      <div className={'grid grid-cols-3 gap-1'}>
        {options.map((option) => (
          <button
            key={option.value}
            type={'button'}
            disabled={saving}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              selectMode(option.value);
            }}
            className={`h-7 rounded-300 border px-2 text-xs font-medium transition-colors ${
              mode === option.value
                ? 'border-border-theme-thick bg-fill-theme-select text-text-primary'
                : 'border-border-primary bg-fill-content text-text-secondary hover:bg-fill-content-hover'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {mode === 'custom' && (
        <div className={'flex flex-col gap-2 rounded-300 border border-border-primary p-2'}>
          <input
            type={'range'}
            min={MIN_DOCUMENT_WIDTH}
            max={MAX_DOCUMENT_WIDTH}
            step={10}
            value={width}
            onChange={(e) => setWidth(Number(e.target.value))}
            onPointerUp={commitWidth}
            onTouchEnd={commitWidth}
            onKeyUp={(e) => {
              if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
                commitWidth();
              }
            }}
            className={'w-full cursor-pointer accent-fill-theme-thick'}
          />
          <div className={'flex items-center gap-1.5'}>
            <Input
              type={'number'}
              size={'sm'}
              min={MIN_DOCUMENT_WIDTH}
              max={MAX_DOCUMENT_WIDTH}
              value={width}
              onChange={(e) => setWidth(Number(e.target.value) || DEFAULT_DOCUMENT_WIDTH)}
              onBlur={commitWidth}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitWidth();
                }
              }}
              className={'h-7 w-[84px] text-xs'}
            />
            <span className={'text-xs text-text-secondary'}>px</span>
            <Button
              type={'button'}
              size={'sm'}
              variant={'outline'}
              loading={saving}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                commitWidth();
              }}
              className={'ml-auto h-7'}
            >
              Apply
            </Button>
          </div>
          <div className={'text-[11px] text-text-tertiary'}>
            {MIN_DOCUMENT_WIDTH}–{MAX_DOCUMENT_WIDTH} px. The content stays centered and adapts on smaller screens.
          </div>
        </div>
      )}
    </div>
  );
}

export default PageWidthSettings;
