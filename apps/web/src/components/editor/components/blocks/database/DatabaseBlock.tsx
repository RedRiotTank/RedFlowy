import CircularProgress from '@mui/material/CircularProgress';
import { forwardRef, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Element } from 'slate';
import { useReadOnly, useSlateStatic } from 'slate-react';

import { View, YDoc, YjsDatabaseKey, YjsEditorKey } from '@/application/types';
import { Database } from '@/components/database';
import { DatabaseNode, EditorElementProps } from '@/components/editor/editor.type';
import { useEditorContext } from '@/components/editor/EditorContext';

export const DatabaseBlock = memo(
  forwardRef<HTMLDivElement, EditorElementProps<DatabaseNode>>(({ node, children, ...attributes }, ref) => {
    const { t } = useTranslation();
    const viewId = node.data.view_id;
    const context = useEditorContext();
    const workspaceId = context.workspaceId;
    const navigateToView = context?.navigateToView;
    const loadView = context?.loadView;
    const createRowDoc = context?.createRowDoc;

    const [notFound, setNotFound] = useState(false);
    const [doc, setDoc] = useState<YDoc | null>(null);

    useEffect(() => {
      if (!viewId) return;
      void (async () => {
        try {
          const view = await loadView?.(viewId);

          if (!view) {
            throw new Error('View not found');
          }

          setDoc(view);
        } catch (e) {
          setNotFound(true);
        }
      })();
    }, [viewId, loadView]);

    const [selectedViewId, setSelectedViewId] = useState<string>(viewId);
    const [visibleViewIds, setVisibleViewIds] = useState<string[]>([]);
    const [iidName, setIidName] = useState<string>('');

    const viewIdsRef = useRef<string[]>([viewId]);

    useEffect(() => {
      viewIdsRef.current = visibleViewIds;
    }, [visibleViewIds]);

    const updateVisibleViewIds = useCallback(async (meta: View | null) => {
      if (!meta) {
        return;
      }

      const viewIds = meta.children.map((v) => v.view_id) || [];

      viewIds.unshift(meta.view_id);

      setIidName(meta.name);

      setVisibleViewIds(viewIds);
    }, []);

    const loadViewMeta = useCallback(
      async (id: string, callback?: (meta: View | null) => void) => {
        if (id === viewId) {
          try {
            const meta = await context?.loadViewMeta?.(viewId, updateVisibleViewIds);

            if (meta) {
              await updateVisibleViewIds(meta);
              return meta;
            }
          } catch (e) {
            setNotFound(true);
          }

          return Promise.reject(new Error('View not found'));
        } else {
          const meta = await context?.loadViewMeta?.(id, callback);

          if (meta) {
            return meta;
          }

          return Promise.reject(new Error('View not found'));
        }
      },
      [context, updateVisibleViewIds, viewId]
    );

    useLayoutEffect(() => {
      void loadViewMeta(viewId).then(() => {
        if (!viewIdsRef.current.includes(viewId) && viewIdsRef.current.length > 0) {
          setSelectedViewId(viewIdsRef.current[0]);
        } else {
          setSelectedViewId(viewId);
        }
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const onChangeView = useCallback((viewId: string) => {
      setSelectedViewId(viewId);
    }, []);

    const handleNavigateToRow = useCallback(
      async (rowId: string) => {
        if (!viewId) return;
        await navigateToView?.(viewId, rowId);
      },
      [navigateToView, viewId]
    );
    const editor = useSlateStatic();
    const readOnly = useReadOnly() || editor.isElementReadOnly(node as unknown as Element);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const selectedView = useMemo(() => {
      const database = doc?.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.database);

      return database?.get(YjsDatabaseKey.views)?.get(selectedViewId);
    }, [doc, selectedViewId]);

    return (
      <>
        <div {...attributes} contentEditable={readOnly ? false : undefined} className={`relative w-full cursor-pointer`}>
          <div ref={ref} className={'absolute left-0 top-0 h-full w-full caret-transparent'}>
            {children}
          </div>

          <div
            contentEditable={false}
            ref={containerRef}
            className={`container-bg relative my-1 flex w-full min-w-0 select-none flex-col overflow-hidden`}
          >
            {selectedViewId && doc ? (
              <div className={'relative w-full min-w-0'}>
                <Database
                  {...context}
                  workspaceId={workspaceId}
                  doc={doc}
                  rowId={undefined}
                  iidIndex={viewId}
                  viewId={selectedViewId}
                  createRowDoc={createRowDoc}
                  loadView={loadView}
                  navigateToView={navigateToView}
                  onOpenRowPage={handleNavigateToRow}
                  loadViewMeta={loadViewMeta}
                  iidName={iidName}
                  visibleViewIds={visibleViewIds}
                  onChangeView={onChangeView}
                  showActions={true}
                  paddingStart={0}
                  paddingEnd={0}
                  isDocumentBlock={true}
                />
              </div>
            ) : (
              <div
                className={
                  'flex h-full w-full flex-col items-center justify-center gap-2 rounded bg-background-primary px-16 py-10 text-text-secondary max-md:px-4'
                }
              >
                {notFound ? (
                  <>
                    <div className={'text-base font-medium'}>{t('publish.hasNotBeenPublished')}</div>
                  </>
                ) : (
                  <CircularProgress size={20} />
                )}
              </div>
            )}
          </div>
        </div>
      </>
    );
  }),
  (prevProps, nextProps) => prevProps.node.data.view_id === nextProps.node.data.view_id
);

export default DatabaseBlock;
