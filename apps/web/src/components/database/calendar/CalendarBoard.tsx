import dayjs, { Dayjs } from 'dayjs';
import { MouseEvent, useMemo } from 'react';

import { CalendarEvent } from '@/application/database-yjs';
import Event from '@/components/database/components/calendar/event/Event';
import { cn } from '@/lib/utils';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';

interface CalendarBoardProps {
  date: Date;
  view: 'week' | 'day';
  events: CalendarEvent[];
  firstDayOfWeek: number;
  onAddAt: (
    date: Date,
    options?: { includeTime?: boolean; position?: { x: number; y: number } }
  ) => void;
}

function getWeekDays(date: Date, firstDayOfWeek: number) {
  const current = dayjs(date).startOf('day');
  const offset = (current.day() - firstDayOfWeek + 7) % 7;

  return Array.from({ length: 7 }, (_, index) => current.subtract(offset, 'day').add(index, 'day'));
}

function eventMatchesDay(event: CalendarEvent, day: Dayjs) {
  if (!event.start) return false;

  const start = dayjs(event.start).startOf('day');
  const end = event.end ? dayjs(event.end).startOf('day') : start;

  if (end.isBefore(start)) {
    return day.isSame(start, 'day');
  }

  return !day.isBefore(start, 'day') && !day.isAfter(end, 'day');
}

export function CalendarBoard({
  date,
  view,
  events,
  firstDayOfWeek,
  onAddAt,
}: CalendarBoardProps) {
  const days = useMemo(
    () =>
      view === 'week'
        ? getWeekDays(date, firstDayOfWeek)
        : [dayjs(date).startOf('day')],
    [date, firstDayOfWeek, view]
  );
  const today = dayjs().startOf('day');

  const openAdd = (event: MouseEvent<HTMLElement>, day: Dayjs) => {
    event.stopPropagation();
    onAddAt(day.toDate(), {
      includeTime: false,
      position: { x: event.clientX, y: event.clientY },
    });
  };

  return (
    <div className='w-full min-w-0 overflow-x-auto'>
      <div
        className={cn(
          'flex w-full min-w-[640px] overflow-hidden rounded-400 border border-border-primary bg-background-primary',
          view === 'day' && 'min-w-0'
        )}
        style={{ height: 'min(640px, calc(100vh - 310px))', minHeight: 420 }}
      >
        {days.map((day) => {
          const dayEvents = events
            .filter((event) => eventMatchesDay(event, day))
            .sort((a, b) => (a.start && b.start ? a.start.getTime() - b.start.getTime() : 0));
          const isToday = day.isSame(today, 'day');
          const isWeekend = day.day() === 0 || day.day() === 6;

          return (
            <div
              key={day.format('YYYY-MM-DD')}
              role='button'
              tabIndex={0}
              data-calendar-day={day.format('YYYY-MM-DD')}
              onClick={(event) => openAdd(event, day)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                openAdd(event, day);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onAddAt(day.toDate(), { includeTime: false });
                }
              }}
              className={cn(
                'group relative flex min-w-0 flex-1 flex-col border-r border-border-primary last:border-r-0 focus:outline-none',
                isWeekend && 'bg-fill-list-active/30'
              )}
            >
              <div className='flex h-[46px] shrink-0 items-center justify-end gap-1.5 border-b border-border-primary px-2'>
                <button
                  type='button'
                  aria-label={`Add page on ${day.format('MMM D, YYYY')}`}
                  title='Add page'
                  onClick={(event) => openAdd(event, day)}
                  className='mr-auto flex h-6 w-6 items-center justify-center rounded-200 text-text-tertiary opacity-0 transition-opacity hover:bg-fill-content-hover hover:text-text-primary group-hover:opacity-100 focus:opacity-100'
                >
                  <PlusIcon className='h-4 w-4' />
                </button>
                <span className='text-xs text-text-secondary'>{day.format('ddd')}</span>
                <span
                  className={cn(
                    'flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-medium text-text-primary',
                    isToday && 'bg-function-error text-text-on-fill'
                  )}
                >
                  {day.format('D')}
                </span>
              </div>

              <div className='flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-1.5'>
                {dayEvents.map((event) => (
                  <div
                    key={event.id}
                    className='w-full min-w-0'
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <Event event={event} />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default CalendarBoard;
