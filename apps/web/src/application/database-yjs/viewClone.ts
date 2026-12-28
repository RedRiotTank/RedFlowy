import * as Y from 'yjs';

import { YDatabaseView, YjsDatabaseKey } from '@/application/types';

export const VIEW_CONFIG_KEYS = [
  YjsDatabaseKey.field_settings,
  YjsDatabaseKey.layout_settings,
  YjsDatabaseKey.filters,
  YjsDatabaseKey.sorts,
  YjsDatabaseKey.groups,
  YjsDatabaseKey.calculations,
] as const;

/**
 * Deep clone a value stored inside a Yjs document.
 *
 * Database views keep nested Y.Map/Y.Array instances for filters, sorts,
 * groups, field settings and layout settings. Assigning those instances to
 * another view would share them between views, so copy them into fresh Yjs
 * types before attaching them to a new view.
 */
export function cloneYValue<T>(value: T): T {
  if (value instanceof Y.Map) {
    const clone = new Y.Map();

    value.forEach((child, key) => {
      clone.set(key, cloneYValue(child));
    });

    return clone as T;
  }

  if (value instanceof Y.Array) {
    const clone = new Y.Array();
    const children = value.toArray().map((child) => cloneYValue(child));

    if (children.length > 0) {
      clone.push(children);
    }

    return clone as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => cloneYValue(item)) as T;
  }

  if (typeof value === 'bigint') {
    // Yjs cannot store bigint values directly; keep ordinary numeric config
    // values numeric so layout settings round-trip correctly.
    const numeric = Number(value);

    if (Number.isSafeInteger(numeric)) {
      return numeric as T;
    }

    return value.toString() as T;
  }

  if (value && typeof value === 'object') {
    const clone: Record<string, unknown> = {};

    Object.entries(value as Record<string, unknown>).forEach(([key, child]) => {
      clone[key] = cloneYValue(child);
    });

    return clone as T;
  }

  return value;
}

export function createEmptyYMap(): Y.Map<unknown> {
  return new Y.Map<unknown>();
}

export function cloneYMap(value?: Y.Map<unknown>): Y.Map<unknown> {
  return value ? cloneYValue(value) : createEmptyYMap();
}

export function cloneYArray(value?: Y.Array<unknown>): Y.Array<unknown> {
  return value ? cloneYValue(value) : new Y.Array<unknown>();
}

/**
 * Copy all per-view settings from one database view into newly created Yjs
 * types. Shared row/field orders are plain JSON arrays and are copied as well.
 */
export function cloneDatabaseViewConfig(source: YDatabaseView): Record<string, unknown> {
  const config: Record<string, unknown> = {};

  const keys: YjsDatabaseKey[] = [
    ...VIEW_CONFIG_KEYS,
    YjsDatabaseKey.field_orders,
    YjsDatabaseKey.row_orders,
  ];

  keys.forEach((key) => {
    const value = (source as Y.Map<unknown>).get(key);

    if (value !== undefined) {
      config[key] = cloneYValue(value);
    }
  });

  return config;
}
