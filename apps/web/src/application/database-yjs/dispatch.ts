import dayjs from 'dayjs';
import { countBy } from 'lodash-es';
import { nanoid } from 'nanoid';
import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';
import * as Y from 'yjs';

import { getCalendarDateFieldDeleteBlockReason } from '@/application/database-yjs/calendarFieldGuard';
import { parseYDatabaseDateTimeCellToCell } from '@/application/database-yjs/cell.parse';
import {
  useCreateRow,
  useDatabase,
  useDatabaseContext,
  useDatabaseFields,
  useDatabaseView,
  useDatabaseViewId,
  useDocGuid,
  useRowDocMap,
  useSharedRoot,
} from '@/application/database-yjs/context';
import {
  AITranslateLanguage,
  CalculationType,
  CalendarDocumentTemplate,
  CalendarLayout,
  CalendarPageTemplate,
  DateGroupCondition,
  FieldType,
  FieldVisibility,
  FilterType,
  RowMetaKey,
  SortCondition,
} from '@/application/database-yjs/database.type';
import {
  DateFormat,
  getDateCellStr,
  getFieldName,
  isDate,
  NumberFormat,
  parseSelectOptionTypeOptions,
  RIGHTWARDS_ARROW,
  safeParseTimestamp,
  SelectOption,
  SelectTypeOption,
  TimeFormat,
} from '@/application/database-yjs/fields';
import { createCheckboxCell, getChecked } from '@/application/database-yjs/fields/checkbox/utils';
import { EnhancedBigStats } from '@/application/database-yjs/fields/number/EnhancedBigStats';
import { createSelectOptionCell, getColorByOption } from '@/application/database-yjs/fields/select-option/utils';
import { createTextField } from '@/application/database-yjs/fields/text/utils';
import { dateFilterFillData, filterFillData, getDefaultFilterCondition } from '@/application/database-yjs/filter';
import { getOptionsFromRow, initialDatabaseRow } from '@/application/database-yjs/row';
import { generateRowMeta, getMetaIdMap, getMetaJSON } from '@/application/database-yjs/row_meta';
import { useBoardLayoutSettings, useFieldSelector, useFieldType } from '@/application/database-yjs/selector';
import { cloneDatabaseViewConfig, cloneYValue } from '@/application/database-yjs/viewClone';
import { parseViewOrders, VIEW_ORDERS_KEY } from '@/application/database-yjs/viewOrders';
import { executeOperations } from '@/application/slate-yjs/utils/yjs';
import {
  DatabaseViewLayout,
  FieldId,
  RowId,
  UpdatePagePayload,
  ViewExtra,
  ViewIcon,
  ViewLayout,
  YDatabase,
  YDatabaseBoardLayoutSetting,
  YDatabaseCalculation,
  YDatabaseCalculations,
  YDatabaseCalendarLayoutSetting,
  YDatabaseCell,
  YDatabaseField,
  YDatabaseFieldOrders,
  YDatabaseFieldSetting,
  YDatabaseFieldSettings,
  YDatabaseFieldTypeOption,
  YDatabaseFilter,
  YDatabaseFilters,
  YDatabaseGroup,
  YDatabaseGroupColumns,
  YDatabaseGroups,
  YDatabaseLayoutSettings,
  YDatabaseRow,
  YDatabaseTimelineLayoutSetting,
  YDatabaseRowOrders,
  YDatabaseSort,
  YDatabaseSorts,
  YDatabaseView,
  YjsDatabaseKey,
  YjsEditorKey,
  YMapFieldTypeOption,
  YSharedRoot,
} from '@/application/types';

export function useResizeColumnWidthDispatch() {
  const database = useDatabase();
  const viewId = useDatabaseViewId();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (fieldId: string, width: number) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const view = database?.get(YjsDatabaseKey.views)?.get(viewId);
            const fields = database?.get(YjsDatabaseKey.fields);
            const fieldSettings = view?.get(YjsDatabaseKey.field_settings);
            const field = fields?.get(fieldId);
            let fieldSetting = fieldSettings?.get(fieldId);

            if (!field || !fieldSettings) return;

            if (!fieldSetting) {
              fieldSetting = new Y.Map() as YDatabaseFieldSetting;
              fieldSettings.set(fieldId, fieldSetting);
            }

            const currentWidth = fieldSetting.get(YjsDatabaseKey.width);

            if (Number(currentWidth) === width) return;

            fieldSetting.set(YjsDatabaseKey.width, String(width));
          },
        ],
        'resizeColumnWidth'
      );
    },
    [database, sharedRoot, viewId]
  );
}

export function useReorderColumnDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (columnId: string, beforeColumnId?: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const fields = view?.get(YjsDatabaseKey.field_orders);

            if (!fields) {
              throw new Error(`Fields order not found`);
            }

            const columnArray = fields.toJSON() as {
              id: string;
            }[];

            const originalIndex = columnArray.findIndex((column) => column.id === columnId);
            const targetIndex =
              beforeColumnId === undefined ? 0 : columnArray.findIndex((column) => column.id === beforeColumnId) + 1;

            const column = fields.get(originalIndex);

            let adjustedTargetIndex = targetIndex;

            if (targetIndex > originalIndex) {
              adjustedTargetIndex -= 1;
            }

            fields.delete(originalIndex);

            fields.insert(adjustedTargetIndex, [column]);
          },
        ],
        'reorderColumn'
      );
    },
    [sharedRoot, view]
  );
}

function generateGroupByField(field: YDatabaseField) {
  const group = new Y.Map() as YDatabaseGroup;

  const fieldId = field.get(YjsDatabaseKey.id);
  const fieldType = Number(field.get(YjsDatabaseKey.type)) as FieldType;

  const columns = new Y.Array() as YDatabaseGroupColumns;

  group.set(YjsDatabaseKey.field_id, fieldId);
  group.set(YjsDatabaseKey.id, `g:${nanoid(6)}`);

  switch (fieldType) {
    case FieldType.SingleSelect:
    case FieldType.MultiSelect: {
      group.set(YjsDatabaseKey.content, '');
      const typeOption = parseSelectOptionTypeOptions(field);
      const options = typeOption?.options || [];

      columns.push([{ id: fieldId, visible: true }]);

      // Add a column for each option
      options.forEach((option) => {
        columns.push([{ id: option.id, visible: true }]);
      });
      break;
    }

    case FieldType.Checkbox:
      group.set(YjsDatabaseKey.content, '');
      // Add a column for the checkbox field
      columns.push([{ id: 'Yes', visible: true }]);
      columns.push([{ id: 'No', visible: true }]);
      break;
    case FieldType.DateTime:
    case FieldType.CreatedTime:
    case FieldType.LastEditedTime:
      group.set(
        YjsDatabaseKey.content,
        JSON.stringify({
          hide_empty: false,
          condition: DateGroupCondition.Relative,
        })
      );

      columns.push([{ id: fieldId, visible: true }]);
      break;
    default:
      break;
  }

  group.set(YjsDatabaseKey.groups, columns);

  return group;
}

export function useGroupByFieldDispatch() {
  const view = useDatabaseView();
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const { fieldId: currentFieldId } = useBoardLayoutSettings();

  return useCallback(
    (fieldId: string) => {
      if (!view) {
        throw new Error('View not found');
      }

      if (currentFieldId && currentFieldId === fieldId) {
        // If the field is already grouped, do nothing
        return;
      }

      const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

      if (!field) {
        throw new Error(`Field with id ${fieldId} not found`);
      }

      executeOperations(
        sharedRoot,
        [
          () => {
            // Remove the filter for the field if it will be grouped
            const filters = view.get(YjsDatabaseKey.filters);
            const filterIndex = filters
              ?.toArray()
              .findIndex((filter) => filter.get(YjsDatabaseKey.field_id) === fieldId);

            if (filters && filterIndex > -1) {
              filters?.delete(filterIndex);
            }

            let groups = view.get(YjsDatabaseKey.groups);

            if (!groups) {
              groups = new Y.Array() as YDatabaseGroups;
              view.set(YjsDatabaseKey.groups, groups);
            }

            // Ensure board-style group layout settings exist for any view using
            // grouping (including List) without changing existing values.
            let layoutSettings = view.get(YjsDatabaseKey.layout_settings);

            if (!layoutSettings) {
              layoutSettings = new Y.Map() as YDatabaseLayoutSettings;
              view.set(YjsDatabaseKey.layout_settings, layoutSettings);
            }

            if (!layoutSettings.get('1')) {
              const boardSetting = new Y.Map() as YDatabaseBoardLayoutSetting;

              boardSetting.set(YjsDatabaseKey.hide_ungrouped_column, true);
              boardSetting.set(YjsDatabaseKey.collapse_hidden_groups, true);
              layoutSettings.set('1', boardSetting);
            }

            const group = generateGroupByField(field);

            // Only one group can exist at a time, so we clear the existing groups
            groups.delete(0, groups.length);
            groups.insert(0, [group]);
          },
        ],
        'groupByField'
      );
    },
    [currentFieldId, database, sharedRoot, view]
  );
}

export function useClearGroupByFieldDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(() => {
    if (!view) return;
    executeOperations(
      sharedRoot,
      [
        () => {
          const groups = view.get(YjsDatabaseKey.groups);

          if (!groups) return;

          groups.delete(0, groups.length);
        },
      ],
      'clearGroupByField'
    );
  }, [sharedRoot, view]);
}

export function useReorderGroupColumnDispatch(groupId: string) {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (columnId: string, beforeColumnId?: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const group = view
              ?.get(YjsDatabaseKey.groups)
              ?.toArray()
              .find((group) => group.get(YjsDatabaseKey.id) === groupId);
            const groupColumns = group?.get(YjsDatabaseKey.groups);

            if (!groupColumns) {
              throw new Error('Group order not found');
            }

            const columnArray = groupColumns.toJSON() as {
              id: string;
            }[];

            const originalIndex = columnArray.findIndex((column) => column.id === columnId);
            const targetIndex =
              beforeColumnId === undefined ? 0 : columnArray.findIndex((column) => column.id === beforeColumnId) + 1;

            const column = groupColumns.get(originalIndex);

            let adjustedTargetIndex = targetIndex;

            if (targetIndex > originalIndex) {
              adjustedTargetIndex -= 1;
            }

            groupColumns.delete(originalIndex);

            groupColumns.insert(adjustedTargetIndex, [column]);
          },
        ],
        'reorderGroupColumn'
      );
    },
    [groupId, sharedRoot, view]
  );
}

export function useDeleteGroupColumnDispatch(groupId: string, columnId: string, fieldId: string) {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();
  const deleteRows = useBulkDeleteRowDispatch();
  const deleteSelectOption = useDeleteSelectOption(fieldId);
  const fieldType = useFieldType(fieldId);
  const deleteGroupColumn = useCallback(() => {
    executeOperations(
      sharedRoot,
      [
        () => {
          const groups = view?.get(YjsDatabaseKey.groups);

          if (!groups) {
            throw new Error('Groups not found');
          }

          const group = groups.toArray().find((group) => group.get(YjsDatabaseKey.id) === groupId);

          const columns = group?.get(YjsDatabaseKey.groups) as YDatabaseGroupColumns;

          if (!columns) {
            throw new Error('Group columns not found');
          }

          const columnArray = columns.toJSON() as {
            id: string;
          }[];

          const index = columnArray.findIndex((column) => column.id === columnId);

          if (index === -1) {
            throw new Error(`Column with id ${columnId} not found in group ${groupId}`);
          }

          columns.delete(index);
        },
      ],
      'deleteGroupColumn'
    );
  }, [groupId, columnId, sharedRoot, view]);

  const isSelectField = useMemo(() => {
    return [FieldType.SingleSelect, FieldType.MultiSelect].includes(fieldType);
  }, [fieldType]);

  return useCallback(
    (rowIds?: string[]) => {
      if (isSelectField) {
        // Delete the group column
        deleteGroupColumn();

        // Delete the select option if it exists
        deleteSelectOption(columnId);
      }

      // If rowIds are provided, delete the rows
      if (rowIds && rowIds.length > 0) {
        deleteRows(rowIds);
      }
    },
    [isSelectField, deleteGroupColumn, deleteSelectOption, columnId, deleteRows]
  );
}

export function useToggleHiddenGroupColumnDispatch(groupId: string, fieldId: string) {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();
  const layoutSetting = view?.get(YjsDatabaseKey.layout_settings)?.get('1');

  return useCallback(
    (columnId: string, hidden: boolean) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const groups = view?.get(YjsDatabaseKey.groups);

            if (!groups) {
              throw new Error('Groups not found');
            }

            const group = groups.toArray().find((group) => group.get(YjsDatabaseKey.id) === groupId);

            if (!group) {
              throw new Error(`Group with id ${groupId} not found`);
            }

            const columns = group.get(YjsDatabaseKey.groups);

            if (!columns) {
              throw new Error('Group columns not found');
            }

            const index = columns.toArray().findIndex((column) => column.id === columnId);
            const column = columns.toArray().find((column) => column.id === columnId);

            if (index === -1 || !column) {
              throw new Error(`Column with id ${columnId} not found in group ${groupId}`);
            }

            const newColumn = {
              ...column,
              visible: !hidden,
            };

            columns.delete(index);

            columns.insert(index, [newColumn]);

            if (column.id === fieldId && layoutSetting) {
              layoutSetting.set(YjsDatabaseKey.hide_ungrouped_column, hidden);
            }
          },
        ],
        'hideGroupColumn'
      );
    },
    [fieldId, groupId, layoutSetting, sharedRoot, view]
  );
}

export function useToggleCollapsedHiddenGroupColumnDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (collapsed: boolean) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            if (!view) {
              throw new Error(`Unable to toggle collapsed hidden group column`);
            }

            // Get or create the layout settings for the view
            let layoutSettings = view.get(YjsDatabaseKey.layout_settings);

            if (!layoutSettings) {
              layoutSettings = new Y.Map() as YDatabaseLayoutSettings;
              view.set(YjsDatabaseKey.layout_settings, layoutSettings);
            }

            let layoutSetting = layoutSettings.get('1');

            if (!layoutSetting) {
              layoutSetting = new Y.Map() as YDatabaseBoardLayoutSetting;
              layoutSettings.set('1', layoutSetting);
            }

            layoutSetting.set(YjsDatabaseKey.collapse_hidden_groups, collapsed);
          },
        ],
        'toggleCollapsedHiddenGroupColumn'
      );
    },
    [sharedRoot, view]
  );
}

export function useToggleHideUnGrouped() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (hide: boolean) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            if (!view) {
              throw new Error(`Unable to toggle hide ungrouped column`);
            }

            // Get or create the layout settings for the view
            let layoutSettings = view.get(YjsDatabaseKey.layout_settings);

            if (!layoutSettings) {
              layoutSettings = new Y.Map() as YDatabaseLayoutSettings;
              view.set(YjsDatabaseKey.layout_settings, layoutSettings);
            }

            let layoutSetting = layoutSettings.get('1');

            if (!layoutSetting) {
              layoutSetting = new Y.Map() as YDatabaseBoardLayoutSetting;
              layoutSettings.set('1', layoutSetting);
            }

            layoutSetting.set(YjsDatabaseKey.hide_ungrouped_column, hide);
          },
        ],
        'toggleHideUnGrouped'
      );
    },
    [sharedRoot, view]
  );
}

function reorderRow(rowId: string, beforeRowId: string | undefined, view: YDatabaseView) {
  const rows = view.get(YjsDatabaseKey.row_orders);

  if (!rows) {
    throw new Error('Row orders not found');
  }

  const rowArray = rows.toJSON() as {
    id: string;
  }[];

  const sourceIndex = rowArray.findIndex((row) => row.id === rowId);
  const targetIndex = beforeRowId !== undefined ? rowArray.findIndex((row) => row.id === beforeRowId) + 1 : 0;

  const row = rows.get(sourceIndex);

  rows.delete(sourceIndex);

  let adjustedTargetIndex = targetIndex;

  if (targetIndex > sourceIndex) {
    adjustedTargetIndex -= 1;
  }

  rows.insert(adjustedTargetIndex, [row]);
}

export function useReorderRowDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (rowId: string, beforeRowId?: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            if (!view) {
              throw new Error(`Unable to reorder card`);
            }

            reorderRow(rowId, beforeRowId, view);
          },
        ],
        'reorderRow'
      );
    },
    [view, sharedRoot]
  );
}

export function useMoveCardDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();
  const rowMap = useRowDocMap();
  const database = useDatabase();

  return useCallback(
    ({
      rowId,
      beforeRowId,
      fieldId,
      startColumnId,
      finishColumnId,
    }: {
      rowId: string;
      beforeRowId?: string;
      fieldId: string;
      startColumnId: string;
      finishColumnId: string;
    }) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            if (!view) {
              throw new Error(`Unable to reorder card`);
            }

            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            const fieldType = Number(field.get(YjsDatabaseKey.type));

            const rowDoc = rowMap?.[rowId];

            if (!rowDoc) {
              throw new Error(`Unable to reorder card`);
            }

            const row = rowDoc.getMap(YjsEditorKey.data_section).get(YjsEditorKey.database_row) as YDatabaseRow;

            const cells = row.get(YjsDatabaseKey.cells);
            const isSelectOptionField = [FieldType.SingleSelect, FieldType.MultiSelect].includes(fieldType);

            let cell = cells.get(fieldId);

            if (!cell) {
              // if the cell is empty, create a new cell and set data to finishColumnId
              if (isSelectOptionField) {
                cell = createSelectOptionCell(fieldId, fieldType, finishColumnId);
              } else if (fieldType === FieldType.Checkbox) {
                cell = createCheckboxCell(fieldId, finishColumnId);
              }

              cells.set(fieldId, cell);
            } else {
              const cellData = cell.get(YjsDatabaseKey.data);
              let newCellData = cellData;

              if (isSelectOptionField) {
                const selectedIds = (cellData as string)?.split(',') ?? [];
                const index = selectedIds.findIndex((id) => id === startColumnId);

                if (selectedIds.includes(finishColumnId)) {
                  // if the finishColumnId is already in the selectedIds
                  selectedIds.splice(index, 1); // remove the startColumnId from the selectedIds
                } else {
                  selectedIds.splice(index, 1, finishColumnId); // replace the startColumnId with finishColumnId
                }

                newCellData = selectedIds.join(',');
              } else if (fieldType === FieldType.Checkbox) {
                newCellData = finishColumnId;
              }

              cell.set(YjsDatabaseKey.data, newCellData);
            }

            reorderRow(rowId, beforeRowId, view);
          },
        ],
        'reorderCard'
      );
    },
    [database, rowMap, sharedRoot, view]
  );
}

export function useDeleteRowDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (rowId: string) => {
      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          if (!view) {
            throw new Error(`Unable to delete row`);
          }

          const rows = view.get(YjsDatabaseKey.row_orders);

          const rowArray = rows.toJSON() as {
            id: string;
          }[];

          const sourceIndex = rowArray.findIndex((row) => row.id === rowId);

          rows.delete(sourceIndex);
        },
        'deleteRowDispatch'
      );
    },
    [sharedRoot, database]
  );
}

export function useBulkDeleteRowDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (rowIds: string[]) => {
      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          if (!view) {
            throw new Error(`Unable to bulk delete rows`);
          }

          const rows = view.get(YjsDatabaseKey.row_orders);

          rowIds.forEach((rowId) => {
            const rowArray = rows.toJSON() as {
              id: string;
            }[];

            const sourceIndex = rowArray.findIndex((row) => row.id === rowId);

            // If the row is not found, skip it
            if (sourceIndex !== -1) {
              rows.delete(sourceIndex);
            }
          });
        },
        'bulkDeleteRowDispatch'
      );
    },
    [sharedRoot, database]
  );
}

export function useCalculateFieldDispatch(fieldId: string) {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();
  const fieldType = useFieldType(fieldId);

  return useCallback(
    (cells: Map<string, unknown>) => {
      const calculations = view?.get(YjsDatabaseKey.calculations);
      const index = (calculations?.toArray() || []).findIndex((calculation) => {
        return calculation.get(YjsDatabaseKey.field_id) === fieldId;
      });

      if (index === -1 || !calculations) {
        return;
      }

      const cellValues = Array.from(cells.values());

      const countEmptyResult = countBy(cellValues, (data) => {
        if (fieldType === FieldType.Checkbox) {
          if (getChecked(data as string)) {
            return CalculationType.CountNonEmpty;
          }

          return CalculationType.CountEmpty;
        }

        if (fieldType === FieldType.Checklist && typeof data === 'string') {
          try {
            const { options, selected_option_ids } = JSON.parse(data);
            const percentage = selected_option_ids.length / options.length;

            if (percentage === 1) {
              return CalculationType.CountNonEmpty;
            }

            return CalculationType.CountEmpty;
          } catch (e) {
            // do nothing, return empty
          }
        }

        if (!data) {
          return CalculationType.CountEmpty;
        } else {
          return CalculationType.CountNonEmpty;
        }
      });

      const itemMap = (data: unknown) => {
        if (typeof data === 'number') {
          return data.toString();
        }

        if (typeof data === 'string') {
          return EnhancedBigStats.parse(data);
        }

        return null;
      };

      const nums = cellValues.map(itemMap).filter((item) => !!item) as string[];
      const stats = new EnhancedBigStats(nums);

      const getSum = () => {
        return stats.sum().toString();
      };

      const getAverage = () => {
        return stats.average().toString();
      };

      const getMedian = () => {
        return stats.median().toString();
      };

      const getMin = () => {
        return stats.min().toString();
      };

      const getMax = () => {
        return stats.max().toString();
      };

      const item = calculations.get(index);
      const type = Number(item.get(YjsDatabaseKey.type)) as CalculationType;
      const oldValue = item.get(YjsDatabaseKey.calculation_value) as string | number;

      let newValue = oldValue;

      switch (type) {
        case CalculationType.CountEmpty:
          newValue = countEmptyResult[CalculationType.CountEmpty];
          break;
        case CalculationType.CountNonEmpty:
          newValue = countEmptyResult[CalculationType.CountNonEmpty];
          break;
        case CalculationType.Count:
          newValue = cellValues.length;

          break;
        case CalculationType.Sum:
          newValue = getSum();
          break;
        case CalculationType.Average:
          newValue = getAverage();
          break;
        case CalculationType.Median:
          newValue = getMedian();
          break;
        case CalculationType.Max:
          newValue = getMax();
          break;
        case CalculationType.Min:
          newValue = getMin();
          break;
        default:
          break;
      }

      if (newValue !== oldValue) {
        executeOperations(
          sharedRoot,
          [
            () => {
              item.set(YjsDatabaseKey.calculation_value, newValue);
            },
          ],
          'calculateFieldDispatch'
        );
      }
    },
    [view, fieldId, fieldType, sharedRoot]
  );
}

export function useUpdateCalculate(fieldId: string) {
  const sharedRoot = useSharedRoot();
  const view = useDatabaseView();

  return useCallback(
    (type: CalculationType) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            let calculations = view?.get(YjsDatabaseKey.calculations);

            if (!calculations) {
              calculations = new Y.Array() as YDatabaseCalculations;
              view.set(YjsDatabaseKey.calculations, calculations);
            }

            let item = calculations.toArray().find((calculation) => {
              return calculation.get(YjsDatabaseKey.field_id) === fieldId;
            });

            if (!item) {
              item = new Y.Map() as YDatabaseCalculation;
              item.set(YjsDatabaseKey.id, nanoid(6));
              item.set(YjsDatabaseKey.field_id, fieldId);
              calculations.push([item]);
            }

            item.set(YjsDatabaseKey.type, type);
          },
        ],
        'updateCalculate'
      );
    },
    [fieldId, sharedRoot, view]
  );
}

export function useClearCalculate(fieldId: string) {
  const sharedRoot = useSharedRoot();
  const view = useDatabaseView();

  return useCallback(() => {
    executeOperations(
      sharedRoot,
      [
        () => {
          const calculations = view?.get(YjsDatabaseKey.calculations);

          if (!calculations) {
            throw new Error(`Calculations not found`);
          }

          const index = calculations.toArray().findIndex((calculation) => {
            return calculation.get(YjsDatabaseKey.field_id) === fieldId;
          });

          if (index !== -1) {
            calculations.delete(index);
          }
        },
      ],
      'clearCalculate'
    );
  }, [fieldId, sharedRoot, view]);
}

export function useUpdatePropertyNameDispatch(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (name: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database?.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            field.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));

            field.set(YjsDatabaseKey.name, name);
          },
        ],
        'updatePropertyName'
      );
    },
    [database, fieldId, sharedRoot]
  );
}

function createField(type: FieldType, fieldId: string) {
  switch (type) {
    case FieldType.RichText:
      return createTextField(fieldId);
    default:
      throw new Error(`Field type ${type} not supported`);
  }
}

export function useNewPropertyDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const currentViewId = useDatabaseViewId();

  return useCallback(
    (
      fieldType: FieldType,
      options?: {
        name?: string;
        visibility?: FieldVisibility;
      }
    ) => {
      const fieldId = nanoid(6);

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view, viewId) => {
          const fields = database?.get(YjsDatabaseKey.fields);
          const fieldOrders = view?.get(YjsDatabaseKey.field_orders);

          if (!fields || !fieldOrders) {
            throw new Error(`Field not found`);
          }

          const field: YDatabaseField = createField(fieldType, fieldId);

          if (options?.name?.trim()) {
            field.set(YjsDatabaseKey.name, options.name.trim());
            field.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
          }

          fields.set(fieldId, field);

          fieldOrders.push([
            {
              id: fieldId,
            },
          ]);

          let fieldSettings = view.get(YjsDatabaseKey.field_settings);

          if (!fieldSettings) {
            fieldSettings = new Y.Map() as YDatabaseFieldSettings;
            view.set(YjsDatabaseKey.field_settings, fieldSettings);
          }

          const setting = new Y.Map() as YDatabaseFieldSetting;

          // Each view owns its column visibility. Show a newly created field
          // in the view where it was created and keep it hidden elsewhere
          // until that view enables it explicitly.
          setting.set(
            YjsDatabaseKey.visibility,
            viewId === currentViewId
              ? options?.visibility ?? FieldVisibility.AlwaysShown
              : FieldVisibility.AlwaysHidden
          );
          fieldSettings.set(fieldId, setting);
        },
        'newPropertyDispatch'
      );

      return fieldId;
    },
    [currentViewId, database, sharedRoot]
  );
}

