import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  FieldType,
  getRowTimeString,
  RowMetaKey,
  useDatabase,
  useDatabaseContext,
  useReadOnly,
  useRowData,
  useRowMetaSelector,
} from '@/application/database-yjs';
import { getCellDataText } from '@/application/database-yjs/cell.parse';
import { useUpdateRowMetaDispatch } from '@/application/database-yjs/dispatch';
import { YDatabaseCell, YDatabaseField, YDatabaseRow, YDoc, YjsDatabaseKey, YjsEditorKey } from '@/application/types';
import { Editor } from '@/components/editor';
import { EditorSkeleton } from '@/components/_shared/skeleton/EditorSkeleton';
import {
  copyDocumentContent,
  ROW_DOCUMENT_READY_EVENT,
} from '@/components/database/calendar/documentPreview';

export const DatabaseRowSubDocument = memo(({ rowId }: { rowId: string }) => {
  const meta = useRowMetaSelector(rowId);
  const readOnly = useReadOnly();
  const documentId = meta?.documentId;
  const templateDocumentId = meta?.templateDocumentId;
  const context = useDatabaseContext();
  const database = useDatabase();
  const row = useRowData(rowId) as YDatabaseRow | undefined;
  const checkIfRowDocumentExists = context.checkIfRowDocumentExists;

  const getCellData = useCallback(
    (cell: YDatabaseCell, field: YDatabaseField) => {
      if (!row) return '';
      const type = Number(field?.get(YjsDatabaseKey.type));

      if (type === FieldType.CreatedTime) {
        return getRowTimeString(field, row.get(YjsDatabaseKey.created_at)) || '';
      } else if (type === FieldType.LastEditedTime) {
        return getRowTimeString(field, row.get(YjsDatabaseKey.last_modified)) || '';
      } else if (cell) {
        try {
          return getCellDataText(cell, field);
        } catch (e) {
          console.error(e);
          return '';
        }
      }

      return '';
    },
    [row]
  );

  const properties = useMemo(() => {
    const obj = {};

    if (!row) return obj;

    const cells = row.get(YjsDatabaseKey.cells);
    const fields = database.get(YjsDatabaseKey.fields);
    const fieldIds = Array.from(fields.keys());

    fieldIds.forEach((fieldId) => {
      const cell = cells.get(fieldId);
      const field = fields.get(fieldId);
      const name = field?.get(YjsDatabaseKey.name);

      if (name) {
        Object.assign(obj, {
          [name]: getCellData(cell, field),
        });
      }
    });

    return obj;
  }, [database, getCellData, row]);

  const { createOrphanedView, loadView } = context;
  const updateRowMeta = useUpdateRowMetaDispatch(rowId);

  const [loading, setLoading] = useState(true);
  const [doc, setDoc] = useState<YDoc | null>(null);

  const handleCreateDocument = useCallback(
    async (documentId: string) => {
      if (!createOrphanedView || !documentId) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setDoc(null);
        await createOrphanedView({ document_id: documentId });

        const doc = await loadView?.(documentId, true, true);

        if (doc && templateDocumentId && templateDocumentId !== documentId) {
          try {
            const templateDoc = await loadView?.(templateDocumentId, true);

            if (templateDoc) {
              copyDocumentContent(templateDoc, doc);
            }
            // eslint-disable-next-line
          } catch (templateError: any) {
            console.error('Failed to copy row template document', templateError);
          }
        }

        if (doc) {
          setDoc(doc);
          window.dispatchEvent(
            new CustomEvent(ROW_DOCUMENT_READY_EVENT, {
              detail: { rowId, documentId },
            })
          );
        }
        // eslint-disable-next-line
      } catch (e: any) {
        toast.error(e.message);
      } finally {
        setLoading(false);
      }
    },
    [createOrphanedView, documentId, loadView, rowId, templateDocumentId]
  );
  const document = doc?.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.document);

  const handleOpenDocument = useCallback(
    async (documentId: string) => {
      if (!loadView) return;
      setLoading(true);
      try {
        setDoc(null);
        const doc = await loadView(documentId, true);

        setDoc(doc);
        window.dispatchEvent(
          new CustomEvent(ROW_DOCUMENT_READY_EVENT, {
            detail: { rowId, documentId },
          })
        );
        // eslint-disable-next-line
      } catch (e: any) {
        console.error(e);
        toast.error(e.message);
      } finally {
        setLoading(false);
      }
    },
    [loadView]
  );

  useEffect(() => {
    if (!documentId) return;

    void (async () => {
      try {
        // The existence endpoint resolves the deterministic row-document collab
        // from the row id, so pass rowId rather than the derived documentId.
        await checkIfRowDocumentExists?.(rowId);
        void handleOpenDocument(documentId);
      } catch (e) {
        void handleCreateDocument(documentId);
      }
    })();
  }, [handleOpenDocument, documentId, handleCreateDocument, checkIfRowDocumentExists, rowId]);

  const getMoreAIContext = useCallback(() => {
    return JSON.stringify(properties);
  }, [properties]);

  if (loading) {
    return <EditorSkeleton />;
  }

  if (!document || !doc || !documentId || !row) return null;
  return (
    <Editor
      {...context}
      fullWidth
      viewId={documentId}
      doc={doc}
      readOnly={readOnly}
      getMoreAIContext={getMoreAIContext}
      onWordCountChange={(_, { characters }) => {
        updateRowMeta(RowMetaKey.IsDocumentEmpty, characters <= 0);
      }}
    />
  );
});

export default DatabaseRowSubDocument;
