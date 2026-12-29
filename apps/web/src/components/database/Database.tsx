import { debounce } from 'lodash-es';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  AppendBreadcrumb,
  CreateFolderViewPayload,
  CreateRowDoc,
  LoadView,
  LoadViewMeta,
  RowId,
  UIVariant,
  YDatabase,
  YDoc,
  YjsDatabaseKey,
  YjsEditorKey,
} from '@/application/types';
import { DatabaseRow } from '@/components/database/DatabaseRow';
import DatabaseRowModal from '@/components/database/DatabaseRowModal';
import DatabaseViews from '@/components/database/DatabaseViews';

import { DatabaseContextProvider } from './DatabaseContext';

export interface Database2Props {
  workspaceId: string;
  doc: YDoc;
  readOnly?: boolean;
  createRowDoc?: CreateRowDoc;
  loadView?: LoadView;
  navigateToView?: (viewId: string, blockId?: string) => Promise<void>;
  loadViewMeta?: LoadViewMeta;
  viewId: string;
  iidName: string;
  rowId?: string;
  appendBreadcrumb?: AppendBreadcrumb;
  onChangeView: (viewId: string) => void;
  onOpenRowPage?: (rowId: string) => void;
  visibleViewIds: string[];
  iidIndex: string;
  variant?: UIVariant;
  onRendered?: () => void;
  isDocumentBlock?: boolean;
  paddingStart?: number;
  paddingEnd?: number;
  showActions?: boolean;
  createFolderView?: (payload: CreateFolderViewPayload) => Promise<string>;
}

