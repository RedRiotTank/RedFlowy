import dayjs from 'dayjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as BigCalendar } from 'react-big-calendar';

import {
  CalendarEvent,
  FieldType,
  CalendarLayout,
  useDatabase,
  useDatabaseContext,
} from '@/application/database-yjs';
import { useUpdateCalendarLayoutSettingDispatch } from '@/application/database-yjs/dispatch';
import { YjsDatabaseKey } from '@/application/types';
import { useCalendarSetup } from '@/components/database/calendar/Calendar.hooks';
import CalendarBoard from '@/components/database/calendar/CalendarBoard';
import Event from '@/components/database/components/calendar/event/Event';
import { DayEventsPanel, MonthCalendarInteractionContext, MonthEvent, MonthShowMore } from '@/components/database/components/calendar/MonthCalendarComponents';
import QuickAddPanel from '@/components/database/components/calendar/QuickAddPanel';
import { CalendarHeader, CalendarViewType } from '@/components/database/components/calendar/toolbar/CalendarHeader';
import { useConditionsContext } from '@/components/database/components/conditions/context';
import { debounce } from 'lodash-es';
import './calendar.scss';

const EmptyToolbar = () => null;
const monthCalendarComponents = {
  toolbar: EmptyToolbar,
  eventWrapper: MonthEvent,
  showMore: MonthShowMore,
};
const timeGridCalendarComponents = {
  toolbar: EmptyToolbar,
  eventWrapper: Event,
};

interface QuickAddState {
  date: Date;
  includeTime: boolean;
  x: number;
  y: number;
}

