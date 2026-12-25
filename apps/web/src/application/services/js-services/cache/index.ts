import * as Y from 'yjs';

import { closeCollabDB, db, openCollabDB } from '@/application/db';
import { Fetcher, StrategyType } from '@/application/services/js-services/cache/types';
import {
  DatabaseId,
  PublishViewMetaData,
  RowId,
  Types,
  User,
  ViewId,
  ViewInfo,
  YDoc,
  YjsEditorKey,
  YSharedRoot,
} from '@/application/types';
import { applyYDoc } from '@/application/ydoc/apply';

export function collabTypeToDBType (type: Types) {
  switch (type) {
    case Types.Folder:
      return 'folder';
    case Types.Document:
      return 'document';
    case Types.Database:
      return 'database';
    case Types.WorkspaceDatabase:
      return 'databases';
    case Types.DatabaseRow:
      return 'database_row';
    case Types.UserAwareness:
      return 'user_awareness';
    default:
      return '';
  }
}

const collabSharedRootKeyMap = {
  [Types.Folder]: YjsEditorKey.folder,
  [Types.Document]: YjsEditorKey.document,
  [Types.Database]: YjsEditorKey.database,
  [Types.WorkspaceDatabase]: YjsEditorKey.workspace_database,
  [Types.DatabaseRow]: YjsEditorKey.database_row,
  [Types.UserAwareness]: YjsEditorKey.user_awareness,
  [Types.Empty]: YjsEditorKey.empty,
};

export function hasCollabCache (doc: YDoc) {
  const data = doc.getMap(YjsEditorKey.data_section) as YSharedRoot;

  return Object.values(collabSharedRootKeyMap).some((key) => {
    return data.has(key);
  });
}

export async function hasViewMetaCache (name: string) {
  const data = await db.view_metas.get(name);

  return !!data;
}

export async function hasUserCache (userId: string) {
  const data = await db.users.get(userId);

  return !!data;
}

export async function getPublishViewMeta<
  T extends {
    view: ViewInfo;
    child_views: ViewInfo[];
    ancestor_views: ViewInfo[];
  }
> (
  fetcher: Fetcher<T>,
  {
    namespace,
    publishName,
  }: {
    namespace: string;
    publishName: string;
  },
  strategy: StrategyType = StrategyType.CACHE_AND_NETWORK,
) {
  const name = `${namespace}_${publishName}`;
  const exist = await hasViewMetaCache(name);
  const meta = await db.view_metas.get(name);

  switch (strategy) {
    case StrategyType.CACHE_ONLY: {
      if (!exist) {
        throw new Error('No cache found');
      }

      return meta;
    }

    case StrategyType.CACHE_FIRST: {
      if (!exist) {
        return revalidatePublishViewMeta(name, fetcher);
      }

      return meta;
    }

    case StrategyType.CACHE_AND_NETWORK: {
      if (!exist) {
        return revalidatePublishViewMeta(name, fetcher);
      } else {
        void revalidatePublishViewMeta(name, fetcher);
      }

      return meta;
    }

    default: {
      return revalidatePublishViewMeta(name, fetcher);
    }
  }
}

export async function getUser<
  T extends User
> (
  fetcher: Fetcher<T>,
  userId?: string,
  strategy: StrategyType = StrategyType.CACHE_AND_NETWORK,
) {
  const exist = userId && (await hasUserCache(userId));
  const data = await db.users.get(userId);

  switch (strategy) {
    case StrategyType.CACHE_ONLY: {
      if (!exist) {
        throw new Error('No cache found');
      }

      return data;
    }

    case StrategyType.CACHE_FIRST: {
      if (!exist) {
        return revalidateUser(fetcher);
      }

      return data;
    }

    case StrategyType.CACHE_AND_NETWORK: {
      if (!exist) {
        return revalidateUser(fetcher);
      } else {
        void revalidateUser(fetcher);
      }

      return data;
    }

    default: {
      return revalidateUser(fetcher);
    }
  }
}

export async function getPublishView<
  T extends {
    data: Uint8Array;
    rows?: Record<RowId, number[]>;
    visibleViewIds?: ViewId[];
    relations?: Record<DatabaseId, ViewId>;
    subDocuments?: Record<string, number[]>;
    meta: {
      view: ViewInfo;
      child_views: ViewInfo[];
      ancestor_views: ViewInfo[];
    };
  }
> (
  fetcher: Fetcher<T>,
  {
    namespace,
    publishName,
  }: {
    namespace: string;
    publishName: string;
  },
  strategy: StrategyType = StrategyType.CACHE_AND_NETWORK,
) {
  const name = `${namespace}_${publishName}`;

  const doc = await openCollabDB(name);

  const exist = (await hasViewMetaCache(name)) && hasCollabCache(doc);

  switch (strategy) {
    case StrategyType.CACHE_ONLY: {
      if (!exist) {
        throw new Error('No cache found');
      }

      break;
    }

    case StrategyType.CACHE_FIRST: {
      if (!exist) {
        await revalidatePublishView(name, fetcher, doc);
      }

      break;
    }

    case StrategyType.CACHE_AND_NETWORK: {
      if (!exist) {
        await revalidatePublishView(name, fetcher, doc);
      } else {
        void revalidatePublishView(name, fetcher, doc);
      }

      break;
    }

    default: {
      await revalidatePublishView(name, fetcher, doc);
      break;
    }
  }

  return { doc };
}