export function useAddPropertyLeftDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (fieldId: string) => {
      const newId = nanoid(6);

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          const fields = database?.get(YjsDatabaseKey.fields);
          const fieldOrders = view?.get(YjsDatabaseKey.field_orders);

          if (!fields || !fieldOrders) {
            throw new Error(`Field not found`);
          }

          const field: YDatabaseField = createField(FieldType.RichText, newId);

          fields.set(newId, field);

          const index = fieldOrders.toArray().findIndex((field) => field.id === fieldId);

          if (index !== -1) {
            fieldOrders.insert(index, [
              {
                id: newId,
              },
            ]);
          }
        },
        'addPropertyLeftDispatch'
      );
      return newId;
    },
    [database, sharedRoot]
  );
}

export function useAddPropertyRightDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (fieldId: string) => {
      const newId = nanoid(6);

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          const fields = database?.get(YjsDatabaseKey.fields);
          const fieldOrders = view?.get(YjsDatabaseKey.field_orders);

          if (!fields || !fieldOrders) {
            throw new Error(`Field not found`);
          }

          const field: YDatabaseField = createField(FieldType.RichText, newId);

          fields.set(newId, field);

          const index = fieldOrders.toArray().findIndex((field) => field.id === fieldId);

          if (index !== -1) {
            fieldOrders.insert(index + 1, [
              {
                id: newId,
              },
            ]);
          }
        },
        'addPropertyRightDispatch'
      );
      return newId;
    },
    [database, sharedRoot]
  );
}

function executeOperationWithAllViews(
  sharedRoot: YSharedRoot,
  database: YDatabase,
  operation: (view: YDatabaseView, viewId: string) => void,
  operationName: string
) {
  const views = database.get(YjsDatabaseKey.views);
  const viewIds = Object.keys(views.toJSON());

  executeOperations(
    sharedRoot,
    [
      () => {
        viewIds.forEach((viewId) => {
          const view = database.get(YjsDatabaseKey.views)?.get(viewId);

          if (!view) {
            throw new Error(`View not found`);
          }

          try {
            operation(view, viewId);
          } catch (e) {
            // do nothing
          }
        });
      },
    ],
    operationName
  );
}

export function useDeletePropertyDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const rowDocs = useRowDocMap();

  return useCallback(
    (fieldId: string) => {
      const blockReason = getCalendarDateFieldDeleteBlockReason(database, fieldId);

      if (blockReason) {
        toast.error(blockReason);
        return;
      }

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          const fields = database.get(YjsDatabaseKey.fields);
          const fieldOrders = view.get(YjsDatabaseKey.field_orders);
          const filters = view.get(YjsDatabaseKey.filters);
          const sorts = view.get(YjsDatabaseKey.sorts);

          if (!fields || !fieldOrders) {
            throw new Error(`Field not found`);
          }

          if (filters) {
            const index = filters.toArray().findIndex((filter) => filter.get(YjsDatabaseKey.field_id) === fieldId);

            if (index !== -1) {
              filters.delete(index);
            }
          }

          if (sorts) {
            const index = sorts.toArray().findIndex((sort) => sort.get(YjsDatabaseKey.field_id) === fieldId);

            if (index !== -1) {
              sorts.delete(index);
            }
          }

          fields.delete(fieldId);

          const index = fieldOrders.toArray().findIndex((field) => field.id === fieldId);

          if (index !== -1) {
            fieldOrders.delete(index);
          }

          view.get(YjsDatabaseKey.field_settings)?.delete(fieldId);

          const groups = view.get(YjsDatabaseKey.groups);

          if (groups) {
            for (let i = groups.length - 1; i >= 0; i--) {
              if (groups.get(i)?.get(YjsDatabaseKey.field_id) === fieldId) {
                groups.delete(i, 1);
              }
            }
          }

          const calendarSetting = view.get(YjsDatabaseKey.layout_settings)?.get('2');

          if (calendarSetting) {
            try {
              const rawIds = calendarSetting.get(YjsDatabaseKey.add_page_field_ids);
              const ids = rawIds ? JSON.parse(String(rawIds)) : [];

              if (Array.isArray(ids)) {
                calendarSetting.set(
                  YjsDatabaseKey.add_page_field_ids,
                  JSON.stringify(ids.filter((id) => id !== fieldId))
                );
              }
            } catch (e) {
              // ignore malformed calendar settings
            }

            try {
              const rawPreviewIds = calendarSetting.get(YjsDatabaseKey.calendar_preview_field_ids);
              const previewIds = rawPreviewIds ? JSON.parse(String(rawPreviewIds)) : [];

              if (Array.isArray(previewIds)) {
                calendarSetting.set(
                  YjsDatabaseKey.calendar_preview_field_ids,
                  JSON.stringify(previewIds.filter((id) => id !== fieldId))
                );
              }
            } catch (e) {
              // ignore malformed calendar preview settings
            }

            try {
              const rawTemplates = calendarSetting.get(YjsDatabaseKey.add_page_templates);
              const templates = rawTemplates ? JSON.parse(String(rawTemplates)) : [];

              if (Array.isArray(templates)) {
                calendarSetting.set(
                  YjsDatabaseKey.add_page_templates,
                  JSON.stringify(
                    templates.map((template) => {
                      if (!template || typeof template !== 'object' || !template.values) return template;
                      const values = { ...template.values };

                      delete values[fieldId];
                      return { ...template, values };
                    })
                  )
                );
              }
            } catch (e) {
              // ignore malformed templates
            }
          }
        },
        'deletePropertyDispatch'
      );

      Object.values(rowDocs || {}).forEach((rowDoc) => {
        rowDoc.transact(() => {
          const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
          const row = rowSharedRoot.get(YjsEditorKey.database_row);
          const cells = row?.get(YjsDatabaseKey.cells);

          if (cells) {
            cells.delete(fieldId);
            row.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
          }
        });
      });
    },
    [database, rowDocs, sharedRoot]
  );
}

export function useNewRowDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const createRow = useCreateRow();
  const guid = useDocGuid();
  const viewId = useDatabaseViewId();
  const currentView = useDatabaseView();
  const filters = currentView?.get(YjsDatabaseKey.filters);
  const { navigateToRow } = useDatabaseContext();

  return useCallback(
    async ({
      beforeRowId,
      cellsData,
      tailing = false,
      icon,
      templatePageId,
      calendarEntry,
    }: {
      beforeRowId?: string;
      cellsData?: Record<
        FieldId,
        string | {
          data: string;
          include_time?: boolean;
          end_timestamp?: string;
          is_range?: boolean;
        }
      >;
      tailing?: boolean;
      icon?: string;
      templatePageId?: string;
      calendarEntry?: boolean;
    }) => {
      if (!createRow) {
        throw new Error('No createRow function');
      }

      const rowId = uuidv4();

      const rowDoc = await createRow(`${guid}_rows_${rowId}`);

      rowDoc.transact(() => {
        initialDatabaseRow(rowId, database.get(YjsDatabaseKey.id), rowDoc);
        const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
        const row = rowSharedRoot.get(YjsEditorKey.database_row);

        const cells = row.get(YjsDatabaseKey.cells);

        let shouldOpenRowModal = false;

        if (filters) {
          filters.toArray().forEach((filter) => {
            const cell = new Y.Map() as YDatabaseCell;
            const fieldId = filter.get(YjsDatabaseKey.field_id);
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              return;
            }

            const type = Number(field.get(YjsDatabaseKey.type));

            if (type === FieldType.DateTime) {
              const { data, endTimestamp, isRange } = dateFilterFillData(filter);

              if (data !== null) {
                cell.set(YjsDatabaseKey.data, data);
              }

              if (endTimestamp) {
                cell.set(YjsDatabaseKey.end_timestamp, endTimestamp);
              }

              if (isRange) {
                cell.set(YjsDatabaseKey.is_range, isRange);
              }
            } else if ([FieldType.CreatedTime, FieldType.LastEditedTime].includes(type)) {
              shouldOpenRowModal = true;
              return;
            } else {
              const data = filterFillData(filter, field);

              if (data === null) {
                return;
              }

              cell.set(YjsDatabaseKey.data, data);
            }

            cell.set(YjsDatabaseKey.created_at, String(dayjs().unix()));
            cell.set(YjsDatabaseKey.field_type, type);

            cells.set(fieldId, cell);
          });
        }

        if (cellsData) {
          Object.entries(cellsData).forEach(([fieldId, rawData]) => {
            const cell = new Y.Map() as YDatabaseCell;
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) return;

            const type = Number(field.get(YjsDatabaseKey.type));
            const input = typeof rawData === 'string' ? { data: rawData } : rawData;

            cell.set(YjsDatabaseKey.created_at, String(dayjs().unix()));
            cell.set(YjsDatabaseKey.field_type, type);

            cell.set(YjsDatabaseKey.data, input.data);

            if (input.include_time !== undefined) {
              cell.set(YjsDatabaseKey.include_time, input.include_time);
            }

            if (input.end_timestamp !== undefined) {
              cell.set(YjsDatabaseKey.end_timestamp, input.end_timestamp);
            }

            if (input.is_range !== undefined) {
              cell.set(YjsDatabaseKey.is_range, input.is_range);
            }

            cells.set(fieldId, cell);
          });
        }

        const rowMeta = rowSharedRoot.get(YjsEditorKey.meta);

        if (icon?.trim() && rowMeta) {
          const iconKey = getMetaIdMap(rowId).get(RowMetaKey.IconId);

          if (iconKey) {
            rowMeta.set(iconKey, icon.trim());
          }
        }

        if (templatePageId && rowMeta) {
          rowMeta.set('calendar_template_page_id', templatePageId);
        }

        if (calendarEntry && rowMeta) {
          rowMeta.set('calendar_entry', true);
        }

        row.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));

        if (shouldOpenRowModal) {
          navigateToRow?.(rowId);
        }
      });

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view, id) => {
          const rowOrders = view.get(YjsDatabaseKey.row_orders);

          if (!rowOrders) {
            throw new Error(`Row orders not found`);
          }

          const row = {
            id: rowId,
            height: 36,
          };

          const index = beforeRowId ? rowOrders.toArray().findIndex((row) => row.id === beforeRowId) + 1 : 0;

          if ((viewId !== id && index === -1) || tailing) {
            rowOrders.push([row]);
          } else {
            rowOrders.insert(index, [row]);
          }
        },
        'newRowDispatch'
      );

      return rowId;
    },
    [createRow, database, filters, guid, navigateToRow, sharedRoot, viewId]
  );
}

function cloneCell(fieldType: FieldType, referenceCell?: YDatabaseCell) {
  const cell = new Y.Map() as YDatabaseCell;

  referenceCell?.forEach((value, key) => {
    let newValue = value;

    if (typeof value === 'bigint') {
      newValue = value.toString();
    } else if (value && value instanceof Y.Array) {
      return;
    }

    cell.set(key, newValue);
  });

  let data = referenceCell?.get(YjsDatabaseKey.data);

  if (fieldType === FieldType.Relation && data) {
    const newData = new Y.Array<RowId>();
    const referenceData = data as Y.Array<RowId>;

    referenceData.toArray().forEach((rowId) => {
      newData.push([rowId]);
    });
    data = newData;
  }

  if (fieldType === FieldType.FileMedia) {
    const newData = new Y.Array<string>();
    const referenceData = data as Y.Array<string>;

    referenceData.toArray().forEach((file) => {
      newData.push([file]);
    });
    data = newData;
  }

  if (referenceCell) {
    cell.set(YjsDatabaseKey.data, data);
  }

  cell.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
  cell.set(YjsDatabaseKey.created_at, String(dayjs().unix()));
  cell.set(YjsDatabaseKey.field_type, fieldType);

  return cell;
}

