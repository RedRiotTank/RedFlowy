import dayjs from 'dayjs';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  CalendarEvent,
  FieldType,
  parseSelectOptionCellData,
  useCalendarLayoutSetting,
  useCellSelector,
  useDatabaseContext,
  useFieldSelector,
  usePrimaryFieldId,
  useRowMetaSelector,
} from '@/application/database-yjs';
import { YjsDatabaseKey } from '@/application/types';
import Event from '@/components/database/components/calendar/event/Event';
import { Button } from '@/components/ui/button';
import { useCalendarEntryCreator } from '@/components/database/calendar/useCalendarEntryCreator';
import { CalendarTemplateEventContextMenu } from '@/components/database/components/context-menu/CalendarTemplateEventContextMenu';
import DatabaseRowContextMenu from '@/components/database/components/context-menu/DatabaseRowContextMenu';
import { AppContextMenuPosition } from '@/components/_shared/context-menu/AppContextMenu';

export const MonthCalendarInteractionContext = createContext<{
  onShowDay: (date: Date) => void;
} | null>(null);

export function MonthEvent({ event }: { event: CalendarEvent }) {
  const isVirtual = Boolean(event.virtualTemplate);
  const [rowId] = event.id.split(':');
  const primaryFieldId = usePrimaryFieldId();
  const cell = useCellSelector({ rowId: isVirtual ? '' : rowId, fieldId: primaryFieldId || '' });
  const { field: primaryField } = useFieldSelector(primaryFieldId || '');
  const meta = useRowMetaSelector(isVirtual ? '' : rowId);
  const navigateToRow = useDatabaseContext().navigateToRow;
  const layoutSetting = useCalendarLayoutSetting();
  const { createTemplateEntry } = useCalendarEntryCreator();
  const [busy, setBusy] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState<AppContextMenuPosition | null>(null);

  const title = useMemo(() => {
    if (isVirtual) return event.templateName || 'Untitled';
    if (!cell || cell.data === undefined || cell.data === null) return '';
    const fieldType = primaryField
      ? (Number(primaryField.get(YjsDatabaseKey.type)) as FieldType)
      : FieldType.RichText;

    if (
      primaryField &&
      (fieldType === FieldType.SingleSelect || fieldType === FieldType.MultiSelect)
    ) {
      const parsed = parseSelectOptionCellData(primaryField, String(cell.data));

      if (parsed) return parsed;
    }

    return Array.isArray(cell.data) ? cell.data.join(', ') : String(cell.data);
  }, [cell, event.templateName, isVirtual, primaryField]);

  const label = title.replace(/\s+/g, ' ').trim() || 'Untitled';

  const createFromTemplate = async () => {
    if (busy || !event.templatePageId) return;
    setBusy(true);
    try {
      const template = layoutSetting.documentTemplates.find(
        (item) => item.pageId === event.templatePageId
      ) || {
        id: event.templatePageId,
        pageId: event.templatePageId,
        name: event.templateName || 'Untitled',
      };

      await createTemplateEntry({
        date: event.start || new Date(),
        template,
        templateName: event.templateName || template.name,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOpen = async (e: { stopPropagation: () => void; preventDefault?: () => void }) => {
    e.stopPropagation();
    if (isVirtual) {
      await createFromTemplate();
      return;
    }

    navigateToRow?.(rowId);
  };

  return (
    <>
    <div
      role='button'
      tabIndex={0}
      title={label}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => void handleOpen(e)}
      onContextMenuCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenuPosition({ x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          void handleOpen(e);
        }
      }}
      className={`flex min-w-0 cursor-pointer items-center gap-1.5 truncate rounded-200 border border-border-primary bg-background-primary px-1.5 py-[2px] text-[11px] leading-4 text-text-primary shadow-xs transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick ${busy ? 'opacity-60' : ''}`}
    >
      {isVirtual ? (
        <span className='shrink-0 text-[10px] text-text-tertiary'>◆</span>
      ) : meta?.icon ? (
        <span className='shrink-0 text-xs leading-none'>{meta.icon}</span>
      ) : (
        <span className='h-1.5 w-1.5 shrink-0 rounded-full bg-fill-theme-thick' />
      )}
      <span className='min-w-0 flex-1 truncate'>{label}</span>
    </div>
    {contextMenuPosition && isVirtual && event.templatePageId && (
      <CalendarTemplateEventContextMenu
        templatePageId={event.templatePageId}
        position={contextMenuPosition}
        onClose={() => setContextMenuPosition(null)}
        onCreatePage={() => void createFromTemplate()}
      />
    )}
    {contextMenuPosition && !isVirtual && rowId && (
      <DatabaseRowContextMenu
        rowId={rowId}
        position={contextMenuPosition}
        onClose={() => setContextMenuPosition(null)}
      />
    )}
    </>
  );
}

export function MonthShowMore({
  slotDate,
  count,
}: {
  slotDate: Date;
  count: number;
}) {
  const context = useContext(MonthCalendarInteractionContext);

  return (
    <button
      type='button'
      title={`Show all ${count} pages`}
      aria-label={`Show all ${count} pages`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        context?.onShowDay(slotDate);
      }}
      className='flex w-full items-center justify-center gap-1 rounded-200 py-[1px] text-xs font-medium text-text-action transition-colors hover:bg-fill-content-hover'
    >
      <span>...</span>
      <span className='text-[10px] text-text-secondary'>{count}</span>
    </button>
  );
}

export function DayEventsPanel({
  date,
  events,
  onClose,
}: {
  date: Date;
  events: CalendarEvent[];
  onClose: () => void;
}) {
  const day = dayjs(date);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const dayEvents = useMemo(
    () =>
      events
        .filter((event) => event.start && dayjs(event.start).isSame(day, 'day'))
        .sort((a, b) => (a.start && b.start ? a.start.getTime() - b.start.getTime() : 0)),
    [day, events]
  );

  return createPortal(
    <div
      className='fixed inset-0 z-[210] flex items-start justify-center bg-black/20 p-6'
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        data-testid='calendar-day-events'
        className='flex max-h-[75vh] w-full max-w-[380px] flex-col gap-3 overflow-hidden rounded-500 border border-border-primary bg-background-primary p-3 text-text-primary shadow-menu'
      >
        <div className='flex items-center justify-between gap-3'>
          <div className='text-sm font-medium'>{day.format('dddd, MMM D, YYYY')}</div>
          <Button variant='ghost' size='sm' onClick={onClose}>
            Close
          </Button>
        </div>
        <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto'>
          {dayEvents.length === 0 ? (
            <div className='py-4 text-center text-sm text-text-secondary'>No pages</div>
          ) : (
            dayEvents.map((event) => (
              <div
                key={event.id}
                onClick={(eventClick) => eventClick.stopPropagation()}
                onMouseDown={(eventClick) => eventClick.stopPropagation()}
              >
                <Event event={event} />
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
