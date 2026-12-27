import { Fragment, ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDatabaseContext, useReadOnly, useRowsByGroup } from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { ReactComponent as ChevronDownIcon } from '@/assets/icons/alt_arrow_down.svg';
import { ReactComponent as ChevronRightIcon } from '@/assets/icons/alt_arrow_right.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { useRenderColumn } from '@/components/database/components/board/column/useRenderColumn';
import { cn } from '@/lib/utils';

function ListGroupColumnHeader({
  id,
  fieldId,
  count,
  collapsed,
  onToggle,
}: {
  id: string;
  fieldId: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const { header } = useRenderColumn(id, fieldId);

  return (
    <button
      type='button'
      onClick={onToggle}
      aria-expanded={!collapsed}
      className='flex min-h-[38px] w-full items-center gap-2 rounded-300 px-3 py-1.5 text-left text-sm font-medium text-text-primary transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-border-theme-thick'
    >
      {collapsed ? (
        <ChevronRightIcon className='h-4 w-4 shrink-0 text-text-secondary' />
      ) : (
        <ChevronDownIcon className='h-4 w-4 shrink-0 text-text-secondary' />
      )}
      <span className='flex min-w-0 flex-1 items-center gap-2 overflow-hidden'>{header}</span>
      <span className='shrink-0 text-xs font-normal text-text-secondary'>{count}</span>
    </button>
  );
}

export function ListGroup({
  groupId,
  renderRow,
  fallback,
}: {
  groupId: string;
  renderRow: (rowId: string) => ReactNode;
  fallback: ReactNode;
}) {
  const { fieldId, groupResult, columns, notFound } = useRowsByGroup(groupId);
  const { onRendered } = useDatabaseContext();
  const onNewRow = useNewRowDispatch();
  const readOnly = useReadOnly();
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [creatingColumnId, setCreatingColumnId] = useState<string | null>(null);

  const visibleColumns = useMemo(() => {
    return columns.filter((column) => groupResult.has(column.id));
  }, [columns, groupResult]);

  if (notFound || !fieldId) {
    return <>{fallback}</>;
  }

  const handleCreateInGroup = async (columnId: string) => {
    if (creatingColumnId) return;
    setCreatingColumnId(columnId);
    try {
      await onNewRow({
        cellsData: {
          [fieldId]: columnId,
        },
        tailing: true,
      });
      onRendered?.();
    } finally {
      setCreatingColumnId(null);
    }
  };

  return (
    <div className='flex w-full min-w-0 flex-col gap-3'>
      {visibleColumns.map((column) => {
        const rows = groupResult.get(column.id) || [];
        const isCollapsed = Boolean(collapsed[column.id]);
        const columnKey = String(column.id);

        return (
          <section
            key={columnKey}
            data-list-group={columnKey}
            className='flex w-full min-w-0 flex-col overflow-hidden rounded-400 border border-border-primary bg-fill-content/30'
          >
            <ListGroupColumnHeader
              id={columnKey}
              fieldId={fieldId}
              count={rows.length}
              collapsed={isCollapsed}
              onToggle={() =>
                setCollapsed((prev) => ({
                  ...prev,
                  [columnKey]: !prev[columnKey],
                }))
              }
            />
            {!isCollapsed && (
              <div className='flex w-full min-w-0 flex-col border-t border-border-primary/70 bg-background-primary px-1.5 pb-1.5'>
                {rows.map((row) => (
                  <Fragment key={row.id}>{renderRow(row.id)}</Fragment>
                ))}
                {!readOnly && (
                  <button
                    type='button'
                    disabled={Boolean(creatingColumnId)}
                    onClick={() => void handleCreateInGroup(columnKey)}
                    className={cn(
                      'mt-1 flex h-9 w-full items-center gap-2 rounded-300 px-3 text-left text-sm font-medium text-text-secondary transition-colors hover:bg-fill-content-hover disabled:opacity-60'
                    )}
                  >
                    <PlusIcon className='h-4 w-4 shrink-0' />
                    {creatingColumnId === columnKey ? 'Creating...' : `New`}
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}
      {visibleColumns.length === 0 && (
        <div className='flex h-24 items-center justify-center text-sm text-text-tertiary'>
          {t('board.noGroup')}
        </div>
      )}
    </div>
  );
}

export default ListGroup;
