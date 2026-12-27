import * as Y from 'yjs';

import { RowMetaKey } from '@/application/database-yjs/database.type';
import { getMetaIdMap } from '@/application/database-yjs/row_meta';
import {
  createBlock,
  getChildrenArray,
  getText,
  updateBlockParent,
} from '@/application/slate-yjs/utils/yjs';
import { BlockType, YBlock, YDoc, YjsEditorKey, YSharedRoot } from '@/application/types';

export const CALENDAR_TEMPLATE_PAGE_META_KEY = 'calendar_template_page_id';

export interface DocumentPreviewBlock {
  blockId: string;
  type: string;
  text: string;
  checked?: boolean;
}

export interface DocumentPreview {
  blocks: DocumentPreviewBlock[];
  totalTodos: number;
  checkedTodos: number;
}

export function getRowDocumentId(rowId: string) {
  return getMetaIdMap(rowId).get(RowMetaKey.DocumentId) || '';
}

function getDocumentMap(doc?: YDoc | null) {
  return doc?.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.document) as
    | Y.Map<unknown>
    | undefined;
}

function readTextValue(value: unknown) {
  if (typeof value === 'string') return value;
  if (value instanceof Y.Text) return value.toString();
  if (value && typeof (value as { toString?: () => string }).toString === 'function') {
    const text = (value as { toString: () => string }).toString();

    return text === '[object Object]' ? '' : text;
  }

  return '';
}

function readCheckedValue(block: Y.Map<unknown>) {
  try {
    const raw = block.get('data');

    if (typeof raw === 'string') {
      const parsed = JSON.parse(raw) as { checked?: boolean };

      return Boolean(parsed.checked);
    }
  } catch (e) {
    // ignore malformed block data
  }

  return false;
}

export function extractDocumentPreview(doc?: YDoc | null): DocumentPreview {
  const blocks: DocumentPreviewBlock[] = [];

  try {
    const document = getDocumentMap(doc);

    if (!document) return { blocks, totalTodos: 0, checkedTodos: 0 };

    const blockMap = document.get('blocks') as Y.Map<Y.Map<unknown>> | undefined;
    const meta = document.get('meta') as Y.Map<unknown> | undefined;
    const textMap = meta?.get('text_map') as Y.Map<unknown> | undefined;
    const childrenMap = meta?.get('children_map') as Y.Map<unknown> | undefined;
    const pageId = document.get('page_id') as string | undefined;

    if (!blockMap || !textMap) return { blocks, totalTodos: 0, checkedTodos: 0 };

    const getChildren = (id: string) => {
      const raw = childrenMap?.get(id);
      const children = Array.isArray(raw)
        ? raw
        : (raw as { toJSON?: () => unknown } | undefined)?.toJSON?.();

      return Array.isArray(children) ? children.map(String) : [];
    };

    const collect = (blockId: string, depth = 0) => {
      const block = blockMap.get(blockId);

      if (!block) return;

      const ty = String(block.get('ty') || '');
      const externalId = block.get('external_id');
      const text = typeof externalId === 'string' ? readTextValue(textMap.get(externalId)) : '';

      if (ty && ty !== 'page' && depth < 8) {
        if (ty === 'todo_list') {
          blocks.push({
            blockId,
            type: ty,
            text,
            checked: readCheckedValue(block),
          });
        } else if (text.trim() || ty === 'divider') {
          blocks.push({
            blockId,
            type: ty,
            text,
          });
        }
      }

      getChildren(blockId).forEach((childId) => {
        if (childId !== externalId) {
          collect(childId, depth + 1);
        }
      });
    };

    if (pageId) {
      collect(pageId);
    }
  } catch (e) {
    // return whatever was collected
  }

  const todos = blocks.filter((block) => block.type === 'todo_list');

  return {
    blocks,
    totalTodos: todos.length,
    checkedTodos: todos.filter((block) => block.checked).length,
  };
}