export function useDuplicateRowDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const createRow = useCreateRow();
  const guid = useDocGuid();
  const rowDocMap = useRowDocMap();

  return useCallback(
    async (referenceRowId: string) => {
      const referenceRowDoc = rowDocMap?.[referenceRowId];

      if (!referenceRowDoc) {
        throw new Error(`Row not found`);
      }

      if (!createRow) {
        throw new Error('No createRow function');
      }

      const referenceRowSharedRoot = referenceRowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
      const referenceRow = referenceRowSharedRoot.get(YjsEditorKey.database_row);
      const referenceCells = referenceRow.get(YjsDatabaseKey.cells);
      const referenceMeta = getMetaJSON(referenceRowId, referenceRowSharedRoot.get(YjsEditorKey.meta));

      const rowId = uuidv4();

      const icon = referenceMeta.icon;
      const cover = referenceMeta.cover;

      const newMeta = generateRowMeta(rowId, {
        [RowMetaKey.IsDocumentEmpty]: true,
        [RowMetaKey.IconId]: icon,
        [RowMetaKey.CoverId]: cover ? JSON.stringify(cover) : null,
      });

      const rowDoc = await createRow(`${guid}_rows_${rowId}`);

      rowDoc.transact(() => {
        initialDatabaseRow(rowId, database.get(YjsDatabaseKey.id), rowDoc);

        const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;

        const row = rowSharedRoot.get(YjsEditorKey.database_row);

        const meta = rowSharedRoot.get(YjsEditorKey.meta);

        Object.keys(newMeta).forEach((key) => {
          const value = newMeta[key];

          if (value) {
            meta.set(key, value);
          }
        });

        const cells = row.get(YjsDatabaseKey.cells);

        Object.keys(referenceCells.toJSON()).forEach((fieldId) => {
          try {
            const referenceCell = referenceCells.get(fieldId);

            if (!referenceCell) {
              throw new Error(`Cell not found`);
            }

            const field = database.get(YjsDatabaseKey.fields);
            const fieldType = Number(field.get(fieldId)?.get(YjsDatabaseKey.type));

            const cell = cloneCell(fieldType, referenceCell);

            cells.set(fieldId, cell);
          } catch (e) {
            console.error(e);
          }
        });

        row.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
      });

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          const rowOrders = view.get(YjsDatabaseKey.row_orders);

          if (!rowOrders) {
            throw new Error(`Row orders not found`);
          }

          const row = {
            id: rowId,
            height: 36,
          };

          const referenceIndex = rowOrders.toArray().findIndex((row) => row.id === referenceRowId);
          const targetIndex = referenceIndex + 1;

          if (targetIndex >= rowOrders.length) {
            rowOrders.push([row]);
            return;
          }

          rowOrders.insert(targetIndex, [row]);
        },
        'duplicateRowDispatch'
      );

      return rowId;
    },
    [createRow, database, guid, rowDocMap, sharedRoot]
  );
}

export function useClearSortingDispatch() {
  const sharedRoot = useSharedRoot();
  const view = useDatabaseView();

  return useCallback(() => {
    executeOperations(
      sharedRoot,
      [
        () => {
          const sorting = view?.get(YjsDatabaseKey.sorts);

          if (!sorting) {
            throw new Error(`Sorting not found`);
          }

          sorting.delete(0, sorting.length);
        },
      ],
      'clearSortingDispatch'
    );
  }, [sharedRoot, view]);
}

export function useUpdatePropertyIconDispatch(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (iconId: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database?.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            field.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));

            field.set(YjsDatabaseKey.icon, iconId);
          },
        ],
        'updatePropertyName'
      );
    },
    [database, sharedRoot, fieldId]
  );
}

export function useHidePropertyDispatch() {
  const sharedRoot = useSharedRoot();
  const view = useDatabaseView();

  return useCallback(
    (fieldId: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const fieldSettings = view?.get(YjsDatabaseKey.field_settings);

            if (!fieldSettings) {
              throw new Error(`Field settings not found`);
            }

            let setting = fieldSettings?.get(fieldId);

            if (!setting) {
              setting = new Y.Map() as YDatabaseFieldSetting;

              fieldSettings.set(fieldId, setting);
            }

            setting.set(YjsDatabaseKey.visibility, FieldVisibility.AlwaysHidden);
          },
        ],
        'hidePropertyDispatch'
      );
    },
    [sharedRoot, view]
  );
}

export function useTogglePropertyWrapDispatch() {
  const sharedRoot = useSharedRoot();
  const view = useDatabaseView();

  return useCallback(
    (fieldId: string, checked?: boolean) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const fieldSettings = view?.get(YjsDatabaseKey.field_settings);

            if (!fieldSettings) {
              throw new Error(`Field settings not found`);
            }

            let setting = fieldSettings.get(fieldId);

            if (!setting) {
              setting = new Y.Map() as YDatabaseFieldSetting;
              fieldSettings.set(fieldId, setting);
            }

            const wrap = setting.get(YjsDatabaseKey.wrap) ?? true;

            if (checked !== undefined) {
              setting.set(YjsDatabaseKey.wrap, checked);
            } else {
              setting.set(YjsDatabaseKey.wrap, !wrap);
            }
          },
        ],
        'togglePropertyWrapDispatch'
      );
    },
    [sharedRoot, view]
  );
}

export function useShowPropertyDispatch() {
  const sharedRoot = useSharedRoot();
  const view = useDatabaseView();

  return useCallback(
    (fieldId: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const fieldSettings = view?.get(YjsDatabaseKey.field_settings);

            if (!fieldSettings) {
              throw new Error(`Field settings not found`);
            }

            let setting = fieldSettings.get(fieldId);

            if (!setting) {
              setting = new Y.Map() as YDatabaseFieldSetting;
              fieldSettings.set(fieldId, setting);
            }

            setting.set(YjsDatabaseKey.visibility, FieldVisibility.AlwaysShown);
          },
        ],
        'showPropertyDispatch'
      );
    },
    [sharedRoot, view]
  );
}

export function useClearCellsWithFieldDispatch() {
  const sharedRoot = useSharedRoot();
  const rowDocs = useRowDocMap();

  return useCallback(
    (fieldId: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            if (!rowDocs) {
              throw new Error(`Row docs not found`);
            }

            const rows = Object.keys(rowDocs);

            if (!rows) {
              throw new Error(`Row orders not found`);
            }

            rows.forEach((rowId) => {
              const rowDoc = rowDocs?.[rowId];

              if (!rowDoc) {
                return;
              }

              rowDoc.transact(() => {
                const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
                const row = rowSharedRoot.get(YjsEditorKey.database_row);
                const cells = row.get(YjsDatabaseKey.cells);

                cells.delete(fieldId);
                row.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
              });
            });
          },
        ],
        'clearCellsWithFieldDispatch'
      );
    },
    [rowDocs, sharedRoot]
  );
}

export function useDuplicatePropertyDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const rowDocs = useRowDocMap();

  return useCallback(
    (fieldId: string) => {
      const newId = nanoid(6);

      executeOperations(
        sharedRoot,
        [
          () => {
            const fields = database?.get(YjsDatabaseKey.fields);

            if (!fields) {
              throw new Error(`Fields not found`);
            }

            const field = fields.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            // Clone Field
            const newField = new Y.Map() as YDatabaseField;

            const fieldType = Number(field.get(YjsDatabaseKey.type));

            newField.set(YjsDatabaseKey.id, newId);
            newField.set(YjsDatabaseKey.name, field.get(YjsDatabaseKey.name) + ' (copy)');
            newField.set(YjsDatabaseKey.type, fieldType);
            newField.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
            newField.set(YjsDatabaseKey.is_primary, false);
            newField.set(YjsDatabaseKey.icon, field.get(YjsDatabaseKey.icon));
            const fieldTypeOptionMap = field.get(YjsDatabaseKey.type_option);

            if (fieldTypeOptionMap) {
              const newFieldTypeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;
              const fieldTypeOption = fieldTypeOptionMap.get(String(fieldType));

              if (fieldTypeOption) {
                const newFieldTypeOption = new Y.Map() as YMapFieldTypeOption;

                fieldTypeOption.forEach((value, key) => {
                  // Because rust uses bigint for enum or some other values, so we need to convert it to string
                  // Yjs cannot set bigint value directly
                  if (typeof value === 'bigint') {
                    newFieldTypeOption.set(key, Number(value));
                  } else {
                    newFieldTypeOption.set(key, value);
                  }
                });
                newFieldTypeOptionMap.set(String(fieldType), newFieldTypeOption);
              }

              newField.set(YjsDatabaseKey.type_option, newFieldTypeOptionMap);
            }

            fields.set(newId, newField);
          },
        ],
        'duplicatePropertyDispatch'
      );

      // Insert new field to all views
      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          const fields = database?.get(YjsDatabaseKey.fields);
          const fieldOrders = view?.get(YjsDatabaseKey.field_orders);
          const fieldSettings = view?.get(YjsDatabaseKey.field_settings);

          if (!fields || !fieldOrders || !fieldSettings) {
            throw new Error(`Fields not found`);
          }

          const field = fields.get(newId);

          if (!field) {
            throw new Error(`Field not found`);
          }

          const setting = fieldSettings.get(fieldId);

          if (setting) {
            const newSetting = new Y.Map() as YDatabaseFieldSetting;

            setting.forEach((value, key) => {
              let newValue = value;

              // Because rust uses bigint for enum or some other values, so we need to convert it to string
              // Yjs cannot set bigint value directly
              if (typeof value === 'bigint') {
                newValue = Number(value);
              }

              newSetting.set(key, newValue);
            });
            fieldSettings.set(newId, newSetting);
          }

          const index = fieldOrders.toArray().findIndex((field) => field.id === fieldId);

          fieldOrders.insert(index + 1, [
            {
              id: newId,
            },
          ]);
        },
        'insertDuplicateProperty'
      );

      if (!rowDocs) {
        throw new Error(`Row docs not found`);
      }

      const rows = Object.keys(rowDocs);

      if (!rows) {
        throw new Error(`Row orders not found`);
      }

      // Clone cell for each row
      rows.forEach((rowId) => {
        const rowDoc = rowDocs?.[rowId];

        if (!rowDoc) {
          return;
        }

        rowDoc.transact(() => {
          const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
          const rowData = rowSharedRoot.get(YjsEditorKey.database_row);

          const cells = rowData.get(YjsDatabaseKey.cells);

          const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);
          const fieldType = Number(field.get(YjsDatabaseKey.type));

          const cell = cells.get(fieldId);
          const newCell = cloneCell(fieldType, cell);

          cells.set(newId, newCell);

          if (fieldType !== FieldType.CreatedTime && fieldType !== FieldType.LastEditedTime) {
            rowData.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
          }
        });
      });

      return newId;
    },
    [database, rowDocs, sharedRoot]
  );
}

export function useUpdateRowMetaDispatch(rowId: string) {
  const rowDocMap = useRowDocMap();

  const rowDoc = rowDocMap?.[rowId];

  return useCallback(
    (key: RowMetaKey, value?: string | boolean) => {
      if (!rowDoc) {
        throw new Error(`Row not found`);
      }

      const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
      const row = rowSharedRoot.get(YjsEditorKey.database_row);
      const meta = rowSharedRoot.get(YjsEditorKey.meta);

      const keyId = getMetaIdMap(rowId).get(key);

      if (!keyId) {
        throw new Error(`Meta key not found: ${key}`);
      }

      const isDifferent = meta.get(keyId) !== value;

      if (!isDifferent) {
        return;
      }

      rowDoc.transact(() => {
        if (value === undefined) {
          meta.delete(keyId);
        } else {
          meta.set(keyId, value);
        }

        row.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
      });
    },
    [rowDoc, rowId]
  );
}

function updateDateCell(
  cell: YDatabaseCell,
  payload: {
    data: string;
    endTimestamp?: string;
    includeTime?: boolean;
    isRange?: boolean;
    reminderId?: string;
  }
) {
  cell.set(YjsDatabaseKey.data, payload.data);

  if (payload.endTimestamp !== undefined) {
    cell.set(YjsDatabaseKey.end_timestamp, payload.endTimestamp);
  }

  if (payload.includeTime !== undefined) {
    console.log('includeTime', payload.includeTime);
    cell.set(YjsDatabaseKey.include_time, payload.includeTime);
  }

  if (payload.isRange !== undefined) {
    cell.set(YjsDatabaseKey.is_range, payload.isRange);
  }

  if (payload.reminderId !== undefined) {
    cell.set(YjsDatabaseKey.reminder_id, payload.reminderId);
  }
}

export function useUpdateCellDispatch(rowId: string, fieldId: string) {
  const rowDocMap = useRowDocMap();
  const { field } = useFieldSelector(fieldId);

  return useCallback(
    (
      data: string | Y.Array<string>,
      dateOpts?: {
        endTimestamp?: string;
        includeTime?: boolean;
        isRange?: boolean;
        reminderId?: string;
      }
    ) => {
      const rowDoc = rowDocMap?.[rowId];

      if (!rowDoc) {
        throw new Error(`Row not found`);
      }

      const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
      const row = rowSharedRoot.get(YjsEditorKey.database_row);
      const cells = row.get(YjsDatabaseKey.cells);
      const cell = cells.get(fieldId);

      const type = Number(field.get(YjsDatabaseKey.type));

      rowDoc.transact(() => {
        if (!cell) {
          const newCell = new Y.Map() as YDatabaseCell;

          newCell.set(YjsDatabaseKey.created_at, String(dayjs().unix()));
          newCell.set(YjsDatabaseKey.field_type, type);
          newCell.set(YjsDatabaseKey.data, data);
          newCell.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));

          if (dateOpts && (typeof data === 'string' || typeof data === 'number')) {
            updateDateCell(newCell, {
              data,
              ...dateOpts,
            });
          }

          cells.set(fieldId, newCell);
        } else {
          cell.set(YjsDatabaseKey.data, data);

          if (dateOpts && (typeof data === 'string' || typeof data === 'number')) {
            updateDateCell(cell, {
              data,
              ...dateOpts,
            });
          }

          cell.set(YjsDatabaseKey.field_type, type);
          cell.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
        }

        row.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
      });
    },
    [field, fieldId, rowDocMap, rowId]
  );
}

