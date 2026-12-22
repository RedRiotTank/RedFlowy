import { Suspense, useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  generateUserColors,
  useDispatchClearAwareness,
  useDispatchCursorAwareness,
  useDispatchUserAwareness,
} from '@/application/awareness';
import { YjsEditor } from '@/application/slate-yjs';
import { appendFirstEmptyParagraph } from '@/application/slate-yjs/utils/yjs';
import { ViewComponentProps, YjsEditorKey, YSharedRoot } from '@/application/types';
import { useAppAwareness } from '@/components/app/app.hooks';
import { Editor } from '@/components/editor';
import { useCurrentUser, useService } from '@/components/main/app.hooks';
import ViewMetaPreview from '@/components/view-meta/ViewMetaPreview';
import EditorSkeleton from '@/components/_shared/skeleton/EditorSkeleton';
import {
  DEFAULT_DOCUMENT_WIDTH,
  getDocumentContentWidth,
  getDocumentWidthSetting,
} from '@/utils/document-width';

export type DocumentProps = ViewComponentProps & {
  onEditorConnected?: (editor: YjsEditor) => void;
};

export const Document = (props: DocumentProps) => {
  const [search] = useSearchParams();
  const { doc, readOnly, viewMeta, isTemplateThumb, updatePage, onRendered, onEditorConnected, uploadFile } = props;
  const blockId = search.get('blockId') || undefined;

  const awareness = useAppAwareness(viewMeta.viewId);
  const currentUser = useCurrentUser();
  const service = useService();
  const dispatchUserAwareness = useDispatchUserAwareness(awareness);
  const dispatchCursorAwareness = useDispatchCursorAwareness(awareness);
  const { clearAwareness, clearCursor } = useDispatchClearAwareness(awareness);

  // Sync user information to awareness when component mounts or user changes
  useEffect(() => {
    if (!currentUser || !service || !awareness) return;

    const deviceId = service.getDeviceId();
    const colors = generateUserColors(currentUser.name || '');

    const userParams = {
      uid: Number(currentUser.uid),
      device_id: deviceId,
      user_name: currentUser.name || currentUser.email || 'Anonymous',
      cursor_color: colors.cursor_color,
      selection_color: colors.selection_color,
      user_avatar: currentUser.avatar || '',
    };

    dispatchUserAwareness(userParams);
  }, [currentUser, service, awareness, dispatchUserAwareness]);

  // Clean up awareness when component unmounts
  useEffect(() => {
    return () => {
      clearAwareness();
    };
  }, [clearAwareness]);

  const onJumpedBlockId = useCallback(() => {
    // do nothing
  }, []);

  const documentMap = doc?.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.document);

  const handleEnter = useCallback(
    (text: string) => {
      if (!doc) return;
      const sharedRoot = doc.getMap(YjsEditorKey.data_section) as YSharedRoot;

      appendFirstEmptyParagraph(sharedRoot, text);
    },
    [doc]
  );

  const ref = useRef<HTMLDivElement>(null);

  const handleRendered = useCallback(() => {
    if (onRendered) {
      onRendered();
    }

    const el = ref.current;

    if (!el) return;

    const scrollElement = el.closest('.MuiPaper-root');

    if (!scrollElement) {
      el.style.minHeight = `calc(100vh - 48px)`;
      return;
    }

    el.style.minHeight = `${scrollElement?.clientHeight - 64}px`;
  }, [onRendered]);

  const handleBlur = useCallback(() => {
    clearCursor();
  }, [clearCursor]);

  const editorRef = useRef<YjsEditor | null>(null);

  const handleSyncCursor = useCallback(
    (editor: YjsEditor) => {
      // Set up cursor synchronization when editor is connected
      if (currentUser && service && awareness) {
        const deviceId = service.getDeviceId();
        const colors = generateUserColors(currentUser.name || currentUser.email || '');

        const userParams = {
          uid: Number(currentUser.uid),
          device_id: deviceId,
          user_name: currentUser.name || currentUser.email || 'Anonymous',
          cursor_color: colors.cursor_color,
          selection_color: colors.selection_color,
          user_avatar: currentUser.avatar || '',
        };

        dispatchCursorAwareness(userParams, editor);
      }
    },
    [dispatchCursorAwareness, currentUser, service, awareness]
  );

  const handleEditorConnected = useCallback(
    (editor: YjsEditor) => {
      editorRef.current = editor;
      // Set up cursor synchronization when editor is connected
      handleSyncCursor(editor);
      // Call original onEditorConnected if provided
      if (onEditorConnected) {
        onEditorConnected(editor);
      }
    },
    [handleSyncCursor, onEditorConnected]
  );

  // Broadcast selection changes even when the document content does not change, and
  // periodically refresh our awareness state so late-joining collaborators see our cursor.
  useEffect(() => {
    const syncCursor = () => {
      const editor = editorRef.current;

      if (!editor || !editor.selection) return;
      try {
        handleSyncCursor(editor);
      } catch (e) {
        // ignore invalid transient selections
      }
    };

    syncCursor();
    document.addEventListener('selectionchange', syncCursor);
    const timer = window.setInterval(syncCursor, 2000);

    return () => {
      document.removeEventListener('selectionchange', syncCursor);
      window.clearInterval(timer);
    };
  }, [handleSyncCursor]);

  useEffect(() => {
    return () => {
      editorRef.current = null;
    };
  }, []);

  if (!documentMap || !viewMeta.viewId) return null;

  const widthSetting = getDocumentWidthSetting(viewMeta.extra);
  const contentWidth = getDocumentContentWidth(widthSetting);
  const isFullWidth = contentWidth === 'full';
  const titleMaxWidth = isFullWidth ? undefined : contentWidth || DEFAULT_DOCUMENT_WIDTH;

  return (
    <div ref={ref} className={'flex h-full w-full flex-col items-center'}>
      <ViewMetaPreview
        {...viewMeta}
        readOnly={readOnly}
        updatePage={updatePage}
        onEnter={readOnly ? undefined : handleEnter}
        maxWidth={titleMaxWidth}
        uploadFile={uploadFile}
        onFocus={handleBlur}
      />
      <Suspense fallback={<EditorSkeleton />}>
        <div className={'relative flex w-full justify-center'}>
          <Editor
            viewId={viewMeta.viewId}
            readSummary={isTemplateThumb}
            jumpBlockId={blockId}
            onJumpedBlockId={onJumpedBlockId}
            onRendered={handleRendered}
            onEditorConnected={handleEditorConnected}
            onSelectionChange={handleSyncCursor}
            awareness={awareness}
            {...props}
            fullWidth={isFullWidth}
            contentWidth={contentWidth}
          />
        </div>
      </Suspense>
    </div>
  );
};

export default Document;
