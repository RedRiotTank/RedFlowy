import { useTranslation } from 'react-i18next';

import { DatabaseViewLayout } from '@/application/types';
import DatabaseLayoutIcon from '@/components/database/components/tabs/DatabaseLayoutIcon';
import { cn } from '@/lib/utils';

export const DATABASE_VIEW_LAYOUT_OPTIONS = [
  {
    layout: DatabaseViewLayout.Grid,
    labelKey: 'grid.settings.viewLayouts.table',
    testId: 'table',
  },
  {
    layout: DatabaseViewLayout.Board,
    labelKey: 'grid.settings.viewLayouts.board',
    testId: 'board',
  },
  {
    layout: DatabaseViewLayout.Calendar,
    labelKey: 'grid.settings.viewLayouts.calendar',
    testId: 'calendar',
  },
  {
    layout: DatabaseViewLayout.List,
    labelKey: 'grid.settings.viewLayouts.list',
    testId: 'list',
  },
  {
    layout: DatabaseViewLayout.Gallery,
    labelKey: 'grid.settings.viewLayouts.gallery',
    testId: 'gallery',
  },
  {
    layout: DatabaseViewLayout.Timeline,
    labelKey: 'grid.settings.viewLayouts.timeline',
    testId: 'timeline',
  },
] as const;

export function ViewLayoutPicker({
  value,
  onChange,
  compact = false,
}: {
  value: DatabaseViewLayout;
  onChange: (layout: DatabaseViewLayout) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        'grid gap-2',
        compact ? 'grid-cols-6' : 'grid-cols-3'
      )}
      role='radiogroup'
      aria-label={t('grid.settings.layout')}
    >
      {DATABASE_VIEW_LAYOUT_OPTIONS.map((option) => {
        const selected = option.layout === value;

        return (
          <button
            key={option.layout}
            type='button'
            role='radio'
            aria-checked={selected}
            data-testid={`view-layout-option-${option.testId}`}
            data-layout={option.layout}
            onClick={() => onChange(option.layout)}
            className={cn(
              'flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-400 border px-2 py-2.5 text-xs transition-colors',
              'hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick',
              selected
                ? 'border-border-theme-thick bg-fill-content-hover text-text-primary'
                : 'border-border-primary bg-background-primary text-text-secondary'
            )}
          >
            <DatabaseLayoutIcon layout={option.layout} className='h-5 w-5' />
            <span className='max-w-full truncate'>{t(option.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}

export default ViewLayoutPicker;