export function Calendar() {
  const { dayPropGetter, localizer, formats, events, emptyEvents, layoutSetting } = useCalendarSetup();
  const updateCalendarLayout = useUpdateCalendarLayoutSettingDispatch();
  const database = useDatabase();
  const fields = database?.get(YjsDatabaseKey.fields);
  const calendarView: CalendarViewType =
    layoutSetting.layout === CalendarLayout.WeekLayout
      ? 'week'
      : layoutSetting.layout === CalendarLayout.DayLayout
      ? 'day'
      : 'month';
  const dateFieldId = useMemo(() => {
    if (!fields) return layoutSetting.fieldId || undefined;

    const configured = layoutSetting.fieldId ? fields.get(layoutSetting.fieldId) : undefined;

    if (configured && Number(configured.get(YjsDatabaseKey.type)) === FieldType.DateTime) {
      return layoutSetting.fieldId;
    }

    for (const [id, field] of fields.entries()) {
      if (Number(field.get(YjsDatabaseKey.type)) === FieldType.DateTime) {
        return id;
      }
    }

    return layoutSetting.fieldId || undefined;
  }, [fields, layoutSetting.fieldId]);
  const { paddingStart, paddingEnd, isDocumentBlock } = useDatabaseContext();
  const ref = useRef<HTMLDivElement>(null);
  const onRendered = useDatabaseContext().onRendered;
  const conditionsContext = useConditionsContext();
  const expanded = conditionsContext?.expanded ?? false;
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [quickAdd, setQuickAdd] = useState<QuickAddState | null>(null);
  const [dayPanelDate, setDayPanelDate] = useState<Date | null>(null);
  const lastClickRef = useRef<{ x: number; y: number; target: Element | null }>({
    x: 0,
    y: 0,
    target: null,
  });

  const openQuickAdd = useCallback(
    (
      date: Date,
      options?: { includeTime?: boolean; position?: { x: number; y: number } }
    ) => {
      const rect = ref.current?.getBoundingClientRect();
      const position =
        options?.position ||
        (lastClickRef.current.x || lastClickRef.current.y
          ? { x: lastClickRef.current.x, y: lastClickRef.current.y }
          : {
              x: (rect?.left || 0) + Math.min((rect?.width || 400) / 2, 320),
              y: (rect?.top || 0) + 80,
            });

      setQuickAdd({
        date,
        includeTime: Boolean(options?.includeTime),
        x: position.x,
        y: position.y,
      });
    },
    []
  );

  const handlePrevious = useCallback(() => {
    setCurrentDate((prev) => {
      if (calendarView === 'month') return dayjs(prev).subtract(1, 'month').toDate();
      if (calendarView === 'week') return dayjs(prev).subtract(7, 'day').toDate();
      return dayjs(prev).subtract(1, 'day').toDate();
    });
  }, [calendarView]);

  const handleNext = useCallback(() => {
    setCurrentDate((prev) => {
      if (calendarView === 'month') return dayjs(prev).add(1, 'month').toDate();
      if (calendarView === 'week') return dayjs(prev).add(7, 'day').toDate();
      return dayjs(prev).add(1, 'day').toDate();
    });
  }, [calendarView]);

  const handleToday = useCallback(() => {
    setCurrentDate(new Date());
  }, []);

  const handleViewChange = useCallback(
    (nextView: CalendarViewType) => {
      const nextLayout =
        nextView === 'week'
          ? CalendarLayout.WeekLayout
          : nextView === 'day'
          ? CalendarLayout.DayLayout
          : CalendarLayout.MonthLayout;

      if (nextLayout !== layoutSetting.layout) {
        updateCalendarLayout(nextLayout);
      }
    },
    [layoutSetting.layout, updateCalendarLayout]
  );

  useEffect(() => {
    const el = ref.current;

    if (!el) return;

    const onResize = debounce(() => {
      onRendered?.();
    }, 200);

    onResize();

    if (!isDocumentBlock) return;
    el.addEventListener('resize', onResize);

    return () => {
      el.removeEventListener('resize', onResize);
    };
  }, [onRendered, expanded, isDocumentBlock]);

  const interactionContextValue = useMemo(
    () => ({
      onShowDay: (date: Date) => setDayPanelDate(date),
    }),
    []
  );

  const defaultTemplate = layoutSetting.documentTemplates.find((template) => template.defaultForAllDays);

  const virtualEvents = useMemo(() => {
    if (!defaultTemplate) return [];

    const firstDay = layoutSetting.firstDayOfWeek;
    const current = dayjs(currentDate).startOf('day');
    const days: dayjs.Dayjs[] = [];

    if (calendarView === 'day') {
      days.push(current);
    } else if (calendarView === 'week') {
      const offset = (current.day() - firstDay + 7) % 7;
      const weekStart = current.subtract(offset, 'day');

      for (let i = 0; i < 7; i++) days.push(weekStart.add(i, 'day'));
    } else {
      const monthStart = current.startOf('month');
      const monthEnd = current.endOf('month').startOf('day');
      const startOffset = (monthStart.day() - firstDay + 7) % 7;
      const gridStart = monthStart.subtract(startOffset, 'day');
      const endOffset = (monthEnd.day() - firstDay + 7) % 7;
      const gridEnd = monthEnd.add(6 - endOffset, 'day');

      for (let day = gridStart; !day.isAfter(gridEnd, 'day'); day = day.add(1, 'day')) {
        days.push(day);
      }
    }

    const existingDates = new Set(
      events
        .filter((event) => event.templatePageId === defaultTemplate.pageId && event.start)
        .map((event) => dayjs(event.start).format('YYYY-MM-DD'))
    );

    return days
      .filter((day) => !existingDates.has(day.format('YYYY-MM-DD')))
      .map((day) => {
        const dateStr = day.format('YYYY-MM-DD');

        return {
          id: `virtual:${defaultTemplate.pageId}:${dateStr}`,
          start: day.toDate(),
          end: day.toDate(),
          allDay: true,
          templatePageId: defaultTemplate.pageId,
          templateName: defaultTemplate.name || 'Untitled',
          virtualDate: dateStr,
          virtualTemplate: true,
        } satisfies CalendarEvent;
      });
  }, [calendarView, currentDate, defaultTemplate, events, layoutSetting.firstDayOfWeek]);

  const displayEvents = useMemo(() => [...events, ...virtualEvents], [events, virtualEvents]);

  const useTimeGrid = calendarView !== 'month' && layoutSetting.showTimeGrid;

  return (
    <div
      ref={ref}
      onClickCapture={(event) => {
        lastClickRef.current = {
          x: event.clientX,
          y: event.clientY,
          target: event.target as Element,
        };
      }}
      style={{
        marginLeft: paddingStart === undefined ? undefined : paddingStart,
        marginRight: paddingEnd === undefined ? undefined : paddingEnd,
        marginBottom: isDocumentBlock ? 0 : 156,
      }}
      className={`database-calendar z-[1] h-fit mx-24 max-sm:!mx-6 pt-4 text-sm`}
    >
      <CalendarHeader
        date={currentDate}
        view={calendarView}
        emptyEvents={emptyEvents}
        onPrevious={handlePrevious}
        onNext={handleNext}
        onToday={handleToday}
        onView={handleViewChange}
      />

      <MonthCalendarInteractionContext.Provider value={interactionContextValue}>
      {calendarView === 'month' || useTimeGrid ? (
        <BigCalendar
          components={calendarView === 'month' ? monthCalendarComponents : timeGridCalendarComponents}
          events={displayEvents}
          views={['month', 'week', 'day']}
          view={calendarView}
          date={currentDate}
          onNavigate={(newDate) => setCurrentDate(newDate)}
          onView={() => {}}
          localizer={localizer}
          formats={formats}
          dayPropGetter={dayPropGetter}
          showMultiDayTimes={true}
          step={30}
          timeslots={2}
          showAllEvents={false}
          popup={false}
          selectable
          onSelectSlot={(slotInfo) => {
            const target = lastClickRef.current.target;

            if (target?.closest('.rbc-event')) return;

            const includeTime =
              calendarView !== 'month' &&
              !target?.closest('.rbc-allday-cell') &&
              !target?.closest('.rbc-month-view');

            openQuickAdd(slotInfo.start, {
              includeTime,
            });
          }}
        />
      ) : (
        <CalendarBoard
          date={currentDate}
          view={calendarView === 'day' ? 'day' : 'week'}
          events={displayEvents}
          firstDayOfWeek={layoutSetting.firstDayOfWeek}
          onAddAt={openQuickAdd}
        />
      )}
      </MonthCalendarInteractionContext.Provider>

      {quickAdd && (
        <QuickAddPanel
          date={quickAdd.date}
          includeTime={quickAdd.includeTime}
          position={{ x: quickAdd.x, y: quickAdd.y }}
          dateFieldId={dateFieldId}
          onClose={() => setQuickAdd(null)}
        />
      )}

      {dayPanelDate && (
        <DayEventsPanel
          date={dayPanelDate}
          events={displayEvents}
          onClose={() => setDayPanelDate(null)}
        />
      )}
    </div>
  );
}

export default Calendar;
