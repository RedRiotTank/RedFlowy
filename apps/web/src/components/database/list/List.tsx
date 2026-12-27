import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  FieldVisibility,
  useDatabaseContext,
  useFieldsSelector,
  useGroupsSelector,
  useReadOnly,
  useRowMetaSelector,
  useRowOrdersSelector,
} from '@/application/database-yjs';
import { useNewRowDispatch } from '@/application/database-yjs/dispatch';
import { FieldId, RowId, YjsDatabaseKey } from '@/application/types';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import { Cell } from '@/components/database/components/cell';
import { useCellSelector, useFieldSelector } from '@/application/database-yjs/selector';
import DatabaseRowContextMenu from '@/components/database/components/context-menu/DatabaseRowContextMenu';
import ListGroup from '@/components/database/list/ListGroup';
import { AppContextMenuPosition } from '@/components/_shared/context-menu/AppContextMenu';

function ListField ({ fieldId, rowId, isPrimary }: { fieldId: FieldId; rowId: RowId; isPrimary?: boolean }) {
  const { field } = useFieldSelector(fieldId);
  const cell = useCellSelector({ rowId, fieldId });
  const name = field?.get(YjsDatabaseKey.name) || '';

  if (!isPrimary && (!cell || cell.data === undefined || cell.data === null || cell.data === '')) {
    return null;
  }

  if (isPrimary) {
    return (
      <div className='min-w-0 flex-1 [&_.text-cell]:!text-[15px] [&_.text-cell]:!font-medium [&_.text-cell]:!text-text-primary'>
        <Cell cell={cell} readOnly rowId={rowId} fieldId={fieldId} wrap={false} />
      </div>
    );
  }

  return (
    <div className='flex min-w-0 max-w-[240px] items-center gap-1.5 text-xs text-text-secondary'>
      <span className='max-w-[96px] shrink-0 truncate opacity-70'>{name}</span>
      <div className='min-w-0 flex-1 [&_.text-cell]:!w-auto [&_.text-cell]:!text-xs [&_.text-cell]:!text-text-secondary'>
        <Cell cell={cell} readOnly rowId={rowId} fieldId={fieldId} wrap={false} />
      </div>
    </div>
  );
}

function ListRow ({
  rowId,
  primaryFieldId,
  secondaryFieldIds,
}: {
  rowId: RowId;
  primaryFieldId?: FieldId;
  secondaryFieldIds: FieldId[];
}) {
  const { navigateToRow } = useDatabaseContext();
  const meta = useRowMetaSelector(rowId);
  const [contextMenuPosition, setContextMenuPosition] = useState<AppContextMenuPosition | null>(null);

  return (
    <>
    <div
      role='button'
      tabIndex={0}
      data-row-id={rowId}
      onClick={() => navigateToRow?.(rowId)}
      onContextMenuCapture={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setContextMenuPosition({ x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigateToRow?.(rowId);
        }
      }}
      className='group flex min-h-[44px] w-full min-w-0 cursor-pointer items-center gap-3 rounded-300 border-b border-border-primary/70 px-3 py-2 text-left transition-colors hover:bg-fill-content-hover focus:outline-none focus-visible:bg-fill-content-hover'
    >
      <div className='flex h-6 w-6 shrink-0 items-center justify-center rounded-100 text-sm text-text-secondary'>
        {meta?.icon || (
          <span className='flex h-5 w-5 items-center justify-center rounded-100 border border-border-primary text-[10px] font-medium uppercase text-text-tertiary'>
            {meta?.documentId ? '•' : ''}
          </span>
        )}
      </div>
      {primaryFieldId && <ListField fieldId={primaryFieldId} rowId={rowId} isPrimary />}
      <div className='flex min-w-0 flex-wrap items-center justify-end gap-x-5 gap-y-1 pl-2 max-md:hidden'>
        {secondaryFieldIds.map((fieldId) => (
          <ListField key={fieldId} fieldId={fieldId} rowId={rowId} />
        ))}
      </div>
    </div>
    {contextMenuPosition && (
      <DatabaseRowContextMenu
        rowId={rowId}
        position={contextMenuPosition}
        onClose={() => setContextMenuPosition(null)}
      />
    )}
    </>
  );
}

export function List () {
  const rows = useRowOrdersSelector();
  const fields = useFieldsSelector();
  const readOnly = useReadOnly();
  const groups = useGroupsSelector();
  const { onRendered } = useDatabaseContext();
  const onNewRow = useNewRowDispatch();
  const { t } = useTranslation();

  const primaryFieldId = fields.find((field) => field.isPrimary)?.fieldId || fields[0]?.fieldId;
  const secondaryFieldIds = fields
    .filter((field) => field.fieldId !== primaryFieldId && field.visibility !== FieldVisibility.AlwaysHidden)
    .slice(0, 5)
    .map((field) => field.fieldId);

  const handleNewRow = useCallback(() => {
    void onNewRow({ tailing: true }).then(() => onRendered?.());
  }, [onNewRow, onRendered]);

  const renderRow = useCallback(
    (rowId: string) => (
      <ListRow
        key={rowId}
        rowId={rowId}
        primaryFieldId={primaryFieldId}
        secondaryFieldIds={secondaryFieldIds}
      />
    ),
    [primaryFieldId, secondaryFieldIds]
  );

  const flatList = (
    <div className='flex w-full min-w-0 flex-1 flex-col'>
      {rows?.map((row) => (
        <ListRow
          key={row.id}
          rowId={row.id}
          primaryFieldId={primaryFieldId}
          secondaryFieldIds={secondaryFieldIds}
        />
      ))}
      {!readOnly && (
        <button
          type='button'
          onClick={handleNewRow}
          className='flex h-10 w-full items-center gap-2 rounded-300 px-3 text-left text-sm font-medium text-text-secondary transition-colors hover:bg-fill-content-hover'
        >
          <PlusIcon className='h-5 w-5' />
          {t('grid.row.newRow')}
        </button>
      )}
      {!rows?.length && readOnly && (
        <div className='flex h-24 items-center justify-center text-sm text-text-tertiary'>
          {t('board.noGroup')}
        </div>
      )}
    </div>
  );

  const activeGroupId = groups[0];

  return (
    <div className='flex w-full min-w-0 flex-1 flex-col px-3 pb-6 pt-1 text-sm'>
      {activeGroupId ? (
        <ListGroup groupId={activeGroupId} renderRow={renderRow} fallback={flatList} />
      ) : (
        flatList
      )}
    </div>
  );
}

export default List;
