import { useCellSelector, usePrimaryFieldId } from '@/application/database-yjs';
import { Cell } from '@/components/database/components/cell';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import DatabaseRowContextMenu from '@/components/database/components/context-menu/DatabaseRowContextMenu';
import { AppContextMenuPosition } from '@/components/_shared/context-menu/AppContextMenu';

function NoDateRow({ rowId }: { rowId: string }) {
  // const navigateToRow = useNavigateToRow();
  const primaryFieldId = usePrimaryFieldId();
  const cell = useCellSelector({
    rowId,
    fieldId: primaryFieldId || '',
  });
  const { t } = useTranslation();
  const [contextMenuPosition, setContextMenuPosition] = useState<AppContextMenuPosition | null>(null);

  if (!primaryFieldId || !cell?.data) {
    return <div className={'text-xs text-text-secondary'}>{t('grid.row.titlePlaceholder')}</div>;
  }

  return (
    <>
      <div
        onContextMenuCapture={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setContextMenuPosition({ x: event.clientX, y: event.clientY });
        }}
        className={'w-full hover:text-text-action'}
      >
        <Cell wrap readOnly cell={cell} rowId={rowId} fieldId={primaryFieldId} />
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

export default NoDateRow;