function generateBoardSetting(database: YDatabase): YDatabaseFieldSettings {
  const fieldSettingsMap = new Y.Map() as YDatabaseFieldSettings;

  const boardFields = database.get(YjsDatabaseKey.fields);

  if (!boardFields) {
    return fieldSettingsMap;
  }

  boardFields.forEach((_, id) => {
    const setting = new Y.Map() as YDatabaseFieldSetting;

    setting.set(YjsDatabaseKey.visibility, FieldVisibility.HideWhenEmpty);

    fieldSettingsMap.set(id, setting);
  });

  return fieldSettingsMap;
}

function createBoardLayoutSetting() {
  const layoutSetting = new Y.Map() as YDatabaseBoardLayoutSetting;

  layoutSetting.set(YjsDatabaseKey.hide_ungrouped_column, true);
  layoutSetting.set(YjsDatabaseKey.collapse_hidden_groups, true);
  return layoutSetting;
}

function generateBoardLayoutSettings() {
  const layoutSettings = new Y.Map() as YDatabaseLayoutSettings;

  layoutSettings.set('1', createBoardLayoutSetting());
  return layoutSettings;
}

function createCalendarLayoutSetting(
  fieldOrders: YDatabaseFieldOrders | { id: string }[],
  database: YDatabase
) {
  const layoutSetting = new Y.Map() as YDatabaseCalendarLayoutSetting;
  let dateFieldId = '';
  const orders = Array.isArray(fieldOrders) ? fieldOrders : fieldOrders.toArray();

  orders.some(({ id }) => {
    const field = database.get(YjsDatabaseKey.fields)?.get(id);

    if (field && Number(field.get(YjsDatabaseKey.type)) === FieldType.DateTime) {
      dateFieldId = id;
      return true;
    }

    return false;
  });

  layoutSetting.set(YjsDatabaseKey.field_id, dateFieldId);
  layoutSetting.set(YjsDatabaseKey.first_day_of_week, 0);
  layoutSetting.set(YjsDatabaseKey.show_week_numbers, true);
  layoutSetting.set(YjsDatabaseKey.show_weekends, true);
  layoutSetting.set(YjsDatabaseKey.layout_ty, 0);
  layoutSetting.set(YjsDatabaseKey.show_time_grid, false);
  layoutSetting.set(YjsDatabaseKey.add_page_field_ids, '[]');
  layoutSetting.set(YjsDatabaseKey.default_title, '');
  layoutSetting.set(YjsDatabaseKey.add_page_templates, '[]');
  layoutSetting.set(YjsDatabaseKey.document_templates, '[]');
  layoutSetting.set(YjsDatabaseKey.calendar_preview_field_ids, '[]');
  layoutSetting.set(YjsDatabaseKey.show_template_progress, true);
  return layoutSetting;
}

function generateCalendarLayoutSettings(
  fieldOrders: YDatabaseFieldOrders | { id: string }[],
  database: YDatabase
) {
  const layoutSettings = new Y.Map() as YDatabaseLayoutSettings;

  layoutSettings.set('2', createCalendarLayoutSetting(fieldOrders, database));
  return layoutSettings;
}

function createTimelineLayoutSetting(
  fieldOrders: YDatabaseFieldOrders | { id: string }[],
  database: YDatabase
) {
  const layoutSetting = new Y.Map() as YDatabaseTimelineLayoutSetting;
  let dateFieldId = '';
  const orders = Array.isArray(fieldOrders) ? fieldOrders : fieldOrders.toArray();

  orders.some(({ id }) => {
    const field = database.get(YjsDatabaseKey.fields)?.get(id);

    if (field && Number(field.get(YjsDatabaseKey.type)) === FieldType.DateTime) {
      dateFieldId = id;
      return true;
    }

    return false;
  });

  layoutSetting.set(YjsDatabaseKey.field_id, dateFieldId);
  layoutSetting.set(YjsDatabaseKey.zoom_level, 2);
  layoutSetting.set(YjsDatabaseKey.show_table, false);
  layoutSetting.set(YjsDatabaseKey.timeline_preview_field_ids, '[]');
  return layoutSetting;
}

function ensureTimelineLayoutSetting(view: YDatabaseView, database?: YDatabase) {
  let layoutSettings = view.get(YjsDatabaseKey.layout_settings);

  if (!layoutSettings) {
    layoutSettings = new Y.Map() as YDatabaseLayoutSettings;
    view.set(YjsDatabaseKey.layout_settings, layoutSettings);
  }

  let setting = layoutSettings.get('5');

  if (!setting) {
    if (database) {
      const fieldOrders = view.get(YjsDatabaseKey.field_orders);

      setting = createTimelineLayoutSetting(fieldOrders, database) as unknown as YDatabaseTimelineLayoutSetting;
    } else {
      setting = new Y.Map() as YDatabaseTimelineLayoutSetting;
      setting.set(YjsDatabaseKey.field_id, '');
      setting.set(YjsDatabaseKey.zoom_level, 2);
      setting.set(YjsDatabaseKey.show_table, false);
      setting.set(YjsDatabaseKey.timeline_preview_field_ids, '[]');
    }
    layoutSettings.set('5', setting);
  }

  return setting;
}

export function useUpdateTimelineLayoutSettingDispatch() {
  const view = useDatabaseView();
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (values: { fieldId?: string; zoomLevel?: number; showTable?: boolean; previewFieldIds?: string[] }) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const setting = ensureTimelineLayoutSetting(view, database);

            if (values.fieldId !== undefined) setting.set(YjsDatabaseKey.field_id, values.fieldId);
            if (values.zoomLevel !== undefined) setting.set(YjsDatabaseKey.zoom_level, values.zoomLevel);
            if (values.showTable !== undefined) setting.set(YjsDatabaseKey.show_table, values.showTable);
            if (values.previewFieldIds !== undefined) {
              setting.set(YjsDatabaseKey.timeline_preview_field_ids, JSON.stringify(values.previewFieldIds));
            }
          },
        ],
        'updateTimelineLayoutSetting'
      );
    },
    [database, sharedRoot, view]
  );
}

export function useUpdateCalendarLayoutSettingDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (layout: CalendarLayout) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            let layoutSettings = view.get(YjsDatabaseKey.layout_settings);

            if (!layoutSettings) {
              layoutSettings = new Y.Map() as YDatabaseLayoutSettings;
              view.set(YjsDatabaseKey.layout_settings, layoutSettings);
            }
            let setting = layoutSettings.get('2');

            if (!setting) {
              setting = new Y.Map() as YDatabaseCalendarLayoutSetting;
              layoutSettings.set('2', setting);
            }

            setting.set(YjsDatabaseKey.layout_ty, layout);
          },
        ],
        'updateCalendarLayoutSetting'
      );
    },
    [sharedRoot, view]
  );
}

function ensureCalendarLayoutSetting(view: YDatabaseView) {
  let layoutSettings = view.get(YjsDatabaseKey.layout_settings);

  if (!layoutSettings) {
    layoutSettings = new Y.Map() as YDatabaseLayoutSettings;
    view.set(YjsDatabaseKey.layout_settings, layoutSettings);
  }

  let setting = layoutSettings.get('2');

  if (!setting) {
    setting = new Y.Map() as YDatabaseCalendarLayoutSetting;
    layoutSettings.set('2', setting);
  }

  return setting;
}

function useUpdateCalendarSettingValueDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (key: YjsDatabaseKey.show_time_grid | YjsDatabaseKey.add_page_field_ids | YjsDatabaseKey.default_title, value: boolean | string) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const setting = ensureCalendarLayoutSetting(view);

            setting.set(key, value);
          },
        ],
        'updateCalendarSettingValue'
      );
    },
    [sharedRoot, view]
  );
}

export function useUpdateCalendarShowTimeGridDispatch() {
  const update = useUpdateCalendarSettingValueDispatch();

  return useCallback(
    (showTimeGrid: boolean) => update(YjsDatabaseKey.show_time_grid, showTimeGrid),
    [update]
  );
}

export function useUpdateCalendarAddPageFieldsDispatch() {
  const update = useUpdateCalendarSettingValueDispatch();

  return useCallback(
    (fieldIds: string[]) => update(YjsDatabaseKey.add_page_field_ids, JSON.stringify(fieldIds)),
    [update]
  );
}

export function useUpdateCalendarDefaultTitleDispatch() {
  const update = useUpdateCalendarSettingValueDispatch();

  return useCallback(
    (title: string) => update(YjsDatabaseKey.default_title, title),
    [update]
  );
}

export function useUpdateCalendarDocumentTemplatesDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (templates: CalendarDocumentTemplate[]) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const setting = ensureCalendarLayoutSetting(view);

            setting.set(YjsDatabaseKey.document_templates, JSON.stringify(templates));
          },
        ],
        'updateCalendarDocumentTemplates'
      );
    },
    [sharedRoot, view]
  );
}

export function useUpdateCalendarPreviewFieldIdsDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (fieldIds: string[]) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const setting = ensureCalendarLayoutSetting(view);

            setting.set(YjsDatabaseKey.calendar_preview_field_ids, JSON.stringify(fieldIds));
          },
        ],
        'updateCalendarPreviewFieldIds'
      );
    },
    [sharedRoot, view]
  );
}

export function useUpdateCalendarShowTemplateProgressDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (show: boolean) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const setting = ensureCalendarLayoutSetting(view);

            setting.set(YjsDatabaseKey.show_template_progress, show);
          },
        ],
        'updateCalendarShowTemplateProgress'
      );
    },
    [sharedRoot, view]
  );
}

export function useUpdateCalendarAddPageTemplatesDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (templates: CalendarPageTemplate[]) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const setting = ensureCalendarLayoutSetting(view);

            setting.set(YjsDatabaseKey.add_page_templates, JSON.stringify(templates));
            // Keep default_title in sync as a legacy fallback for older clients.
            setting.set(YjsDatabaseKey.default_title, templates[0]?.title || '');
          },
        ],
        'updateCalendarTemplates'
      );
    },
    [sharedRoot, view]
  );
}

function generateBoardGroup(
  database: YDatabase,
  fieldOrders: YDatabaseFieldOrders | { id: string }[]
) {
  const groups = new Y.Array() as YDatabaseGroups;
  let groupField: YDatabaseField | undefined;
  const orders = Array.isArray(fieldOrders) ? fieldOrders : fieldOrders.toArray();

  orders.some(({ id }) => {
    const field = database.get(YjsDatabaseKey.fields)?.get(id);

    if (!field) {
      return;
    }

    const type = Number(field.get(YjsDatabaseKey.type));

    if (
      [
        FieldType.SingleSelect,
        FieldType.MultiSelect,
        FieldType.Checkbox,
        // FieldType.DateTime,
        // FieldType.CreatedTime,
        // FieldType.LastEditedTime,
      ].includes(type)
    ) {
      groupField = field;
      return true;
    }

    return false;
  });

  if (groupField) {
    const group = generateGroupByField(groupField);

    groups.push([group]);
  }

  return groups;
}

const DEFAULT_DATABASE_VIEW_NAMES: Record<DatabaseViewLayout, string> = {
  [DatabaseViewLayout.Grid]: 'Table',
  [DatabaseViewLayout.Board]: 'Board',
  [DatabaseViewLayout.Calendar]: 'Calendar',
  [DatabaseViewLayout.List]: 'List',
  [DatabaseViewLayout.Gallery]: 'Gallery',
  [DatabaseViewLayout.Timeline]: 'Timeline',
};

export interface AddDatabaseViewOptions {
  layout: DatabaseViewLayout;
  name?: string;
  sourceViewId?: string;
  copyConfig?: boolean;
  icon?: ViewIcon | null;
  extra?: Partial<ViewExtra>;
}

function cloneOrderItems<T extends Record<string, unknown>>(items: T[] | undefined): T[] {
  return (items || []).map((item) => ({ ...cloneYValue(item) }));
}

function getViewLayoutForFolder(layout: DatabaseViewLayout): ViewLayout {
  switch (layout) {
    case DatabaseViewLayout.Board:
      return ViewLayout.Board;
    case DatabaseViewLayout.Calendar:
      return ViewLayout.Calendar;
    // List and Gallery are database layouts, while folder views only know
    // Grid/Board/Calendar. Keep them under a Grid folder view.
    case DatabaseViewLayout.List:
    case DatabaseViewLayout.Gallery:
    case DatabaseViewLayout.Timeline:
    case DatabaseViewLayout.Grid:
    default:
      return ViewLayout.Grid;
  }
}

