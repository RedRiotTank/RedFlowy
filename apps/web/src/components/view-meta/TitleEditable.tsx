import { debounce } from 'lodash-es';
import { memo, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

const isCursorAtEnd = (el: HTMLDivElement) => {
  return getCursorOffset(el) === (el.textContent || '').length;
};

const getCursorOffset = (el: HTMLDivElement) => {
  const selection = window.getSelection();

  if (!selection || selection.rangeCount === 0) return 0;

  const range = selection.getRangeAt(0);

  if (!el.contains(range.startContainer)) return 0;

  const before = range.cloneRange();

  before.selectNodeContents(el);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().length;
};

const setCursorOffset = (el: HTMLDivElement, offset: number) => {
  const selection = window.getSelection();

  if (!selection) return;

  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, offset);
  let node = walker.nextNode() as Text | null;
  let placed = false;

  while (node) {
    const length = node.textContent?.length || 0;

    if (remaining <= length) {
      range.setStart(node, remaining);
      range.collapse(true);
      placed = true;
      break;
    }

    remaining -= length;
    node = walker.nextNode() as Text | null;
  }

  if (!placed) {
    range.selectNodeContents(el);
    range.collapse(false);
  }

  selection.removeAllRanges();
  selection.addRange(range);
};

function TitleEditable({
  viewId,
  name,
  onUpdateName,
  onEnter,
  onFocus,
}: {
  viewId: string;
  name: string;
  onUpdateName: (name: string) => void;
  onEnter?: (text: string) => void;
  onFocus?: () => void;
}) {
  const { t } = useTranslation();
  const onUpdateNameRef = useRef(onUpdateName);

  onUpdateNameRef.current = onUpdateName;

  const debounceUpdateName = useMemo(() => {
    return debounce((value: string) => {
      onUpdateNameRef.current(value);
    }, 250);
  }, []);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      debounceUpdateName.cancel();
    };
  }, [debounceUpdateName]);

  useEffect(() => {
    const contentBox = contentRef.current;

    if (!contentBox || contentBox.textContent === name) return;

    const isFocused = document.activeElement === contentBox;
    const offset = isFocused ? getCursorOffset(contentBox) : 0;

    contentBox.textContent = name;

    if (isFocused) {
      setCursorOffset(contentBox, Math.min(offset, name.length));
    }
  }, [name]);

  const focusedTextbox = () => {
    const contentBox = contentRef.current;

    if (!contentBox) return;

    const textbox = document.getElementById(`editor-${viewId}`) as HTMLElement;

    textbox?.focus();
  };

  useEffect(() => {
    const contentBox = contentRef.current;

    if (!contentBox) return;
    contentBox.focus();
    if (contentBox.textContent !== '') {
      setCursorOffset(contentBox, contentBox.textContent?.length || 0);
    }
  }, []);

  return (
    <div
      ref={contentRef}
      suppressContentEditableWarning={true}
      id={`editor-title-${viewId}`}
      style={{
        wordBreak: 'break-word',
      }}
      className={
        'custom-caret relative flex-1 cursor-text whitespace-pre-wrap break-words empty:before:text-text-tertiary empty:before:content-[attr(data-placeholder)] focus:outline-none'
      }
      data-placeholder={t('menuAppHeader.defaultNewPageName')}
      contentEditable={true}
      aria-readonly={false}
      autoFocus={true}
      onFocus={() => {
        onFocus?.();
      }}
      onInput={() => {
        if (!contentRef.current) return;
        debounceUpdateName(contentRef.current.textContent || '');
        if (contentRef.current.innerHTML === '<br>') {
          contentRef.current.innerHTML = '';
        }
      }}
      onBlur={() => {
        debounceUpdateName.flush();
      }}
      onKeyDown={(e) => {
        if (!contentRef.current) return;
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          if (e.key === 'Enter') {
            const offset = getCursorOffset(contentRef.current);
            const currentText = contentRef.current.textContent || '';
            const beforeText = currentText.slice(0, offset);
            const afterText = currentText.slice(offset);

            contentRef.current.textContent = beforeText;
            debounceUpdateName.cancel();
            onUpdateName(beforeText);
            onEnter?.(afterText);

            setTimeout(() => {
              focusedTextbox();
            }, 0);
          } else {
            debounceUpdateName.cancel();
            onUpdateName(contentRef.current.textContent || '');
          }
        } else if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && isCursorAtEnd(contentRef.current))) {
          e.preventDefault();
          focusedTextbox();
        }
      }}
    />
  );
}

export default memo(TitleEditable);
