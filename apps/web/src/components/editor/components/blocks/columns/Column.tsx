import { YjsEditor } from '@/application/slate-yjs';
import { CustomEditor } from '@/application/slate-yjs/command';
import { BlockType } from '@/application/types';
import { ColumnNode, EditorElementProps } from '@/components/editor/editor.type';
import { useEditorContext } from '@/components/editor/EditorContext';
import { forwardRef, memo, useCallback, type PointerEvent as ReactPointerEvent } from 'react';
import { Element, Node } from 'slate';
import { ReactEditor, useSlateStatic } from 'slate-react';

export const Column = memo(
  forwardRef<HTMLDivElement, EditorElementProps<ColumnNode>>(({ node, children, ...attributes }, ref) => {
    const editor = useSlateStatic() as YjsEditor;
    const { readOnly } = useEditorContext();
    let columnsNode: Element | null = null;
    let columnNodes: Element[] = [];

    try {
      const path = ReactEditor.findPath(editor, node);
      const parentPath = path.slice(0, -1);
      const parent = Node.get(editor, parentPath);

      if (Element.isElement(parent) && parent.type === BlockType.ColumnsBlock) {
        columnsNode = parent;
        columnNodes = parent.children.filter(
          (child): child is Element =>
            Element.isElement(child) && child.type === BlockType.ColumnBlock && Boolean((child as ColumnNode).blockId)
        );
      }
    } catch (e) {
      // Block may be in the middle of a structural update.
    }

    const currentIndex = columnNodes.findIndex((child) => (child as ColumnNode).blockId === node.blockId);
    const nextColumn = currentIndex >= 0 ? columnNodes[currentIndex + 1] : undefined;
    const nextColumnId = (nextColumn as ColumnNode | undefined)?.blockId;

    const handlePointerDown = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!columnsNode || !nextColumnId || currentIndex < 0 || !nextColumn) return;
        event.preventDefault();
        event.stopPropagation();

        const columnDoms = columnNodes.map(
          (child) => ReactEditor.toDOMNode(editor, child) as HTMLElement
        );
        const rects = columnDoms.map((dom) => dom.getBoundingClientRect());
        const totalWidth = rects.reduce((sum, rect) => sum + rect.width, 0);

        if (totalWidth <= 0) return;

        const nextIndex = currentIndex + 1;
        const currentDom = columnDoms[currentIndex];
        const nextDom = columnDoms[nextIndex];

        if (!currentDom || !nextDom) return;

        const startRatios = rects.map((rect) => rect.width / totalWidth);
        const startCurrent = startRatios[currentIndex];
        const startNext = startRatios[nextIndex];
        const startX = event.clientX;
        const minRatio = Math.max(0.05, Math.min(0.15, 72 / totalWidth));
        const previousCursor = document.body.style.cursor;
        const previousUserSelect = document.body.style.userSelect;
        let lastCurrent = startCurrent;
        let lastNext = startNext;
        let moved = false;

        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        const cleanup = () => {
          window.removeEventListener('pointermove', handleMove);
          window.removeEventListener('pointerup', handleUp);
          window.removeEventListener('pointercancel', handleCancel);
          document.body.style.cursor = previousCursor;
          document.body.style.userSelect = previousUserSelect;
        };

        const handleMove = (moveEvent: PointerEvent) => {
          const delta = (moveEvent.clientX - startX) / totalWidth;
          const sum = startCurrent + startNext;
          let currentRatio = startCurrent + delta;
          let nextRatio = startNext - delta;

          if (currentRatio < minRatio) {
            currentRatio = minRatio;
            nextRatio = sum - currentRatio;
          }
          if (nextRatio < minRatio) {
            nextRatio = minRatio;
            currentRatio = sum - nextRatio;
          }
          currentRatio = Math.max(minRatio, currentRatio);
          nextRatio = Math.max(minRatio, nextRatio);

          lastCurrent = currentRatio;
          lastNext = nextRatio;
          moved = true;
          currentDom.style.flexGrow = String(currentRatio * 1000);
          nextDom.style.flexGrow = String(nextRatio * 1000);
        };

        const handleUp = () => {
          cleanup();
          if (
            moved &&
            (Math.abs(lastCurrent - startCurrent) > 0.0005 || Math.abs(lastNext - startNext) > 0.0005)
          ) {
            CustomEditor.setColumnRatios(editor, [
              { columnId: node.blockId, ratio: lastCurrent },
              { columnId: nextColumnId, ratio: lastNext },
            ]);
          } else {
            currentDom.style.flexGrow = String(startCurrent * 1000);
            nextDom.style.flexGrow = String(startNext * 1000);
          }
        };

        const handleCancel = () => {
          cleanup();
          currentDom.style.flexGrow = String(startCurrent * 1000);
          nextDom.style.flexGrow = String(startNext * 1000);
        };

        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleUp);
        window.addEventListener('pointercancel', handleCancel);
      },
      [columnsNode, currentIndex, editor, nextColumn, nextColumnId, columnNodes, node.blockId]
    );

    return (
      <div
        ref={ref}
        {...attributes}
        className={`${attributes.className ?? ''} relative min-w-0 overflow-visible`}
      >
        {children}
        {!readOnly && nextColumnId && (
          <div
            contentEditable={false}
            role={'separator'}
            aria-orientation={'vertical'}
            aria-label={'Resize column'}
            title={'Drag to resize column'}
            onPointerDown={handlePointerDown}
            className={
              'group absolute -right-3 top-0 bottom-0 z-20 flex w-6 cursor-col-resize touch-none select-none items-center justify-center'
            }
          >
            <div
              className={
                'h-full w-[2px] rounded-full bg-border-primary/40 transition-colors group-hover:bg-border-theme-thick group-active:bg-border-theme-thick'
              }
            />
          </div>
        )}
      </div>
    );
  })
);