export function useAddDatabaseView() {
  const { iidIndex, createFolderView, updatePage } = useDatabaseContext();
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    async (layoutOrOptions: DatabaseViewLayout | AddDatabaseViewOptions) => {
      if (!createFolderView) {
        throw new Error('createFolderView not found');
      }

      const options: AddDatabaseViewOptions =
        typeof layoutOrOptions === 'number' ? { layout: layoutOrOptions } : layoutOrOptions;
      const layout = options.layout;
      const databaseId = database.get(YjsDatabaseKey.id);
      const views = database.get(YjsDatabaseKey.views);
      const sourceViewId = options.sourceViewId || iidIndex;
      const sourceView = views?.get(sourceViewId) || views?.get(iidIndex);
      const primaryView = views?.get(iidIndex);
      const fallbackRowOrders = cloneOrderItems(
        sourceView?.get(YjsDatabaseKey.row_orders)?.toArray() ||
          primaryView?.get(YjsDatabaseKey.row_orders)?.toArray() ||
          []
      );
      const fields = database.get(YjsDatabaseKey.fields);
      const fallbackFieldOrders = cloneOrderItems(
        sourceView?.get(YjsDatabaseKey.field_orders)?.toArray() ||
          primaryView?.get(YjsDatabaseKey.field_orders)?.toArray() ||
          Array.from(fields?.keys() || []).map((id) => ({ id }))
      );
      const sourceConfig =
        options.copyConfig && sourceView ? cloneDatabaseViewConfig(sourceView) : {};
      // Read keys from the integrated source view: cloned Y types are detached
      // until attached to the new view, and detached Y.Map.get() is empty.
      const sourceLayoutSettings = options.copyConfig
        ? sourceView?.get(YjsDatabaseKey.layout_settings)
        : undefined;
      const hasCopiedBoardSettings = Boolean(sourceLayoutSettings?.get('1'));
      const hasCopiedCalendarSettings = Boolean(sourceLayoutSettings?.get('2'));
      const hasCopiedTimelineSettings = Boolean(sourceLayoutSettings?.get('5'));
      const name = options.name?.trim() || DEFAULT_DATABASE_VIEW_NAMES[layout];

      const newViewId = await createFolderView({
        layout: getViewLayoutForFolder(layout),
        parentViewId: iidIndex,
        name,
        databaseId,
      });

      executeOperations(
        sharedRoot,
        [
          () => {
            const newView = new Y.Map() as YDatabaseView;

            const getClonedArray = <T>(key: YjsDatabaseKey): Y.Array<T> => {
              const configured = sourceConfig[key];

              if (configured instanceof Y.Array) {
                return configured as Y.Array<T>;
              }

              return new Y.Array<T>();
            };

            const getClonedMap = (key: YjsDatabaseKey): Y.Map<unknown> => {
              const configured = sourceConfig[key];

              if (configured instanceof Y.Map) {
                return configured;
              }

              return new Y.Map<unknown>();
            };

            const rowOrders = getClonedArray<{ id: string; height: number }>(YjsDatabaseKey.row_orders);
            const fieldOrders = getClonedArray<{ id: string }>(YjsDatabaseKey.field_orders);

            if (rowOrders.length === 0 && fallbackRowOrders.length > 0) {
              rowOrders.push(fallbackRowOrders);
            }

            if (fieldOrders.length === 0 && fallbackFieldOrders.length > 0) {
              fieldOrders.push(fallbackFieldOrders);
            }

            const filters = getClonedArray(YjsDatabaseKey.filters);
            const sorts = getClonedArray(YjsDatabaseKey.sorts);
            const calculations = getClonedArray(YjsDatabaseKey.calculations);
            let groups = getClonedArray(YjsDatabaseKey.groups);
            let fieldSettings = getClonedMap(YjsDatabaseKey.field_settings);
            let layoutSettings = getClonedMap(YjsDatabaseKey.layout_settings);

            if (!options.copyConfig && [DatabaseViewLayout.Board, DatabaseViewLayout.Calendar].includes(layout)) {
              fieldSettings = generateBoardSetting(database) as unknown as Y.Map<unknown>;
            }

            if (layout === DatabaseViewLayout.Board) {
              if (groups.length === 0) {
                groups = generateBoardGroup(database, fallbackFieldOrders) as unknown as Y.Array<unknown>;
              }

              if (!hasCopiedBoardSettings) {
                layoutSettings.set('1', createBoardLayoutSetting());
              }
            } else if (layout === DatabaseViewLayout.Calendar) {
              if (!hasCopiedCalendarSettings) {
                layoutSettings.set(
                  '2',
                  createCalendarLayoutSetting(fallbackFieldOrders, database)
                );
              }
            } else if (layout === DatabaseViewLayout.Timeline) {
              if (!hasCopiedTimelineSettings) {
                layoutSettings.set(
                  '5',
                  createTimelineLayoutSetting(fallbackFieldOrders, database)
                );
              }
            }

            newView.set(YjsDatabaseKey.database_id, databaseId);
            newView.set(YjsDatabaseKey.name, name);
            newView.set(YjsDatabaseKey.layout, layout);
            newView.set(YjsDatabaseKey.row_orders, rowOrders);
            newView.set(YjsDatabaseKey.field_orders, fieldOrders);
            newView.set(YjsDatabaseKey.created_at, String(dayjs().unix()));
            newView.set(YjsDatabaseKey.modified_at, String(dayjs().unix()));
            newView.set(YjsDatabaseKey.field_settings, fieldSettings);
            newView.set(YjsDatabaseKey.layout_settings, layoutSettings);
            newView.set(YjsDatabaseKey.filters, filters);
            newView.set(YjsDatabaseKey.sorts, sorts);
            newView.set(YjsDatabaseKey.groups, groups);
            newView.set(YjsDatabaseKey.calculations, calculations);
            newView.set(YjsDatabaseKey.is_inline, false);

            views.set(newViewId, newView);
          },
        ],
        options.copyConfig ? 'duplicateDatabaseView' : 'addDatabaseView'
      );

      // Folder views keep their icon/extra metadata outside the database
      // collab. Copy those fields when duplicating a view.
      if (updatePage && (options.icon || options.extra)) {
        try {
          await updatePage(newViewId, {
            name,
            ...(options.icon ? { icon: options.icon } : {}),
            ...(options.extra ? { extra: options.extra } : {}),
          });
        } catch (error) {
          console.error('Failed to copy database view metadata', error);
        }
      }

      return newViewId;
    },
    [createFolderView, database, iidIndex, sharedRoot, updatePage]
  );
}

export function useDuplicateDatabaseView() {
  const database = useDatabase();
  const addDatabaseView = useAddDatabaseView();

  return useCallback(
    async (
      viewId: string,
      options?: {
        name?: string;
        sourceName?: string;
        icon?: ViewIcon | null;
        extra?: Partial<ViewExtra>;
      }
    ) => {
      const sourceView = database.get(YjsDatabaseKey.views)?.get(viewId);

      if (!sourceView) {
        throw new Error('View not found');
      }

      const layout = Number(sourceView.get(YjsDatabaseKey.layout)) as DatabaseViewLayout;
      const sourceName =
        options?.sourceName?.trim() ||
        String(sourceView.get(YjsDatabaseKey.name) || '').trim() ||
        DEFAULT_DATABASE_VIEW_NAMES[layout] ||
        'Untitled';
      const name = options?.name?.trim() || `${sourceName} copy`;

      return addDatabaseView({
        layout,
        name,
        sourceViewId: viewId,
        copyConfig: true,
        icon: options?.icon,
        extra: options?.extra,
      });
    },
    [addDatabaseView, database]
  );
}

export function useUpdateDatabaseViewLayoutDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (viewId: string, layout: DatabaseViewLayout) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const view = database.get(YjsDatabaseKey.views)?.get(viewId);

            if (!view) {
              throw new Error(`View not found`);
            }

            if (Number(view.get(YjsDatabaseKey.layout)) === layout) {
              return;
            }

            const existingLayoutSettings = view.get(YjsDatabaseKey.layout_settings);

            if (layout === DatabaseViewLayout.Board) {
              const fieldOrders = view.get(YjsDatabaseKey.field_orders);
              const existingGroups = view.get(YjsDatabaseKey.groups);

              if (!existingGroups || existingGroups.length === 0) {
                view.set(YjsDatabaseKey.groups, generateBoardGroup(database, fieldOrders));
              }

              if (!existingLayoutSettings?.get('1')) {
                if (existingLayoutSettings) {
                  existingLayoutSettings.set('1', createBoardLayoutSetting());
                } else {
                  view.set(YjsDatabaseKey.layout_settings, generateBoardLayoutSettings());
                }
              }
            } else if (layout === DatabaseViewLayout.Calendar) {
              if (!existingLayoutSettings?.get('2')) {
                const fieldOrders = view.get(YjsDatabaseKey.field_orders);

                if (existingLayoutSettings) {
                  existingLayoutSettings.set(
                    '2',
                    createCalendarLayoutSetting(fieldOrders, database)
                  );
                } else {
                  view.set(
                    YjsDatabaseKey.layout_settings,
                    generateCalendarLayoutSettings(fieldOrders, database)
                  );
                }
              }
            } else if (layout === DatabaseViewLayout.Timeline) {
              if (!existingLayoutSettings?.get('5')) {
                const fieldOrders = view.get(YjsDatabaseKey.field_orders);

                if (existingLayoutSettings) {
                  existingLayoutSettings.set(
                    '5',
                    createTimelineLayoutSetting(fieldOrders, database)
                  );
                } else {
                  const nextSettings = new Y.Map() as YDatabaseLayoutSettings;

                  nextSettings.set('5', createTimelineLayoutSetting(fieldOrders, database));
                  view.set(YjsDatabaseKey.layout_settings, nextSettings);
                }
              }
            }

            view.set(YjsDatabaseKey.layout, layout);
            view.set(YjsDatabaseKey.modified_at, String(dayjs().unix()));
          },
        ],
        'updateDatabaseLayout'
      );
    },
    [database, sharedRoot]
  );
}

export function useUpdateDatabaseLayout(viewId: string) {
  const updateDatabaseViewLayout = useUpdateDatabaseViewLayoutDispatch();

  return useCallback(
    (layout: DatabaseViewLayout) => {
      updateDatabaseViewLayout(viewId, layout);
    },
    [updateDatabaseViewLayout, viewId]
  );
}

export function useUpdateDatabaseView() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const { updatePage } = useDatabaseContext();

  return useCallback(
    async (viewId: string, payload: UpdatePagePayload) => {
      await updatePage?.(viewId, payload);

      executeOperations(
        sharedRoot,
        [
          () => {
            const view = database.get(YjsDatabaseKey.views)?.get(viewId);

            if (!view) {
              throw new Error(`View not found`);
            }

            const name = payload.name || view.get(YjsDatabaseKey.name);

            view.set(YjsDatabaseKey.name, name);
          },
        ],
        'renameDatabaseView'
      );
    },
    [database, updatePage, sharedRoot]
  );
}

export function useDeleteView() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const { deletePage, iidIndex } = useDatabaseContext();

  return useCallback(
    async (viewId: string) => {
      // The database page's own folder view is also the inline database view.
      // Deleting it must keep the page and the database alive, so hide the view
      // from the tab bar instead of moving the whole page to trash.
      const isPrimaryView = viewId === iidIndex;

      if (!isPrimaryView) {
        await deletePage?.(viewId);
      }

      executeOperations(
        sharedRoot,
        [
          () => {
            const view = database.get(YjsDatabaseKey.views)?.get(viewId);

            if (!view) {
              throw new Error(`View not found`);
            }

            if (isPrimaryView) {
              view.set(YjsDatabaseKey.hidden, true);
            } else {
              database.get(YjsDatabaseKey.views)?.delete(viewId);
            }
          },
        ],
        isPrimaryView ? 'hidePrimaryView' : 'deleteView'
      );
    },
    [database, deletePage, iidIndex, sharedRoot]
  );
}

export function useReorderDatabaseViewsDispatch() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (orderedIds: string[]) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const views = database.get(YjsDatabaseKey.views);

            if (!views) return;
            const allIds = Array.from(views.keys());
            const stored = parseViewOrders(database.get(YjsDatabaseKey.view_orders));
            const base = [
              ...stored.filter((id) => allIds.includes(id)),
              ...allIds.filter((id) => !stored.includes(id)),
            ];
            const requested = orderedIds.filter((id) => allIds.includes(id));
            const nextOrder = [...requested, ...base.filter((id) => !requested.includes(id))];

            database.set(VIEW_ORDERS_KEY, JSON.stringify(nextOrder));
          },
        ],
        'reorderDatabaseViews'
      );
    },
    [database, sharedRoot]
  );
}