export function toggleDocumentTodo(doc: YDoc, blockId: string, checked?: boolean) {
  try {
    const document = getDocumentMap(doc);
    const blockMap = document?.get('blocks') as Y.Map<Y.Map<unknown>> | undefined;
    const block = blockMap?.get(blockId);

    if (!block) return false;

    const current = readCheckedValue(block);
    const next = checked === undefined ? !current : checked;
    let data: Record<string, unknown> = {};

    try {
      const raw = block.get('data');

      if (typeof raw === 'string') {
        data = JSON.parse(raw) as Record<string, unknown>;
      }
    } catch (e) {
      data = {};
    }

    data.checked = next;
    block.set('data', JSON.stringify(data));
    return next;
  } catch (e) {
    return false;
  }
}

export function copyDocumentContent(
  sourceDoc: YDoc,
  targetDoc: YDoc,
  toggleBlockId?: string
) {
  try {
    const sourceDocument = getDocumentMap(sourceDoc);
    const targetDocument = getDocumentMap(targetDoc);

    if (!sourceDocument || !targetDocument) return false;

    const sourceBlocks = sourceDocument.get('blocks') as Y.Map<Y.Map<unknown>> | undefined;
    const sourceMeta = sourceDocument.get('meta') as Y.Map<unknown> | undefined;

    if (!sourceBlocks || !sourceMeta) return false;

    targetDoc.transact(() => {
      const targetBlocks = targetDocument.get('blocks') as Y.Map<Y.Map<unknown>> | undefined;
      const targetMeta = targetDocument.get('meta') as Y.Map<unknown> | undefined;

      if (!targetBlocks || !targetMeta) return;

      Array.from(targetBlocks.keys()).forEach((key) => targetBlocks.delete(key));
      Array.from(targetMeta.keys()).forEach((key) => targetMeta.delete(key));

      sourceBlocks.forEach((block, blockId) => {
        const copied = new Y.Map<unknown>();

        block.forEach((value, key) => {
          copied.set(key, value);
        });
        targetBlocks.set(blockId, copied);
      });

      sourceMeta.forEach((value, key) => {
        if (key === 'children_map' && value instanceof Y.Map) {
          const copiedChildren = new Y.Map<Y.Array<string>>();

          value.forEach((children, id) => {
            const array = new Y.Array<string>();

            if (children instanceof Y.Array) {
              array.push(children.toArray().map(String));
            } else if (Array.isArray(children)) {
              array.push(children.map(String));
            }

            copiedChildren.set(String(id), array);
          });
          targetMeta.set('children_map', copiedChildren);
        } else if (key === 'text_map' && value instanceof Y.Map) {
          const copiedTexts = new Y.Map<Y.Text>();

          value.forEach((textValue, id) => {
            const text = readTextValue(textValue);
            const yText = new Y.Text();

            if (text) yText.insert(0, text);
            copiedTexts.set(String(id), yText);
          });
          targetMeta.set('text_map', copiedTexts);
        } else if (!(value instanceof Y.Map) && !(value instanceof Y.Array)) {
          targetMeta.set(key, value);
        }
      });

      targetDocument.set('page_id', sourceDocument.get('page_id'));

      if (toggleBlockId) {
        const targetBlocksMap = targetDocument.get('blocks') as Y.Map<Y.Map<unknown>>;
        const block = targetBlocksMap.get(toggleBlockId);

        if (block) {
          let data: Record<string, unknown> = {};

          try {
            const raw = block.get('data');

            if (typeof raw === 'string') {
              data = JSON.parse(raw) as Record<string, unknown>;
            }
          } catch (e) {
            data = {};
          }

          data.checked = !Boolean(data.checked);
          block.set('data', JSON.stringify(data));
        }
      }
    });

    return true;
  } catch (e) {
    console.error('Failed to copy template document', e);
    return false;
  }
}


