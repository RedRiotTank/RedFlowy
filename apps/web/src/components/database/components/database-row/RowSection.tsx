import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ReactComponent as ChevronIcon } from '@/assets/icons/alt_arrow_down.svg';
import { cn } from '@/lib/utils';

export function RowSection({
  title,
  mode,
  count,
  testId,
  children,
}: {
  title: string;
  mode: 'expanded' | 'minimized' | 'hidden';
  count?: number;
  testId?: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(mode === 'expanded');

  useEffect(() => {
    setExpanded(mode === 'expanded');
  }, [mode]);

  if (mode === 'hidden') return null;

  return (
    <section
      data-testid={testId}
      className='mx-6 rounded-400 border border-border-primary bg-fill-content/50 px-3 py-2 max-sm:mx-2'
    >
      <button
        type='button'
        onClick={() => setExpanded((prev) => !prev)}
        className='flex w-full items-center gap-2 text-left text-sm font-medium text-text-primary'
        aria-expanded={expanded}
      >
        <ChevronIcon className={cn('h-4 w-4 text-icon-secondary transition-transform', !expanded && '-rotate-90')} />
        <span>{title}</span>
        {typeof count === 'number' && count > 0 && (
          <span className='rounded-full bg-fill-content px-1.5 text-xs text-text-secondary'>{count}</span>
        )}
        <span className='ml-auto text-xs font-normal text-text-secondary'>
          {expanded ? t('grid.rowPage.sectionCollapse') : t('grid.rowPage.sectionExpand')}
        </span>
      </button>
      {expanded && <div className='mt-2 flex flex-col gap-2'>{children}</div>}
    </section>
  );
}

export default RowSection;
