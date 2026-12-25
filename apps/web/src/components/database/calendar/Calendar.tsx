import { CalendarEvent, CalendarLayout, useDatabaseContext } from '@/application/database-yjs';
import { useUpdateCalendarLayoutSettingDispatch } from '@/application/database-yjs/dispatch';
import { useCalendarSetup } from '@/components/database/calendar/Calendar.hooks';
import { Toolbar, Event } from '@/components/database/components/calendar';
import { useConditionsContext } from '@/components/database/components/conditions/context';
import { debounce } from 'lodash-es';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Calendar as BigCalendar, ToolbarProps } from 'react-big-calendar';
import './calendar.scss';

export function Calendar() {
  const { dayPropGetter, localizer, formats, events, emptyEvents, layoutSetting } = useCalendarSetup();
  const updateCalendarLayout = useUpdateCalendarLayoutSettingDispatch();
  const calendarView =
    layoutSetting.layout === CalendarLayout.WeekLayout
      ? 'week'
      : layoutSetting.layout === CalendarLayout.DayLayout
      ? 'day'
      : 'month';
  const { paddingStart, paddingEnd, isDocumentBlock } = useDatabaseContext();
  const ref = useRef<HTMLDivElement>(null);
  const onRendered = useDatabaseContext().onRendered;
  const conditionsContext = useConditionsContext();
  const expanded = conditionsContext?.expanded ?? false;

  // Keep the component type stable so the toolbar (and its open view menu) is
  // not remounted when the editor/database context re-renders.
  const components = useMemo(
    () => ({
      toolbar: (props: ToolbarProps<CalendarEvent, object>) => <Toolbar {...props} emptyEvents={emptyEvents} />,
      eventWrapper: Event,
    }),
    [emptyEvents]
  );

  const handleViewChange = useCallback(
    (nextView: string) => {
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
  return (
    <div
      ref={ref}
      style={{
        marginLeft: paddingStart === undefined ? undefined : paddingStart,
        marginRight: paddingEnd === undefined ? undefined : paddingEnd,
        marginBottom: isDocumentBlock ? 0 : 156,
      }}
      className={`database-calendar z-[1] h-fit mx-24 max-sm:!mx-6 pt-4 text-sm`}
    >
      <BigCalendar
        components={components}
        events={events}
        views={['month', 'week', 'day']}
        view={calendarView}
        onView={handleViewChange}
        localizer={localizer}
        formats={formats}
        dayPropGetter={dayPropGetter}
        showMultiDayTimes={true}
        step={30}
        timeslots={2}
        showAllEvents={true}
      />
    </div>
  );
}

export default Calendar;
