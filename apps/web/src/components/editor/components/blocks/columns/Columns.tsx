import { YjsEditor } from '@/application/slate-yjs';
import { CustomEditor } from '@/application/slate-yjs/command';
import { forwardRef, memo, useEffect } from 'react';
import { useSlateStatic } from 'slate-react';

import { ColumnsNode, EditorElementProps } from '@/components/editor/editor.type';

export const Columns = memo(
  forwardRef<HTMLDivElement, EditorElementProps<ColumnsNode>>(({ node, children, ...attributes }, ref) => {
    const editor = useSlateStatic() as YjsEditor;

    useEffect(() => {
      const timer = window.setTimeout(() => {
        try {
          CustomEditor.ensureColumnRatios(editor, node.blockId);
        } catch (e) {
          console.error(e);
        }
      }, 0);

      return () => window.clearTimeout(timer);
    }, [editor, node.blockId, node.children?.length]);

    return (
      <div
        ref={ref}
        {...attributes}
        className={`${attributes.className ?? ''} flex w-full min-w-0 !flex-row items-stretch gap-6 overflow-visible`}
      >
        {children}
      </div>
    );
  })
);
