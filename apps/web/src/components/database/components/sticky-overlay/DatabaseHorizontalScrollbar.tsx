import { forwardRef, useCallback, useRef } from 'react';

import { cn } from '@/lib/utils';

/**
 * Slim horizontal scrollbar that lives inside the database block bounds.
 * It is a native scroll container so dragging the thumb, clicking the track and
 * horizontal wheel/trackpad scrolling all work, while keeping the visual width
 * constrained to the database table instead of the whole page.
 */
const DatabaseHorizontalScrollbar = forwardRef<
  HTMLDivElement,
  {
    visible: boolean;
    totalSize: number;
    onScrollLeft: (left: number) => void;
    className?: string;
  }
>(({ visible, totalSize, onScrollLeft, className }, forwardedRef) => {
  const localRef = useRef<HTMLDivElement | null>(null);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      localRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  return (
    <div
      ref={setRef}
      aria-label='Scroll database columns horizontally'
      style={{
        scrollBehavior: 'auto',
        visibility: visible ? 'visible' : 'hidden',
      }}
      onScroll={(e) => {
        const scrollLeft = e.currentTarget.scrollLeft;

        if (localRef.current && Math.abs(localRef.current.scrollLeft - scrollLeft) >= 0) {
          onScrollLeft(scrollLeft);
        }
      }}
      className={cn(
        'redflowy-db-hscroll h-2.5 w-full min-w-0 shrink-0 overflow-x-auto overflow-y-hidden',
        className
      )}
    >
      <div
        style={{
          width: `${Math.max(totalSize, 1)}px`,
          height: '1px',
        }}
      />
    </div>
  );
});

export default DatabaseHorizontalScrollbar;
