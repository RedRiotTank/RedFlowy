import { expect } from '@jest/globals';
import * as Y from 'yjs';

import { YjsDatabaseKey } from '@/application/types';
import { cloneDatabaseViewConfig, cloneYValue } from '@/application/database-yjs/viewClone';

describe('viewClone', () => {
  it('clones nested Yjs maps and arrays without sharing references', () => {
    const doc = new Y.Doc();
    const root = doc.getMap('root');
    const map = new Y.Map();
    const nestedMap = new Y.Map();
    const nestedArray = new Y.Array();

    root.set('settings', map);
    map.set('filter', nestedMap);
    nestedMap.set('field', 'status');
    map.set('list', nestedArray);
    nestedArray.push([{ id: 'a' }, { id: 'b' }]);

    const cloned = cloneYValue(map) as Y.Map<unknown>;
    const targetDoc = new Y.Doc();
    const targetRoot = targetDoc.getMap('root');

    targetRoot.set('settings', cloned);

    const targetMap = targetRoot.get('settings') as Y.Map<unknown>;
    const clonedFilter = targetMap.get('filter') as Y.Map<unknown>;
    const clonedList = targetMap.get('list') as Y.Array<unknown>;

    expect(cloned).not.toBe(map);
    expect(clonedFilter).toBeInstanceOf(Y.Map);
    expect(clonedFilter).not.toBe(nestedMap);
    expect(clonedFilter.get('field')).toBe('status');
    expect(clonedList).toBeInstanceOf(Y.Array);
    expect(clonedList).not.toBe(nestedArray);
    expect(clonedList.toArray()).toEqual([{ id: 'a' }, { id: 'b' }]);

    nestedMap.set('field', 'changed');
    nestedArray.push([{ id: 'c' }]);

    expect(clonedFilter.get('field')).toBe('status');
    expect(clonedList.toArray()).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('copies every per-view configuration key for duplicating a view', () => {
    const doc = new Y.Doc();
    const view = new Y.Map() as Y.Map<unknown>;

    doc.getMap('views').set('source', view);

    const filters = new Y.Array();
    const filter = new Y.Map();

    filter.set('id', 'filter-1');
    filter.set('field_id', 'status');
    filters.push([filter]);

    const sorts = new Y.Array();

    sorts.push([{ id: 'sort-1', field_id: 'name' }]);

    const groups = new Y.Array();
    const group = new Y.Map();

    group.set('field_id', 'status');
    groups.push([group]);

    const fieldSettings = new Y.Map();
    const setting = new Y.Map();

    setting.set('visibility', 0);
    fieldSettings.set('status', setting);

    const layoutSettings = new Y.Map();

    layoutSettings.set('1', new Y.Map());
    layoutSettings.set('row_templates', JSON.stringify([{ id: 'template-1', name: 'Template' }]));

    const calculations = new Y.Array();

    calculations.push([{ field_id: 'status', ty: 1 }]);

    view.set(YjsDatabaseKey.field_settings, fieldSettings);
    view.set(YjsDatabaseKey.layout_settings, layoutSettings);
    view.set(YjsDatabaseKey.filters, filters);
    view.set(YjsDatabaseKey.sorts, sorts);
    view.set(YjsDatabaseKey.groups, groups);
    view.set(YjsDatabaseKey.calculations, calculations);
    view.set(YjsDatabaseKey.field_orders, new Y.Array());
    view.set(YjsDatabaseKey.row_orders, new Y.Array());

    const config = cloneDatabaseViewConfig(view as never);

    expect(Object.keys(config).sort()).toEqual(
      [
        YjsDatabaseKey.field_settings,
        YjsDatabaseKey.layout_settings,
        YjsDatabaseKey.filters,
        YjsDatabaseKey.sorts,
        YjsDatabaseKey.groups,
        YjsDatabaseKey.calculations,
        YjsDatabaseKey.field_orders,
        YjsDatabaseKey.row_orders,
      ].sort()
    );

    const targetDoc = new Y.Doc();
    const targetView = new Y.Map() as Y.Map<unknown>;

    targetDoc.getMap('views').set('copy', targetView);

    Object.entries(config).forEach(([key, value]) => {
      targetView.set(key, value);
    });

    const clonedFilters = targetView.get(YjsDatabaseKey.filters) as Y.Array<Y.Map<unknown>>;

    expect(clonedFilters).not.toBe(filters);
    expect(clonedFilters).toBeInstanceOf(Y.Array);
    expect(clonedFilters.get(0)).not.toBe(filter);
    expect(clonedFilters.get(0).get('field_id')).toBe('status');

    const clonedLayoutSettings = targetView.get(YjsDatabaseKey.layout_settings) as Y.Map<unknown>;

    expect(clonedLayoutSettings).not.toBe(layoutSettings);
    expect(clonedLayoutSettings.get('1')).not.toBe(layoutSettings.get('1'));
    expect(clonedLayoutSettings.get('row_templates')).toBe(JSON.stringify([{ id: 'template-1', name: 'Template' }]));

    const clonedFieldSettings = targetView.get(YjsDatabaseKey.field_settings) as Y.Map<Y.Map<unknown>>;

    expect(clonedFieldSettings).not.toBe(fieldSettings);
    expect(clonedFieldSettings.get('status')).not.toBe(setting);
    expect(clonedFieldSettings.get('status')?.get('visibility')).toBe(0);
  });
});
