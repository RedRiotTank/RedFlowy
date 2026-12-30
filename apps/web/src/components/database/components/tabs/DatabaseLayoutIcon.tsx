import { ReactComponent as BoardSvg } from '@/assets/icons/board.svg';
import { ReactComponent as CalendarSvg } from '@/assets/icons/calendar.svg';
import { ReactComponent as GallerySvg } from '@/assets/icons/gallery.svg';
import { ReactComponent as GridSvg } from '@/assets/icons/grid.svg';
import { ReactComponent as ListSvg } from '@/assets/icons/list.svg';
import { ReactComponent as TimelineSvg } from '@/assets/icons/timeline.svg';
import { DatabaseViewLayout } from '@/application/types';
import { cn } from '@/lib/utils';

export function DatabaseLayoutIcon({
  layout,
  className,
}: {
  layout: DatabaseViewLayout;
  className?: string;
}) {
  const classes = cn('h-5 w-5 shrink-0', className);

  switch (layout) {
    case DatabaseViewLayout.Board:
      return <BoardSvg className={classes} />;
    case DatabaseViewLayout.Calendar:
      return <CalendarSvg className={classes} />;
    case DatabaseViewLayout.List:
      return <ListSvg className={classes} />;
    case DatabaseViewLayout.Gallery:
      return <GallerySvg className={classes} />;
    case DatabaseViewLayout.Timeline:
      return <TimelineSvg className={classes} />;
    case DatabaseViewLayout.Grid:
    default:
      return <GridSvg className={classes} />;
  }
}

export default DatabaseLayoutIcon;
