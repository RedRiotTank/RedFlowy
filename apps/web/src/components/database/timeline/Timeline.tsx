import dayjs, { Dayjs } from 'dayjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  TimelineZoomLevel,
  getCell,
  useCellSelector,
  useDatabase,
  useDatabaseContext,
  useDatabaseView,
  useFieldsSelector,
  usePrimaryFieldId,
  useReadOnly,
  useRowDocMap,
  useRowOrdersSelector,
  useTimelineLayoutSetting,
} from '@/application/database-yjs';
import { DateTimeCell } from '@/application/database-yjs/cell.type';
import { parseYDatabaseCellToCell } from '@/application/database-yjs/cell.parse';
import { useNewRowDispatch, useUpdateTimelineLayoutSettingDispatch } from '@/application/database-yjs/dispatch';
import { FieldId, RowId, YDoc, YjsDatabaseKey, YjsEditorKey } from '@/application/types';
import { ReactComponent as DownArrow } from '@/assets/icons/alt_arrow_down.svg';
import { ReactComponent as LeftArrow } from '@/assets/icons/alt_arrow_left.svg';
import { ReactComponent as RightArrow } from '@/assets/icons/alt_arrow_right.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { AppContextMenuPosition } from '@/components/_shared/context-menu/AppContextMenu';
import { Cell } from '@/components/database/components/cell';
import DatabaseRowContextMenu from '@/components/database/components/context-menu/DatabaseRowContextMenu';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemTick,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

const ROW_HEIGHT = 42;
const HEADER_HEIGHT = 44;
const LEFT_WIDTH = 280;

interface TimelineRow {
  rowId: string;
  start?: Dayjs;
  end?: Dayjs;
  includeTime?: boolean;
  hasRange?: boolean;
}

interface TimelineColumn {
  start: Dayjs;
  end: Dayjs;
  label: string;
  subLabel?: string;
}

const ZOOM_LABELS: Record<TimelineZoomLevel, string> = {
  [TimelineZoomLevel.Day]: 'Day',
  [TimelineZoomLevel.Week]: 'Week',
  [TimelineZoomLevel.Month]: 'Month',
  [TimelineZoomLevel.Quarter]: 'Quarter',
};

function pxPerDayForZoom(zoom: TimelineZoomLevel) {
  switch (zoom) {
    case TimelineZoomLevel.Day:
      return 40;
    case TimelineZoomLevel.Week:
      return 14;
    case TimelineZoomLevel.Quarter:
      return 1.8;
    case TimelineZoomLevel.Month:
    default:
      return 4.5;
  }
}

function unitForZoom(zoom: TimelineZoomLevel): dayjs.ManipulateType {
  switch (zoom) {
    case TimelineZoomLevel.Day:
      return 'day';
    case TimelineZoomLevel.Week:
      return 'week';
    case TimelineZoomLevel.Quarter:
      return 'month';
    case TimelineZoomLevel.Month:
    default:
      return 'month';
  }
}

function alignStart(date: Dayjs, zoom: TimelineZoomLevel) {
  switch (zoom) {
    case TimelineZoomLevel.Day:
      return date.startOf('day');
    case TimelineZoomLevel.Week:
      return date.startOf('week');
    case TimelineZoomLevel.Quarter:
      return date.startOf('month').month(Math.floor(date.month() / 3) * 3);
    case TimelineZoomLevel.Month:
    default:
      return date.startOf('month');
  }
}

function nextColumnStart(date: Dayjs, zoom: TimelineZoomLevel) {
  if (zoom === TimelineZoomLevel.Quarter) return date.add(3, 'month');
  if (zoom === TimelineZoomLevel.Month) return date.add(1, 'month');
  if (zoom === TimelineZoomLevel.Week) return date.add(1, 'week');
  return date.add(1, 'day');
}

function buildColumns(rangeStart: Dayjs, rangeEnd: Dayjs, zoom: TimelineZoomLevel): TimelineColumn[] {
  const columns: TimelineColumn[] = [];
  let cursor = rangeStart;
  let guard = 0;

  while (cursor.isBefore(rangeEnd, 'day') && guard < 2000) {
    const next = nextColumnStart(cursor, zoom);
    let label = '';
    let subLabel: string | undefined;

    if (zoom === TimelineZoomLevel.Day) {
      label = cursor.format('D');
      subLabel = cursor.format('ddd');
    } else if (zoom === TimelineZoomLevel.Week) {
      label = cursor.format('MMM D');
    } else if (zoom === TimelineZoomLevel.Month) {
      label = cursor.format('MMM');
      subLabel = cursor.format('YYYY');
    } else {
      label = `Q${Math.floor(cursor.month() / 3) + 1}`;
      subLabel = cursor.format('YYYY');
    }

    columns.push({ start: cursor, end: next, label, subLabel });
    cursor = next;
    guard += 1;
  }

  return columns;
}