function Database(props: Database2Props) {
  const {
    doc,
    createRowDoc,
    viewId,
    iidIndex,
    iidName,
    visibleViewIds,
    rowId,
    onChangeView,
    onOpenRowPage,
    appendBreadcrumb,
    readOnly = true,
    loadView,
    navigateToView,
  } = props;
  const database = doc.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.database) as YDatabase | null;
  const primaryView = database?.get(YjsDatabaseKey.views)?.get(iidIndex);
  const activeView = database?.get(YjsDatabaseKey.views)?.get(viewId);

  const primaryRowOrders = primaryView?.get(YjsDatabaseKey.row_orders);
  const activeRowOrders = activeView?.get(YjsDatabaseKey.row_orders);
  const [rowIds, setRowIds] = useState<RowId[]>([]);
  const [rowDocMap, setRowDocMap] = useState<Record<RowId, YDoc> | null>(null);

  const databaseId = String(database?.get(YjsDatabaseKey.id) || doc.guid);
  const updateRowMap = useCallback(async () => {
    const newRowMap: Record<RowId, YDoc> = {};

    if (!rowIds || !createRowDoc || !databaseId) return;

    const batchSize = 100;

    for (let index = 0; index < rowIds.length; index += batchSize) {
      const batch = rowIds.slice(index, index + batchSize).filter(Boolean);
      const docs = await Promise.all(
        batch.map(async (id) => {
          const rowKey = `${databaseId}_rows_${id}`;
          const rowDoc = await createRowDoc(rowKey);

          return [id, rowDoc] as const;
        })
      );

      docs.forEach(([id, rowDoc]) => {
        newRowMap[id] = rowDoc;
      });
    }

    setRowDocMap(newRowMap);
  }, [createRowDoc, databaseId, doc.guid, rowId, rowIds]);

  const debounceUpdateRowMap = useMemo(() => {
    return debounce(updateRowMap, 200);
  }, [updateRowMap]);

  useEffect(() => {
    void debounceUpdateRowMap();
  }, [debounceUpdateRowMap]);

  const createNewRowDoc = useCallback(
    async (rowKey: string) => {
      if (!createRowDoc) {
        throw new Error('createRowDoc function is not provided');
      }

      const rowDoc = await createRowDoc(rowKey);

      return rowDoc;
    },
    [createRowDoc]
  );

  const handleUpdateRowDocMap = useCallback(async () => {
    const ids = new Set<string>();
    const activeIds = activeRowOrders?.toJSON() || [];
    const primaryIds = primaryRowOrders?.toJSON() || [];

    // Each saved view owns its row order. Load documents for the active view
    // and keep the primary view's rows available for row pages/modals. Also
    // include an explicitly opened row id so quick-create buttons and deep
    // links can render the row before its order update reaches the server.
    activeIds.forEach(({ id }: { id: string }) => ids.add(id));
    primaryIds.forEach(({ id }: { id: string }) => ids.add(id));
    if (rowId) ids.add(rowId);

    setRowIds(Array.from(ids));
  }, [activeRowOrders, primaryRowOrders, rowId]);

  useEffect(() => {
    void handleUpdateRowDocMap();

    activeRowOrders?.observe(handleUpdateRowDocMap);
    primaryRowOrders?.observe(handleUpdateRowDocMap);
    return () => {
      activeRowOrders?.unobserve(handleUpdateRowDocMap);
      primaryRowOrders?.unobserve(handleUpdateRowDocMap);
    };
  }, [activeRowOrders, handleUpdateRowDocMap, primaryRowOrders]);

  const [openModalRowId, setOpenModalRowId] = useState<string | null>(null);
  const [openModalViewId, setOpenModalViewId] = useState<string | null>(null);
  const [openModalRowDatabaseDoc, setOpenModalRowDatabaseDoc] = useState<YDoc | null>(null);
  const [openModalRowDocMap, setOpenModalRowDocMap] = useState<Record<RowId, YDoc> | null>(null);

  const handleOpenRow = useCallback(
    async (rowId: string, viewId?: string) => {
      if (readOnly) {
        if (viewId) {
          void navigateToView?.(viewId, rowId);
          return;
        }

        onOpenRowPage?.(rowId);
        return;
      }

      if (viewId) {
        try {
          const viewDoc = await loadView?.(viewId);

          if (!viewDoc) {
            void navigateToView?.(viewId);
            return;
          }

          setOpenModalViewId(viewId);
          setOpenModalRowDatabaseDoc(viewDoc);
          const database = viewDoc.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.database) as YDatabase;

          const rowDoc = await createRowDoc?.(`${viewDoc.guid}_rows_${rowId}`);

          if (!rowDoc) {
            throw new Error('Row document not found');
          }

          setOpenModalRowDocMap({ [rowId]: rowDoc });
        } catch (e) {
          console.error(e);
        }
      }

      setOpenModalRowId(rowId);
    },
    [createRowDoc, loadView, navigateToView, onOpenRowPage, readOnly]
  );

  const handleCloseRowModal = useCallback(() => {
    setOpenModalRowId(null);
    setOpenModalRowDocMap(null);
    setOpenModalRowDatabaseDoc(null);
    setOpenModalViewId(null);
  }, []);

  if (!rowDocMap || !viewId) {
    return null;
  }

  return (
    <div className={'flex w-full flex-1 justify-center'}>
      <DatabaseContextProvider
        {...props}
        isDatabaseRowPage={!!rowId}
        navigateToRow={handleOpenRow}
        databaseDoc={doc}
        rowDocMap={rowDocMap}
        readOnly={readOnly}
        createRowDoc={createNewRowDoc}
      >
        {rowId ? (
          <DatabaseRow appendBreadcrumb={appendBreadcrumb} rowId={rowId} />
        ) : (
          <div className='appflowy-database relative flex w-full flex-1 select-text flex-col overflow-y-hidden'>
            <DatabaseViews
              visibleViewIds={visibleViewIds}
              iidIndex={iidIndex}
              viewName={iidName}
              onChangeView={onChangeView}
              viewId={viewId}
            />
          </div>
        )}
      </DatabaseContextProvider>
      {openModalRowId && (
        <DatabaseContextProvider
          {...props}
          viewId={openModalViewId || viewId}
          iidIndex={openModalViewId || iidIndex}
          databaseDoc={openModalRowDatabaseDoc || doc}
          rowDocMap={openModalRowDocMap || rowDocMap}
          isDatabaseRowPage={false}
          navigateToRow={handleOpenRow}
          readOnly={readOnly}
          createRowDoc={createNewRowDoc}
        >
          <DatabaseRowModal
            rowId={openModalRowId}
            open={Boolean(openModalRowId)}
            openPage={onOpenRowPage}
            onOpenChange={(status) => {
              if (!status) {
                handleCloseRowModal();
              } else {
                setOpenModalRowId(openModalRowId);
              }
            }}
          />
        </DatabaseContextProvider>
      )}
    </div>
  );
}

export default Database;
