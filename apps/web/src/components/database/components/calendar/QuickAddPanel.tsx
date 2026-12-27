import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

import {
  useCalendarLayoutSetting,
  useDatabaseContext,
} from '@/application/database-yjs';
import { ReactComponent as DocIcon } from '@/assets/icons/doc.svg';
import { useCalendarEntryCreator } from '@/components/database/calendar/useCalendarEntryCreator';
import { cn } from '@/lib/utils';

interface QuickAddPanelProps {
  date: Date;
  includeTime: boolean;
  position: { x: number; y: number };
  dateFieldId?: string;
  onClose: () => void;
}

export function QuickAddPanel({
  date,
  includeTime,
  position,
  onClose,
}: QuickAddPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const layoutSetting = useCalendarLayoutSetting();
  const { onRendered } = useDatabaseContext();
  const { createTemplateEntry, createEmptyEntry } = useCalendarEntryCreator();
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const templates = layoutSetting.documentTemplates;

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const panelWidth = 300;
  const maxPanelHeight = Math.min(440, window.innerHeight - 24);
  const left = Math.max(12, Math.min(position.x, window.innerWidth - panelWidth - 12));
  const top = Math.max(12, Math.min(position.y, window.innerHeight - maxPanelHeight - 12));
  const dateLabel = dayjs(date).format(includeTime ? 'MMM D, YYYY HH:mm' : 'MMM D, YYYY');

  const handleCreateEmpty = async () => {
    if (loadingId) return;
    setLoadingId('__empty__');
    try {
      await createEmptyEntry({ date, includeTime });
      onRendered?.();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to add page');
    } finally {
      setLoadingId(null);
    }
  };

  const handleCreateTemplate = async (templateId: string) => {
    if (loadingId) return;
    const template = templates.find((item) => item.id === templateId);

    if (!template) return;
    setLoadingId(templateId);
    try {
      await createTemplateEntry({
        date,
        includeTime,
        template,
        templateName: template.name,
      });
      onRendered?.();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to add page from template');
    } finally {
      setLoadingId(null);
    }
  };

  return createPortal(
    <div
      ref={panelRef}
      data-testid='calendar-quick-add'
      style={{ left, top, width: panelWidth, maxHeight: maxPanelHeight }}
      className='fixed z-[200] overflow-y-auto rounded-400 border border-border-primary bg-background-primary p-3 text-text-primary shadow-menu'
      onClick={(e) => e.stopPropagation()}
    >
      <div className='mb-2 flex items-center justify-between gap-2'>
        <div className='text-sm font-medium'>Add page</div>
        <div className='truncate text-xs text-text-secondary'>{dateLabel}</div>
      </div>

      <div className='mb-2 rounded-200 bg-fill-content px-2 py-1 text-xs text-text-secondary'>
        Date: {dateLabel}
      </div>

      <div className='flex flex-col gap-1.5'>
        <button
          type='button'
          disabled={Boolean(loadingId)}
          onClick={() => void handleCreateEmpty()}
          className={cn(
            'flex w-full items-center gap-2 rounded-300 border border-border-primary px-2.5 py-2 text-left text-sm text-text-primary transition-colors hover:bg-fill-content-hover disabled:opacity-50'
          )}
        >
          <span className='flex h-6 w-6 shrink-0 items-center justify-center rounded-200 bg-fill-content text-text-secondary'>
            <DocIcon className='h-4 w-4' />
          </span>
          <span className='min-w-0 flex-1'>
            <span className='block truncate font-medium'>
              {loadingId === '__empty__' ? 'Creating...' : 'Empty page'}
            </span>
            <span className='block text-xs text-text-secondary'>Blank page with no template</span>
          </span>
        </button>

        {templates.map((template) => (
          <button
            key={template.id}
            type='button'
            disabled={Boolean(loadingId)}
            onClick={() => void handleCreateTemplate(template.id)}
            className='flex w-full items-center gap-2 rounded-300 border border-border-primary px-2.5 py-2 text-left text-sm text-text-primary transition-colors hover:bg-fill-content-hover disabled:opacity-50'
          >
            <span className='flex h-6 w-6 shrink-0 items-center justify-center rounded-200 bg-fill-content text-text-secondary'>
              <DocIcon className='h-4 w-4' />
            </span>
            <span className='min-w-0 flex-1'>
              <span className='block truncate font-medium'>
                {loadingId === template.id
                  ? 'Creating...'
                  : template.name || 'Untitled template'}
              </span>
              <span className='block text-xs text-text-secondary'>Use template</span>
            </span>
            {template.defaultForAllDays && (
              <span className='shrink-0 text-[10px] text-text-tertiary'>default</span>
            )}
          </button>
        ))}
      </div>
    </div>,
    document.body
  );
}

export default QuickAddPanel;