export function appendDocumentTodo(doc: YDoc, text: string, checked = false) {
  try {
    const sharedRoot = doc.getMap(YjsEditorKey.data_section) as YSharedRoot;
    const document = getDocumentMap(doc);

    if (!document) return '';

    const pageId = document.get(YjsEditorKey.page_id) as string;
    const blocks = document.get(YjsEditorKey.blocks) as Y.Map<Y.Map<unknown>> | undefined;
    const pageBlock = blocks?.get(pageId);

    if (!pageId || !pageBlock) return '';

    let blockId = '';

    doc.transact(() => {
      const block = createBlock(sharedRoot, {
        ty: BlockType.TodoListBlock,
        data: { checked },
      });

      blockId = String(block.get(YjsEditorKey.block_id) || '');
      const parentChildren = getChildrenArray(
        String(pageBlock.get(YjsEditorKey.block_children) || pageId),
        sharedRoot
      );

      updateBlockParent(sharedRoot, block, pageBlock as unknown as YBlock, parentChildren?.length || 0);

      const textId = block.get(YjsEditorKey.block_external_id) as string;
      const yText = getText(textId, sharedRoot);

      if (yText && text) {
        yText.insert(0, text);
      }
    });

    return blockId;
  } catch (e) {
    console.error('Failed to add checkbox to template document', e);
    return '';
  }
}

export function removeDocumentTodo(doc: YDoc, blockId: string) {
  try {
    const document = getDocumentMap(doc);

    if (!document) return false;

    const blocks = document.get(YjsEditorKey.blocks) as Y.Map<Y.Map<unknown>> | undefined;
    const meta = document.get(YjsEditorKey.meta) as Y.Map<unknown> | undefined;
    const childrenMap = meta?.get('children_map') as Y.Map<unknown> | undefined;
    const textMap = meta?.get('text_map') as Y.Map<unknown> | undefined;
    const block = blocks?.get(blockId);

    if (!blocks || !meta || !childrenMap || !textMap || !block) return false;

    doc.transact(() => {
      const parentId = String(block.get(YjsEditorKey.block_parent) || '');
      const parent = blocks.get(parentId);
      const parentChildrenKey = parent ? String(parent.get(YjsEditorKey.block_children) || '') : '';
      const parentChildren = parentChildrenKey ? childrenMap.get(parentChildrenKey) : undefined;

      if (parentChildren instanceof Y.Array) {
        const index = parentChildren.toArray().indexOf(blockId);

        if (index >= 0) {
          parentChildren.delete(index, 1);
        }
      }

      const childKey = String(block.get(YjsEditorKey.block_children) || '');
      const externalId = block.get(YjsEditorKey.block_external_id);

      blocks.delete(blockId);
      if (childKey) childrenMap.delete(childKey);
      childrenMap.delete(blockId);
      if (typeof externalId === 'string') textMap.delete(externalId);
    });

    return true;
  } catch (e) {
    console.error('Failed to remove checkbox from template document', e);
    return false;
  }
}

export function updateDocumentTodoText(doc: YDoc, blockId: string, text: string) {
  try {
    const document = getDocumentMap(doc);

    if (!document) return false;

    const blocks = document.get(YjsEditorKey.blocks) as Y.Map<Y.Map<unknown>> | undefined;
    const meta = document.get(YjsEditorKey.meta) as Y.Map<unknown> | undefined;
    const textMap = meta?.get('text_map') as Y.Map<unknown> | undefined;
    const block = blocks?.get(blockId);

    if (!blocks || !meta || !textMap || !block) return false;

    const externalId = block.get(YjsEditorKey.block_external_id);

    if (typeof externalId !== 'string') return false;

    doc.transact(() => {
      let yText = textMap.get(externalId);

      if (!(yText instanceof Y.Text)) {
        yText = new Y.Text();
        textMap.set(externalId, yText);
      }

      const target = yText as Y.Text;

      if (target.length > 0) target.delete(0, target.length);
      if (text) target.insert(0, text);
    });

    return true;
  } catch (e) {
    console.error('Failed to update checkbox text', e);
    return false;
  }
}