export function useSwitchPropertyType() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const rowDocMap = useRowDocMap();

  return useCallback(
    (fieldId: string, fieldType: FieldType) => {
      if (!rowDocMap) {
        throw new Error(`Row docs not found`);
      }

      const rows = Object.keys(rowDocMap);

      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            const oldFieldType = Number(field.get(YjsDatabaseKey.type));

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            // Check if the field type is supported for type options
            if (
              [
                FieldType.Number,
                FieldType.SingleSelect,
                FieldType.MultiSelect,
                FieldType.DateTime,
                FieldType.CreatedTime,
                FieldType.LastEditedTime,
                FieldType.FileMedia,
              ].includes(fieldType)
            ) {
              // Ensure the type option map is created
              if (!typeOptionMap) {
                typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

                field.set(YjsDatabaseKey.type_option, typeOptionMap);
              }

              const typeOption = typeOptionMap.get(String(fieldType));

              // Check if the type option is created, if not, create it with default values
              // Otherwise, just ignore it
              if (typeOption === undefined || Array.from(typeOption.keys()).length === 0) {
                const newTypeOption = new Y.Map() as YMapFieldTypeOption;

                // Set default values for the type option
                if ([FieldType.CreatedTime, FieldType.LastEditedTime, FieldType.DateTime].includes(fieldType)) {
                  // to DateTime
                  newTypeOption.set(YjsDatabaseKey.time_format, TimeFormat.TwentyFourHour);
                  newTypeOption.set(YjsDatabaseKey.date_format, DateFormat.Friendly);
                  if (oldFieldType !== FieldType.DateTime) {
                    newTypeOption.set(YjsDatabaseKey.include_time, true);
                  }
                } else if (fieldType === FieldType.Number) {
                  // to Number
                  newTypeOption.set(YjsDatabaseKey.format, NumberFormat.Num);
                } else if ([FieldType.SingleSelect, FieldType.MultiSelect].includes(fieldType)) {
                  // to Select
                  const rows = Object.keys(rowDocMap);
                  let content = '';

                  switch (oldFieldType) {
                    // From SingleSelect or MultiSelect to Select, keep the content
                    case FieldType.SingleSelect:
                    case FieldType.MultiSelect: {
                      const oldTypeOption = typeOptionMap.get(String(oldFieldType));

                      if (oldTypeOption) {
                        content = oldTypeOption.get(YjsDatabaseKey.content) || '';
                      }

                      break;
                    }

                    // From other types to Select, generate options from rows
                    case FieldType.Checkbox:
                    case FieldType.RichText:
                    case FieldType.Number:
                    case FieldType.URL: {
                      const options = new Set<string>();

                      // If the old field type is Checkbox, add Yes/No options
                      if (oldFieldType === FieldType.Checkbox) {
                        options.add('Yes');
                        options.add('No');
                      } else {
                        rows.forEach((rowId) => {
                          const rowDoc = rowDocMap[rowId];

                          if (!rowDoc) {
                            return;
                          }

                          getOptionsFromRow(rowDoc, fieldId).forEach((option) => {
                            options.add(option);
                          });
                        });
                      }

                      content = JSON.stringify({
                        disable_color: false,
                        options: Array.from(options).map((name) => {
                          return {
                            id: name,
                            name,
                            color: getColorByOption(name),
                          };
                        }),
                      });

                      break;
                    }
                  }

                  // Set the content for the type option
                  newTypeOption.set(YjsDatabaseKey.content, content);
                } else if (fieldType === FieldType.FileMedia) {
                  // to FileMedia
                  const content = JSON.stringify({
                    hide_file_names: true,
                  });

                  newTypeOption.set(YjsDatabaseKey.content, content);
                }

                typeOptionMap.set(String(fieldType), newTypeOption);
              }
            }

            field.set(YjsDatabaseKey.type, fieldType);

            const lastModified = field.get(YjsDatabaseKey.last_modified);

            // Before update-last modified time, check if the field is created
            if (!lastModified) {
              const fieldName = getFieldName(fieldType);

              // Set the default name for the field if it is created
              field.set(YjsDatabaseKey.name, fieldName);
            }

            field.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));

            rows.forEach((row) => {
              const rowDoc = rowDocMap?.[row];

              if (!rowDoc) {
                return;
              }

              rowDoc.transact(() => {
                const rowSharedRoot = rowDoc.getMap(YjsEditorKey.data_section) as YSharedRoot;
                const row = rowSharedRoot.get(YjsEditorKey.database_row);
                const cells = row.get(YjsDatabaseKey.cells);
                const cell = cells.get(fieldId);

                // Update each cell
                if (cell) {
                  const data = cell.get(YjsDatabaseKey.data);
                  let newData = data instanceof Y.Array ? data.clone() : data;

                  // From Relation or Files & Media to other types, clear the data
                  if ([FieldType.Relation, FieldType.Checklist].includes(oldFieldType)) {
                    newData = null;
                  } else {
                    // Handle transformation of data based on the new field type
                    // 1. to RichText
                    if ([FieldType.RichText, FieldType.URL].includes(fieldType)) {
                      const cellType = Number(cell.get(YjsDatabaseKey.field_type));
                      const typeOption = field.get(YjsDatabaseKey.type_option)?.get(String(cellType));

                      switch (cellType) {
                        // From Number to RichText, keep the number format value
                        case FieldType.Number: {
                          const format =
                            (Number(typeOption.get(YjsDatabaseKey.format)) as NumberFormat) ?? NumberFormat.Num;

                          if (data) {
                            newData = EnhancedBigStats.parse(data.toString(), format) || '';
                          }

                          break;
                        }

                        case FieldType.SingleSelect:
                        case FieldType.MultiSelect: {
                          const selectedIds = (data as string).split(',');
                          const typeOption = typeOptionMap.get(String(cellType));
                          const content = typeOption.get(YjsDatabaseKey.content);

                          try {
                            const parsedContent = JSON.parse(content) as SelectTypeOption;
                            const options = parsedContent.options;
                            const selectedNames = selectedIds
                              .map((id) => {
                                const option = options.find((opt) => opt.id === id);

                                if (!option) {
                                  return '';
                                }

                                return option.name;
                              })
                              .filter((name) => name !== '');

                            newData = selectedNames.join(',');
                          } catch (e) {
                            // do nothing
                          }

                          break;
                        }

                        case FieldType.DateTime: {
                          const dateCell = parseYDatabaseDateTimeCellToCell(cell);

                          newData = getDateCellStr({
                            cell: dateCell,
                            field,
                          });

                          break;
                        }

                        default:
                          break;
                      }
                    }

                    // 2. to Number
                    if (fieldType === FieldType.Number) {
                      if (oldFieldType === FieldType.Checkbox) {
                        // From Checkbox to Number, convert Yes/No to 1/0
                        newData = (data as string).toLowerCase() === 'yes' ? '1' : '0';
                      } else if ((typeof data === 'number' || typeof data === 'string') && !isNaN(Number(data))) {
                        // From other types to Number, keep the number format value
                        newData = data;
                      } else {
                        const start =
                          typeof data === 'number' || typeof data === 'string'
                            ? data.toString().split(RIGHTWARDS_ARROW)[0]
                            : '';

                        // If the data is a date string, convert it to a timestamp
                        if (data && start && isDate(start)) {
                          const date = safeParseTimestamp(start);

                          if (date) {
                            newData = date.unix().toString();
                          }
                        }
                      }
                    }

                    // 3. to SingleSelect or MultiSelect
                    if ([FieldType.SingleSelect, FieldType.MultiSelect].includes(fieldType)) {
                      const typeOption = typeOptionMap.get(String(fieldType));
                      const content = typeOption.get(YjsDatabaseKey.content);

                      try {
                        const parsedContent = JSON.parse(content) as SelectTypeOption;
                        const options = parsedContent.options;

                        const selectedOptionNames = (data as string).split(',');
                        const selectedOptionIds = selectedOptionNames
                          .map((name) => {
                            const option = options.find((opt) => opt.name === name || opt.id === name);

                            if (!option) {
                              return '';
                            }

                            return option.id;
                          })
                          .filter((id) => id !== '');

                        newData = selectedOptionIds.join(',');
                      } catch (e) {
                        // do nothing
                      }
                    }

                    // 4. to DateTime
                    if (fieldType === FieldType.DateTime) {
                      if (data && (typeof data === 'string' || typeof data === 'number')) {
                        const start = data.toString().split('-')[0];

                        newData = safeParseTimestamp(start).unix();
                      }
                    }

                    // 5. to Relation or Files & Media
                    if ([FieldType.Relation].includes(fieldType)) {
                      newData = new Y.Array<string>();
                    }
                  }

                  cell.set(YjsDatabaseKey.field_type, fieldType);
                  cell.set(YjsDatabaseKey.data, newData);
                  cell.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
                  row.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
                }
              });
            });
          },
        ],
        'switchPropertyType'
      );
    },
    [database, sharedRoot, rowDocMap]
  );
}

export function useUpdateNumberTypeOption() {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (fieldId: string, format: NumberFormat) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            const typeOption = typeOptionMap.get(String(FieldType.Number));

            if (!typeOption) {
              const newTypeOption = new Y.Map() as YMapFieldTypeOption;

              newTypeOption.set(YjsDatabaseKey.format, format);

              typeOptionMap.set(String(FieldType.Number), newTypeOption);
            } else {
              typeOption.set(YjsDatabaseKey.format, format);
            }

            field.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
          },
        ],
        'updateNumberTypeOption'
      );
    },
    [database, sharedRoot]
  );
}

export function useUpdateTranslateLanguage(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (language: AITranslateLanguage) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            const typeOption = typeOptionMap.get(String(FieldType.AITranslations));

            if (!typeOption) {
              const newTypeOption = new Y.Map() as YMapFieldTypeOption;

              newTypeOption.set(YjsDatabaseKey.language, language);

              typeOptionMap.set(String(FieldType.AITranslations), newTypeOption);
            } else {
              typeOption.set(YjsDatabaseKey.language, language);
            }

            field.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
          },
        ],
        'updateTranslateLanguage'
      );
    },
    [database, fieldId, sharedRoot]
  );
}

export function useAddSelectOption(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (option: SelectOption) => {
      const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

      if (!field) {
        throw new Error(`Field not found`);
      }

      executeOperations(
        sharedRoot,
        [
          () => {
            const fieldType = Number(field.get(YjsDatabaseKey.type));

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            let typeOption = typeOptionMap.get(String(fieldType));

            if (!typeOption) {
              typeOption = new Y.Map() as YMapFieldTypeOption;

              typeOption.set(
                YjsDatabaseKey.content,
                JSON.stringify({
                  disable_color: false,
                  options: [],
                })
              );

              typeOptionMap.set(String(fieldType), typeOption);
            }

            const content = typeOption.get(YjsDatabaseKey.content);

            if (!content) {
              throw new Error(`Content not found`);
            }

            const options = JSON.parse(content) as SelectTypeOption;
            const newOptions = [...options.options];

            // Check if the option already exists
            if (newOptions.some((opt) => opt.name === option.name)) {
              return;
            }

            newOptions.push(option);
            typeOption.set(
              YjsDatabaseKey.content,
              JSON.stringify({
                ...options,
                options: newOptions,
              })
            );
          },
        ],
        'addSelectOption'
      );

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          const groups = view?.get(YjsDatabaseKey.groups);

          const group = groups?.toArray().find((item) => {
            return item.get(YjsDatabaseKey.field_id) === fieldId;
          });

          if (group) {
            const columns = group.get(YjsDatabaseKey.groups);
            const column = columns.toArray().find((col) => col.id === option.id);

            if (!column) {
              columns.push([
                {
                  id: option.id,
                  visible: true,
                },
              ]);
            }
          }
        },
        'insertSelectOptionToGroup'
      );
    },
    [database, fieldId, sharedRoot]
  );
}

export function useReorderSelectFieldOptions(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

  if (!field) {
    throw new Error(`Field not found`);
  }

  return useCallback(
    (optionId: string, beforeId?: string) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const fieldType = Number(field.get(YjsDatabaseKey.type));

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            let typeOption = typeOptionMap.get(String(fieldType));

            if (!typeOption) {
              typeOption = new Y.Map() as YMapFieldTypeOption;

              typeOption.set(
                YjsDatabaseKey.content,
                JSON.stringify({
                  disable_color: false,
                  options: [],
                })
              );

              typeOptionMap.set(String(fieldType), typeOption);
            }

            let content = typeOption.get(YjsDatabaseKey.content);

            if (!content) {
              content = JSON.stringify({
                disable_color: false,
                options: [],
              });
            }

            const data = JSON.parse(content) as SelectTypeOption;

            const options = data.options;

            const index = options.findIndex((opt) => opt.id === optionId);
            const option = options[index];

            if (index === -1) {
              return;
            }

            const newOptions = [...options];
            const beforeIndex = newOptions.findIndex((opt) => opt.id === beforeId);

            if (beforeIndex === index) {
              return;
            }

            newOptions.splice(index, 1);

            if (beforeId === undefined || beforeIndex === -1) {
              newOptions.unshift(option);
            } else {
              const targetIndex = beforeIndex > index ? beforeIndex - 1 : beforeIndex;

              newOptions.splice(targetIndex + 1, 0, option);
            }

            typeOption.set(
              YjsDatabaseKey.content,
              JSON.stringify({
                ...data,
                options: newOptions,
              })
            );
          },
        ],
        'updateSelectOptions'
      );
    },
    [field, sharedRoot]
  );
}