function parseDateValue(value: DateTimeCell | undefined) {
  if (!value || !value.data) return null;
  const toDate = (timestamp: string) => {
    const parsed = timestamp.length === 10 ? dayjs.unix(Number(timestamp)) : dayjs(timestamp);

    return parsed.isValid() ? parsed : null;
  };
  const start = toDate(String(value.data));

  if (!start) return null;
  const end = value.endTimestamp && value.isRange ? toDate(String(value.endTimestamp)) : start;

  if (!end) return { start, end: start };

  return { start, end: end.isBefore(start) ? start : end };
}

function useTimelineRows(fieldId: string): TimelineRow[] {
  const rows = useRowDocMap();
  const rowOrders = useRowOrdersSelector();
  const [clock, setClock] = useState(0);

  useEffect(() => {
    if (!rows) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleUpdate = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        setClock((prev) => prev + 1);
      }, 80);
    };

    const observed = Object.values(rows).map((rowDoc: YDoc) => {
      const sharedRoot = rowDoc.getMap(YjsEditorKey.data_section);

      sharedRoot.observeDeep(scheduleUpdate);
      return sharedRoot;
    });

    return () => {
      if (timer) clearTimeout(timer);
      observed.forEach((sharedRoot) => sharedRoot.unobserveDeep(scheduleUpdate));
    };
  }, [rows]);

  return useMemo(() => {
    if (!rowOrders) return [];

    return rowOrders.map((row) => {
      if (!fieldId || !rows) return { rowId: row.id };

      const cell = getCell(row.id, fieldId, rows);
      const parsed = cell ? parseDateValue(parseYDatabaseCellToCell(cell) as DateTimeCell) : null;

      if (!parsed) return { rowId: row.id };
      return {
        rowId: row.id,
        start: parsed.start,
        end: parsed.end,
        hasRange: parsed.end.isAfter(parsed.start, 'day'),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock, fieldId, rowOrders, rows]);
}

function TimelineRowTitleCell({ rowId, primaryFieldId }: { rowId: RowId; primaryFieldId?: FieldId }) {
  const cell = useCellSelector({ rowId, fieldId: primaryFieldId || '' });

  if (!primaryFieldId) return <span className='truncate text-xs text-text-tertiary'>{rowId}</span>;

  return (
    <div className='min-w-0 flex-1 truncate [&_.text-cell]:!w-full [&_.text-cell]:!truncate [&_.text-cell]:!text-[13px] [&_.text-cell]:!font-medium [&_.text-cell]:!text-text-primary'>
      <Cell cell={cell} readOnly rowId={rowId} fieldId={primaryFieldId} wrap={false} />
    </div>
  );
}

export function Timeline() {
  const { t } = useTranslation();
  const database = useDatabase();
  const { navigateToRow, paddingStart, paddingEnd, isDocumentBlock, onRendered } =
    useDatabaseContext();
  const readOnly = useReadOnly();
  const onNewRow = useNewRowDispatch();
  const settings = useTimelineLayoutSetting();
  const updateTimeline = useUpdateTimelineLayoutSettingDispatch();
  const primaryFieldId = usePrimaryFieldId();
  const fields = useFieldsSelector();
  const scrollRef = useRef<HTMLDivElement>(null);
  const didInitialScroll = useRef(false);
  const [contextMenu, setContextMenu] = useState<{ rowId: string; position: AppContextMenuPosition } | null>(null);

  const dateFields = useMemo(() => {
    const allFields = database?.get(YjsDatabaseKey.fields);

    if (!allFields) return [];
    return Array.from(allFields.entries())
      .filter(([, field]) => Number(field.get(YjsDatabaseKey.type)) === FieldType.DateTime)
      .map(([id]) => ({ id, name: String(allFields.get(id)?.get(YjsDatabaseKey.name) || 'Date') }));
  }, [database]);

  const dateFieldId = useMemo(() => {
    if (!dateFields.length) return '';
    if (settings.fieldId && dateFields.some((field) => field.id === settings.fieldId)) {
      return settings.fieldId;
    }
    return dateFields[0].id;
  }, [dateFields, settings.fieldId]);

  const rows = useTimelineRows(dateFieldId);
  const zoom = settings.zoomLevel;
  const pxPerDay = pxPerDayForZoom(zoom);

  const { rangeStart, rangeEnd, columns } = useMemo(() => {
    const today = dayjs().startOf('day');
    const dated = rows.filter((row) => row.start && row.end);
    let minDate = dated.length ? dated.reduce((min, row) => (row.start!.isBefore(min) ? row.start! : min), dated[0].start!) : today;
    let maxDate = dated.length ? dated.reduce((max, row) => (row.end!.isAfter(max) ? row.end! : max), dated[0].end!) : today;

    const padBack: [number, dayjs.ManipulateType] =
      zoom === TimelineZoomLevel.Day
        ? [7, 'day']
        : zoom === TimelineZoomLevel.Week
        ? [2, 'week']
        : zoom === TimelineZoomLevel.Month
        ? [1, 'month']
        : [3, 'month'];
    const padForward: [number, dayjs.ManipulateType] =
      zoom === TimelineZoomLevel.Day
        ? [14, 'day']
        : zoom === TimelineZoomLevel.Week
        ? [3, 'week']
        : zoom === TimelineZoomLevel.Month
        ? [2, 'month']
        : [6, 'month'];

    minDate = alignStart(minDate.subtract(padBack[0], padBack[1]), zoom);
    maxDate = alignStart(maxDate.add(padForward[0], padForward[1]), zoom);

    if (maxDate.diff(minDate, 'day') < 14) {
      maxDate = minDate.add(3, 'month');
    }

    const cols = buildColumns(minDate, maxDate, zoom);
    const end = cols.length ? cols[cols.length - 1].end : maxDate.add(1, 'month');

    return { rangeStart: minDate, rangeEnd: end, columns: cols };
  }, [rows, zoom]);

  const totalWidth = useMemo(() => {
    const days = Math.max(1, rangeEnd.diff(rangeStart, 'day'));

    return Math.ceil(days * pxPerDay);
  }, [pxPerDay, rangeEnd, rangeStart]);

  const todayOffset = dayjs().startOf('day').diff(rangeStart, 'day') * pxPerDay;

  const scrollToToday = useCallback(() => {
    const el = scrollRef.current;

    if (!el) return;
    const today = dayjs().startOf('day');

    if (today.isBefore(rangeStart, 'day') || today.isAfter(rangeEnd, 'day')) return;
    el.scrollTo({ left: Math.max(0, todayOffset - 260), behavior: 'smooth' });
  }, [rangeEnd, rangeStart, todayOffset]);

  useEffect(() => {
    if (didInitialScroll.current || !scrollRef.current || !columns.length) return;
    didInitialScroll.current = true;
    const today = dayjs().startOf('day');
    const inRange = !today.isBefore(rangeStart, 'day') && !today.isAfter(rangeEnd, 'day');

    scrollRef.current.scrollLeft = inRange ? Math.max(0, todayOffset - 220) : 0;
  }, [columns.length, rangeEnd, rangeStart, todayOffset]);

  useEffect(() => {
    onRendered?.();
  }, [onRendered, rows.length]);

  const handleNewRow = useCallback(() => {
    void onNewRow({ tailing: true }).then(() => onRendered?.());
  }, [onNewRow, onRendered]);

  const headerLabel = useMemo(() => {
    if (!columns.length) return dayjs().format('MMM YYYY');
    const first = columns[0].start;
    const last = columns[columns.length - 1].start;

    if (zoom === TimelineZoomLevel.Day) return `${first.format('MMM D')} – ${last.format('MMM D, YYYY')}`;
    if (zoom === TimelineZoomLevel.Week) return `${first.format('MMM D')} – ${last.format('MMM D, YYYY')}`;
    return `${first.format('MMM YYYY')} – ${last.format('MMM YYYY')}`;
  }, [columns, zoom]);

  const dateFieldName = dateFields.find((field) => field.id === dateFieldId)?.name;

  return (
    <div
      className='database-timeline flex h-full min-h-0 w-full min-w-0 flex-col text-sm'
      style={{
        marginLeft: paddingStart === undefined ? undefined : paddingStart,
        marginRight: paddingEnd === undefined ? undefined : paddingEnd,
        marginBottom: isDocumentBlock ? 0 : 12,
      }}
      data-testid='database-timeline'
    >
      <div className='flex flex-wrap items-center justify-between gap-2 px-6 pb-2 pt-3 max-sm:px-3'>
        <div className='flex min-w-0 items-center gap-3'>
          <div className='truncate text-sm font-medium text-text-primary'>{headerLabel}</div>
          {dateFieldName && (
            <span className='hidden truncate rounded-full bg-fill-content-hover px-2 py-0.5 text-[11px] text-text-secondary sm:inline-flex'>
              {dateFieldName}
            </span>
          )}
        </div>
        <div className='flex items-center gap-2'>
          <button
            type='button'
            aria-label='Scroll timeline left'
            className='flex h-7 w-7 items-center justify-center rounded-300 text-text-secondary hover:bg-fill-content-hover'
            onClick={() => scrollRef.current?.scrollBy({ left: -400, behavior: 'smooth' })}
          >
            <LeftArrow className='h-3.5 w-3.5' />
          </button>
          <Button
            type='button'
            size='sm'
            variant='ghost'
            className='h-7 px-2 text-xs font-normal'
            onClick={scrollToToday}
          >
            Today
          </Button>
          <button
            type='button'
            aria-label='Scroll timeline right'
            className='flex h-7 w-7 items-center justify-center rounded-300 text-text-secondary hover:bg-fill-content-hover'
            onClick={() => scrollRef.current?.scrollBy({ left: 400, behavior: 'smooth' })}
          >
            <RightArrow className='h-3.5 w-3.5' />
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type='button'
                size='sm'
                variant='outline'
                className='h-7 rounded-md border-border-primary px-2 text-xs font-normal text-text-primary'
                data-testid='timeline-zoom-trigger'
              >
                <span>{ZOOM_LABELS[zoom]}</span>
                <DownArrow className='h-3 w-3 text-text-secondary' />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end' className='z-[120] min-w-[130px]'>
              {Object.entries(ZOOM_LABELS).map(([value, label]) => {
                const level = Number(value) as TimelineZoomLevel;

                return (
                  <DropdownMenuItem
                    key={value}
                    data-testid={`timeline-zoom-${label.toLowerCase()}`}
                    onSelect={() => updateTimeline({ zoomLevel: level })}
                  >
                    <span>{label}</span>
                    {zoom === level && <DropdownMenuItemTick />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          {dateFields.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  className='h-7 max-w-[160px] rounded-md border-border-primary px-2 text-xs font-normal text-text-primary'
                  data-testid='timeline-date-field-trigger'
                >
                  <span className='truncate'>{dateFieldName || 'Date'}</span>
                  <DownArrow className='h-3 w-3 shrink-0 text-text-secondary' />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end' className='z-[120] max-h-[320px] min-w-[160px] overflow-y-auto'>
                {dateFields.map((field) => (
                  <DropdownMenuItem
                    key={field.id}
                    onSelect={() => updateTimeline({ fieldId: field.id })}
                  >
                    <span className='truncate'>{field.name}</span>
                    {dateFieldId === field.id && <DropdownMenuItemTick />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {!dateFields.length ? (
        <div className='flex flex-1 items-center justify-center px-6 text-sm text-text-tertiary'>
          Add a Date property to use the Timeline layout.
        </div>
      ) : (
        <div
          ref={scrollRef}
          className='relative min-h-0 flex-1 overflow-auto border-t border-border-primary'
          data-testid='timeline-scroll-container'
        >
          <div className='flex min-h-full w-max min-w-full'>
            <div
              className='sticky left-0 z-30 shrink-0 border-r border-border-primary bg-background-primary'
              style={{ width: LEFT_WIDTH }}
            >
              <div
                className='sticky top-0 z-10 flex items-center gap-2 border-b border-border-primary bg-background-primary px-3 text-xs font-medium text-text-tertiary'
                style={{ height: HEADER_HEIGHT }}
              >
                <span>{t('grid.settings.viewLayouts.table') === 'Table' ? 'Tasks' : 'Rows'}</span>
                <span className='text-[11px] opacity-70'>{rows.length}</span>
              </div>
              {rows.map((row) => (
                <div
                  key={row.rowId}
                  role='button'
                  tabIndex={0}
                  data-row-id={row.rowId}
                  onClick={() => navigateToRow?.(row.rowId)}
                  onContextMenuCapture={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setContextMenu({
                      rowId: row.rowId,
                      position: { x: event.clientX, y: event.clientY },
                    });
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      navigateToRow?.(row.rowId);
                    }
                  }}
                  className='flex cursor-pointer items-center gap-2 border-b border-border-primary/60 px-3 transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:bg-fill-content-hover'
                  style={{ height: ROW_HEIGHT }}
                >
                  <TimelineRowTitleCell rowId={row.rowId} primaryFieldId={primaryFieldId || undefined} />
                </div>
              ))}
              {!readOnly && (
                <button
                  type='button'
                  onClick={handleNewRow}
                  className='flex h-10 w-full items-center gap-2 px-3 text-left text-xs font-medium text-text-secondary transition-colors hover:bg-fill-content-hover'
                >
                  <PlusIcon className='h-4 w-4' />
                  {t('grid.row.newRow')}
                </button>
              )}
              {rows.length === 0 && readOnly && (
                <div className='flex h-20 items-center justify-center text-xs text-text-tertiary'>No rows</div>
              )}
            </div>

            <div className='relative shrink-0' style={{ width: totalWidth }}>
              <div
                className='sticky top-0 z-20 flex border-b border-border-primary bg-background-primary'
                style={{ height: HEADER_HEIGHT }}
              >
                {columns.map((column) => {
                  const width = Math.max(1, column.end.diff(column.start, 'day')) * pxPerDay;
                  const isWeekend =
                    zoom === TimelineZoomLevel.Day &&
                    (column.start.day() === 0 || column.start.day() === 6);

                  return (
                    <div
                      key={column.start.valueOf()}
                      className={cn(
                        'flex shrink-0 flex-col items-center justify-center border-r border-border-primary/60 px-1 text-[11px] text-text-secondary',
                        isWeekend && 'bg-fill-content-hover/50'
                      )}
                      style={{ width }}
                    >
                      <span className='font-medium leading-3'>{column.label}</span>
                      {column.subLabel && (
                        <span className='text-[10px] leading-3 text-text-tertiary'>{column.subLabel}</span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className='relative' style={{ height: Math.max(rows.length, 1) * ROW_HEIGHT }}>
                {columns.map((column) => {
                  const left = column.start.diff(rangeStart, 'day') * pxPerDay;
                  const width = Math.max(1, column.end.diff(column.start, 'day')) * pxPerDay;
                  const isWeekend =
                    zoom === TimelineZoomLevel.Day &&
                    (column.start.day() === 0 || column.start.day() === 6);

                  return (
                    <div
                      key={column.start.valueOf()}
                      className={cn(
                        'pointer-events-none absolute bottom-0 top-0 border-r border-border-primary/40',
                        isWeekend && 'bg-fill-content-hover/30'
                      )}
                      style={{ left, width }}
                    />
                  );
                })}

                {rows.map((row, index) => (
                  <div
                    key={row.rowId}
                    className='absolute left-0 right-0 border-b border-border-primary/60'
                    style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                  >
                    {row.start && row.end ? (
                      (() => {
                        const startDay = row.start.startOf('day');
                        const endDay = row.end.startOf('day');
                        const left = startDay.diff(rangeStart, 'day') * pxPerDay;
                        const rawWidth = (endDay.diff(startDay, 'day') + 1) * pxPerDay;
                        const width = Math.max(18, rawWidth);

                        return (
                          <button
                            type='button'
                            title={`${startDay.format('MMM D, YYYY')}${
                              row.hasRange ? ` – ${endDay.format('MMM D, YYYY')}` : ''
                            }`}
                            data-testid='timeline-bar'
                            data-row-id={row.rowId}
                            onClick={() => navigateToRow?.(row.rowId)}
                            onContextMenuCapture={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setContextMenu({
                                rowId: row.rowId,
                                position: { x: event.clientX, y: event.clientY },
                              });
                            }}
                            className={cn(
                              'absolute top-1/2 flex -translate-y-1/2 cursor-pointer items-center overflow-hidden rounded-300 bg-fill-theme-thick px-2 text-left text-[11px] font-medium text-text-on-fill shadow-sm transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-border-theme-thick',
                              row.hasRange ? 'h-6' : 'h-5'
                            )}
                            style={{ left, width }}
                          >
                            {width > 72 && (
                              <span className='truncate'>
                                {row.start.format(zoom === TimelineZoomLevel.Month || zoom === TimelineZoomLevel.Quarter ? 'MMM D' : 'MMM D')}
                                {row.hasRange ? ` – ${row.end.format('MMM D')}` : ''}
                              </span>
                            )}
                          </button>
                        );
                      })()
                    ) : (
                      <div className='flex h-full items-center px-3 text-[11px] text-text-tertiary'>No date</div>
                    )}
                  </div>
                ))}

                <div
                  className='pointer-events-none absolute bottom-0 top-0 z-10 w-px bg-function-error'
                  style={{ left: todayOffset }}
                >
                  <div className='absolute -top-1.5 -left-1 h-2 w-2 rounded-full bg-function-error' />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {contextMenu && (
        <DatabaseRowContextMenu
          rowId={contextMenu.rowId}
          position={contextMenu.position}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export default Timeline;