export async function getPageDoc<T extends {
  data: Uint8Array;
  rows?: Record<RowId, number[]>;
}> (fetcher: Fetcher<T>, name: string, strategy: StrategyType = StrategyType.CACHE_AND_NETWORK) {

  const doc = await openCollabDB(name);

  const exist = hasCollabCache(doc);

  switch (strategy) {
    case StrategyType.CACHE_ONLY: {
      if (!exist) {
        console.warn('No cache found for doc', name);
      }

      break;
    }

    case StrategyType.CACHE_FIRST: {
      if (!exist) {
        await revalidateView(fetcher, doc);
      }

      break;
    }

    case StrategyType.CACHE_AND_NETWORK: {
      if (!exist) {
        await revalidateView(fetcher, doc);
      } else {
        void revalidateView(fetcher, doc);
      }

      break;
    }

    default: {
      await revalidateView(fetcher, doc);
      break;
    }
  }

  return { doc };
}

async function updateRows (collab: YDoc, rows: Record<RowId, number[]>) {
  const entries = Object.entries(rows);
  // Row collab keys use the database id (not the page/view id). The page doc
  // guid can still be the view id at this point, so resolve the database id
  // from the applied database document first to keep row keys consistent with
  // Database.tsx's `${doc.guid}_rows_${rowId}` lookup.
  const database = collab.getMap(YjsEditorKey.data_section)?.get(YjsEditorKey.database);
  const databaseId = (database?.get('id') as string | undefined) || collab.guid;

  for (const [key, value] of entries) {
    const rowKey = `${databaseId}_rows_${key}`;
    const doc = await createRowDoc(rowKey);

    applyYDoc(doc, new Uint8Array(value));
  }
}

export async function revalidateView<
  T extends {
    data: Uint8Array;
    rows?: Record<RowId, number[]>;
  }> (fetcher: Fetcher<T>, collab: YDoc) {
  try {
    const { data, rows } = await fetcher();

    applyYDoc(collab, data);

    if (rows) {
      await updateRows(collab, rows);
    }
  } catch (e) {
    return Promise.reject(e);
  }

}

export async function revalidatePublishViewMeta<
  T extends {
    view: ViewInfo;
    child_views: ViewInfo[];
    ancestor_views: ViewInfo[];
  }
> (name: string, fetcher: Fetcher<T>) {
  const { view, child_views, ancestor_views } = await fetcher();

  const dbView = await db.view_metas.get(name);

  await db.view_metas.put(
    {
      publish_name: name,
      ...view,
      child_views: child_views,
      ancestor_views: ancestor_views,
      visible_view_ids: dbView?.visible_view_ids ?? [],
      database_relations: dbView?.database_relations ?? {},
    },
    name,
  );

  return db.view_metas.get(name);
}

export async function revalidatePublishView<
  T extends {
    data: Uint8Array;
    rows?: Record<RowId, number[]>;
    visibleViewIds?: ViewId[];
    relations?: Record<DatabaseId, ViewId>;
    subDocuments?: Record<string, number[]>;
    meta: PublishViewMetaData;
  }
> (name: string, fetcher: Fetcher<T>, collab: YDoc) {
  const { data, meta, rows, visibleViewIds = [], relations = {}, subDocuments } = await fetcher();

  await db.view_metas.put(
    {
      publish_name: name,
      ...meta.view,
      child_views: meta.child_views,
      ancestor_views: meta.ancestor_views,
      visible_view_ids: visibleViewIds,
      database_relations: relations,
    },
    name,
  );

  if (rows) {
    await updateRows(collab, rows);
  }

  if (subDocuments) {
    for (const [key, value] of Object.entries(subDocuments)) {
      const doc = await openCollabDB(key);

      applyYDoc(doc, new Uint8Array(value));
    }
  }

  applyYDoc(collab, data);
}

export async function deleteViewMeta (name: string) {
  try {
    await db.view_metas.delete(name);

  } catch (e) {
    console.error(e);
  }
}

export async function deleteView (name: string) {
  console.log('deleteView', name);
  await deleteViewMeta(name);
  await closeCollabDB(name);

  await closeCollabDB(`${name}_rows`);
}

export async function revalidateUser<
  T extends User> (fetcher: Fetcher<T>) {
  const data = await fetcher();

  await db.users.put(data, data.uuid);

  return data;
}

const rowDocs = new Map<string, YDoc>();

export async function createRowDoc (rowKey: string) {
  if (rowDocs.has(rowKey)) {
    return rowDocs.get(rowKey) as YDoc;
  }

  // Database row documents are snapshotted with the page-view response and
  // kept in sync over the collaboration socket. Opening a separate
  // IndexedDB-backed Y.Doc for every row makes large imported databases take
  // tens of seconds before the first row can render, so keep row docs in
  // memory and persist edits through the server collab sync instead.
  const doc = new Y.Doc({
    guid: rowKey,
  }) as YDoc;

  rowDocs.set(rowKey, doc);

  return doc;
}

export function deleteRowDoc (rowKey: string) {
  rowDocs.delete(rowKey);
}