export function useDeleteSelectOption(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (optionId: string) => {
      const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

      if (!field) {
        throw new Error(`Field not found`);
      }

      executeOperations(
        sharedRoot,
        [
          () => {
            const fieldType = Number(field.get(YjsDatabaseKey.type));

            if (![FieldType.SingleSelect, FieldType.MultiSelect].includes(fieldType)) {
              return;
            }

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            let typeOption = typeOptionMap.get(String(fieldType));

            if (!typeOption) {
              typeOption = new Y.Map() as YMapFieldTypeOption;

              typeOption.set(
                YjsDatabaseKey.content,
                JSON.stringify({
                  disable_color: false,
                  options: [],
                })
              );

              typeOptionMap.set(String(fieldType), typeOption);
            }

            const content = typeOption.get(YjsDatabaseKey.content);

            if (!content) {
              throw new Error(`Content not found`);
            }

            const options = JSON.parse(content) as SelectTypeOption;
            const newOptions = options.options.filter((opt) => opt.id !== optionId);

            typeOption.set(
              YjsDatabaseKey.content,
              JSON.stringify({
                ...options,
                options: newOptions,
              })
            );
          },
        ],
        'deleteSelectOption'
      );

      executeOperationWithAllViews(
        sharedRoot,
        database,
        (view) => {
          const groups = view?.get(YjsDatabaseKey.groups);

          const group = groups?.toArray().find((item) => {
            return item.get(YjsDatabaseKey.field_id) === fieldId;
          });

          if (group) {
            const columns = group.get(YjsDatabaseKey.groups);
            const columnIndex = columns.toArray().findIndex((col) => col.id === optionId);

            if (columnIndex !== -1) {
              columns.delete(columnIndex);
            }
          }

          const filters = view?.get(YjsDatabaseKey.filters);
          const filter = filters?.toArray().find((filter) => filter.get(YjsDatabaseKey.field_id) === fieldId);

          if (filter) {
            const content = filter?.get(YjsDatabaseKey.content);
            const filterOptionIds = content?.split(',')?.filter((item) => item.trim() !== '') ?? [];

            if (filterOptionIds.includes(optionId)) {
              const newContent = filterOptionIds.filter((id) => id !== optionId).join(',');

              filter.set(YjsDatabaseKey.content, newContent);
            }
          }
        },
        'deleteSelectOptionFromGroup'
      );
    },
    [database, fieldId, sharedRoot]
  );
}

export function useUpdateSelectOption(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (optionId: string, option: SelectOption) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            const fieldType = Number(field.get(YjsDatabaseKey.type));

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            let typeOption = typeOptionMap.get(String(fieldType));

            if (!typeOption) {
              typeOption = new Y.Map() as YMapFieldTypeOption;

              typeOption.set(
                YjsDatabaseKey.content,
                JSON.stringify({
                  disable_color: false,
                  options: [],
                })
              );

              typeOptionMap.set(String(fieldType), typeOption);
            }

            const content = typeOption.get(YjsDatabaseKey.content);

            if (!content) {
              throw new Error(`Content not found`);
            }

            const options = JSON.parse(content) as SelectTypeOption;

            const newOptions = options.options.map((opt) => {
              if (opt.id === optionId) {
                return option;
              }

              return opt;
            });

            typeOption.set(
              YjsDatabaseKey.content,
              JSON.stringify({
                ...options,
                options: newOptions,
              })
            );
          },
        ],
        'updateSelectOption'
      );
    },
    [database, fieldId, sharedRoot]
  );
}

export function useUpdateDateTimeFieldFormat(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    ({
      dateFormat,
      timeFormat,
      includeTime,
    }: {
      dateFormat?: DateFormat;
      timeFormat?: TimeFormat;
      includeTime?: boolean;
    }) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            const fieldType = Number(field.get(YjsDatabaseKey.type));

            let typeOption = typeOptionMap.get(String(fieldType));

            if (!typeOption) {
              typeOption = new Y.Map() as YMapFieldTypeOption;
              typeOptionMap.set(String(FieldType.DateTime), typeOption);
            }

            if (dateFormat !== undefined) {
              typeOption.set(YjsDatabaseKey.date_format, dateFormat);
            }

            if (timeFormat !== undefined) {
              typeOption.set(YjsDatabaseKey.time_format, timeFormat);
            }

            if (includeTime !== undefined) {
              typeOption.set(YjsDatabaseKey.include_time, includeTime);
            }
          },
        ],
        'updateDateTimeFieldFormat'
      );
    },
    [database, fieldId, sharedRoot]
  );
}

export function useUpdateRelationDatabaseId(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();
  const clearCells = useClearCellsWithFieldDispatch();

  return useCallback(
    (databaseId: string) => {
      // Check if the relation database id is dirty
      let isDirty = false;

      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            const fieldType = Number(field.get(YjsDatabaseKey.type));

            let typeOption = typeOptionMap.get(String(fieldType));

            if (!typeOption) {
              typeOption = new Y.Map() as YMapFieldTypeOption;
              typeOptionMap.set(String(fieldType), typeOption);
            }

            // Check if the relation database id is dirty
            if (typeOption.get(YjsDatabaseKey.database_id) !== databaseId) {
              isDirty = true;
            }

            typeOption.set(YjsDatabaseKey.database_id, databaseId);

            field.set(YjsDatabaseKey.last_modified, String(dayjs().unix()));
          },
        ],
        'updateRelationDatabaseId'
      );

      // Clear cells when the relation database id is changed
      if (isDirty) {
        clearCells(fieldId);
      }
    },
    [database, fieldId, sharedRoot, clearCells]
  );
}

export function useAddSort() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (fieldId: string) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            let sorts = view.get(YjsDatabaseKey.sorts);

            if (!sorts) {
              sorts = new Y.Array() as YDatabaseSorts;
              view.set(YjsDatabaseKey.sorts, sorts);
            }

            const isExist = sorts.toArray().some((sort) => {
              const sortFieldId = sort.get(YjsDatabaseKey.field_id);

              if (sortFieldId === fieldId) {
                return true;
              }

              return false;
            });

            if (isExist) {
              return;
            }

            const sort = new Y.Map() as YDatabaseSort;
            const id = `${nanoid(6)}`;

            sort.set(YjsDatabaseKey.id, id);
            sort.set(YjsDatabaseKey.field_id, fieldId);
            sort.set(YjsDatabaseKey.condition, SortCondition.Ascending);

            sorts.push([sort]);
          },
        ],
        'addSort'
      );
    },
    [view, sharedRoot]
  );
}

export function useRemoveSort() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (sortId: string) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const sorts = view.get(YjsDatabaseKey.sorts);

            if (!sorts) {
              return;
            }

            const index = sorts.toArray().findIndex((sort) => sort.get(YjsDatabaseKey.id) === sortId);

            if (index === -1) {
              return;
            }

            sorts.delete(index);
          },
        ],
        'removeSort'
      );
    },
    [view, sharedRoot]
  );
}

export function useUpdateSort() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    ({ sortId, fieldId, condition }: { sortId: string; fieldId?: string; condition?: SortCondition }) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const sorts = view.get(YjsDatabaseKey.sorts);

            if (!sorts) {
              return;
            }

            const sort = sorts.toArray().find((sort) => sort.get(YjsDatabaseKey.id) === sortId);

            if (!sort) {
              return;
            }

            if (fieldId) {
              sort.set(YjsDatabaseKey.field_id, fieldId);
            }

            if (condition !== undefined) {
              sort.set(YjsDatabaseKey.condition, condition);
            }
          },
        ],
        'updateSort'
      );
    },
    [view, sharedRoot]
  );
}

export function useReorderSorts() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (sortId: string, beforeId?: string) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const sorts = view.get(YjsDatabaseKey.sorts);

            if (!sorts) {
              return;
            }

            const sortArray = sorts.toJSON() as {
              id: string;
            }[];

            const sourceIndex = sortArray.findIndex((sort) => sort.id === sortId);
            const targetIndex = beforeId !== undefined ? sortArray.findIndex((sort) => sort.id === beforeId) + 1 : 0;

            const sort = sorts.get(sourceIndex);

            const newSort = new Y.Map() as YDatabaseSort;

            sort.forEach((value, key) => {
              let newValue = value;

              // Because rust uses bigint for enum or some other values, so we need to convert it to string
              // Yjs cannot set bigint value directly
              if (typeof value === 'bigint') {
                newValue = value.toString();
              }

              newSort.set(key, newValue);
            });

            sorts.delete(sourceIndex);

            let adjustedTargetIndex = targetIndex;

            if (targetIndex > sourceIndex) {
              adjustedTargetIndex -= 1;
            }

            sorts.insert(adjustedTargetIndex, [newSort]);
          },
        ],
        'reorderSort'
      );
    },
    [view, sharedRoot]
  );
}

export function useAddFilter() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();
  const fields = useDatabaseFields();

  return useCallback(
    (fieldId: string) => {
      if (!view) return;
      const id = `${nanoid(6)}`;

      executeOperations(
        sharedRoot,
        [
          () => {
            const field = fields.get(fieldId);
            const fieldType = Number(field.get(YjsDatabaseKey.type));
            let filters = view.get(YjsDatabaseKey.filters);

            if (!filters) {
              filters = new Y.Array() as YDatabaseFilters;
              view.set(YjsDatabaseKey.filters, filters);
            }

            const filter = new Y.Map() as YDatabaseFilter;

            filter.set(YjsDatabaseKey.id, id);
            filter.set(YjsDatabaseKey.field_id, fieldId);
            const conditionData = getDefaultFilterCondition(fieldType);

            if (!conditionData) return;

            filter.set(YjsDatabaseKey.condition, conditionData.condition);
            if (conditionData.content !== undefined) {
              filter.set(YjsDatabaseKey.content, conditionData.content);
            }

            filter.set(YjsDatabaseKey.type, fieldType);
            filter.set(YjsDatabaseKey.filter_type, FilterType.Data);

            filters.push([filter]);
          },
        ],
        'addFilter'
      );

      return id;
    },
    [view, sharedRoot, fields]
  );
}

export function useRemoveFilter() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (filterId: string) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const filters = view.get(YjsDatabaseKey.filters);

            if (!filters) {
              return;
            }

            const index = filters.toArray().findIndex((filter) => filter.get(YjsDatabaseKey.id) === filterId);

            if (index === -1) {
              return;
            }

            filters.delete(index);
          },
        ],
        'removeFilter'
      );
    },
    [view, sharedRoot]
  );
}

export function useUpdateFilter() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    ({
      filterId,
      fieldId,
      condition,
      content,
    }: {
      filterId: string;
      fieldId?: string;
      condition?: number;
      content?: string;
    }) => {
      if (!view) return;
      executeOperations(
        sharedRoot,
        [
          () => {
            const filters = view.get(YjsDatabaseKey.filters);

            if (!filters) {
              return;
            }

            const filter = filters.toArray().find((filter) => filter.get(YjsDatabaseKey.id) === filterId);

            if (!filter) {
              return;
            }

            if (fieldId) {
              filter.set(YjsDatabaseKey.field_id, fieldId);
            }

            if (condition !== undefined) {
              filter.set(YjsDatabaseKey.condition, condition);
            }

            if (content !== undefined) {
              filter.set(YjsDatabaseKey.content, content);
            }
          },
        ],
        'updateFilter'
      );
    },
    [view, sharedRoot]
  );
}

export function useUpdateFileMediaTypeOption(fieldId: string) {
  const database = useDatabase();
  const sharedRoot = useSharedRoot();

  return useCallback(
    ({ hideFileNames }: { hideFileNames: boolean }) => {
      executeOperations(
        sharedRoot,
        [
          () => {
            const field = database.get(YjsDatabaseKey.fields)?.get(fieldId);

            if (!field) {
              throw new Error(`Field not found`);
            }

            let typeOptionMap = field?.get(YjsDatabaseKey.type_option);

            if (!typeOptionMap) {
              typeOptionMap = new Y.Map() as YDatabaseFieldTypeOption;

              field.set(YjsDatabaseKey.type_option, typeOptionMap);
            }

            const typeOption = typeOptionMap.get(String(FieldType.FileMedia));

            if (!typeOption) {
              const newTypeOption = new Y.Map() as YMapFieldTypeOption;

              newTypeOption.set(
                YjsDatabaseKey.content,
                JSON.stringify({
                  hide_file_names: hideFileNames,
                })
              );
              typeOptionMap.set(String(FieldType.FileMedia), newTypeOption);
            } else {
              console.log('Updating file media type option', typeOption.toJSON());
              typeOption.set(
                YjsDatabaseKey.content,
                JSON.stringify({
                  hide_file_names: hideFileNames,
                })
              );
            }
          },
        ],
        'updateFileMediaType'
      );
    },
    [database, fieldId, sharedRoot]
  );
}
