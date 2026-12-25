import { CalendarEvent } from '@/application/database-yjs';
import { ReactComponent as DownArrow } from '@/assets/icons/alt_arrow_down.svg';
import { ReactComponent as LeftArrow } from '@/assets/icons/alt_arrow_left.svg';
import { ReactComponent as RightArrow } from '@/assets/icons/alt_arrow_right.svg';
import NoDate from '@/components/database/components/calendar/toolbar/NoDate';
import { Button as UIButton } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemTick,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IconButton } from '@mui/material';
import Button from '@mui/material/Button';
import dayjs from 'dayjs';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export type CalendarViewType = 'month' | 'week' | 'day';

interface CalendarHeaderProps {
  date: Date;
  view: CalendarViewType;
  emptyEvents: CalendarEvent[];
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
  onView: (view: CalendarViewType) => void;
}

export function CalendarHeader({
  date,
  view,
  emptyEvents,
  onPrevious,
  onNext,
  onToday,
  onView,
}: CalendarHeaderProps) {
  const dateStr = useMemo(
    () => dayjs(date).format(view === 'day' ? 'MMM D, YYYY' : 'MMM YYYY'),
    [date, view]
  );
  const { t } = useTranslation();
  const viewLabels = {
    month: t('calendar.navigation.views.month'),
    week: t('calendar.navigation.views.week'),
    day: t('calendar.navigation.views.day'),
  } as const;
  const viewLabel =
    view === 'week' ? viewLabels.week : view === 'day' ? viewLabels.day : viewLabels.month;

  return (
    <div className={'mb-1 flex items-center justify-between overflow-x-auto overflow-y-hidden'}>
      <div className={'whitespace-nowrap text-sm font-medium'}>{dateStr}</div>
      <div className={'flex items-center justify-end gap-2 max-sm:gap-1'}>
        <IconButton size={'small'} aria-label='Previous' onClick={onPrevious}>
          <LeftArrow />
        </IconButton>
        <Button
          className={'h-6 font-normal max-sm:min-w-fit'}
          size={'small'}
          variant={'text'}
          color={'inherit'}
          onClick={onToday}
        >
          {t('calendar.navigation.today')}
        </Button>
        <IconButton size={'small'} aria-label='Next' onClick={onNext}>
          <RightArrow />
        </IconButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <UIButton
              type='button'
              aria-label='Calendar view'
              size='sm'
              variant='outline'
              className='h-7 rounded-md border-border-primary px-2 text-xs font-normal text-text-primary'
            >
              <span>{viewLabel}</span>
              <DownArrow className='h-3 w-3 text-text-secondary' />
            </UIButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='z-[120] min-w-[120px]'>
            {(['month', 'week', 'day'] as const).map((item) => (
              <DropdownMenuItem key={item} onSelect={() => onView(item)}>
                <span>{viewLabels[item]}</span>
                {view === item && <DropdownMenuItemTick />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <NoDate emptyEvents={emptyEvents} />
      </div>
    </div>
  );
}

export default CalendarHeader;
