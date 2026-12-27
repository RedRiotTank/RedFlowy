import { useCallback, useEffect, useState } from 'react';
import * as Y from 'yjs';

import { useDatabaseView, useSharedRoot } from '@/application/database-yjs/context';
import { YDatabaseLayoutSettings, YjsDatabaseKey } from '@/application/types';
import { executeOperations } from '@/application/slate-yjs/utils/yjs';

export const ROW_TEMPLATES_LAYOUT_KEY = 'row_templates';

export interface RowTemplate {
  id: string;
  name: string;
  title?: string;
  cellsData: Record<string, string>;
}

export function parseRowTemplates(raw: unknown): RowTemplate[] {
  if (raw === undefined || raw === null || raw === '') return [];

  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;

    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item) => item && typeof item === 'object')
      .map((item, index) => {
        const value = item as Record<string, unknown>;
        const cellsDataRaw = value.cellsData && typeof value.cellsData === 'object' ? value.cellsData : {};
        const cellsData: Record<string, string> = {};

        Object.entries(cellsDataRaw as Record<string, unknown>).forEach(([fieldId, cellValue]) => {
          if (typeof cellValue === 'string') {
            cellsData[fieldId] = cellValue;
          } else if (typeof cellValue === 'number' || typeof cellValue === 'boolean') {
            cellsData[fieldId] = String(cellValue);
          }
        });

        return {
          id: typeof value.id === 'string' && value.id ? value.id : `row-template-${index}`,
          name: typeof value.name === 'string' ? value.name : 'Untitled template',
          title: typeof value.title === 'string' ? value.title : undefined,
          cellsData,
        } satisfies RowTemplate;
      });
  } catch {
    return [];
  }
}

export function useRowTemplates(): RowTemplate[] {
  const view = useDatabaseView();
  const [templates, setTemplates] = useState<RowTemplate[]>([]);

  useEffect(() => {
    if (!view) {
      setTemplates([]);
      return;
    }

    const read = () => {
      const layoutSettings = view.get(YjsDatabaseKey.layout_settings);

      setTemplates(
        parseRowTemplates(
          (layoutSettings as unknown as Y.Map<unknown> | undefined)?.get(ROW_TEMPLATES_LAYOUT_KEY)
        )
      );
    };

    read();
    view.observeDeep(read);
    return () => view.unobserveDeep(read);
  }, [view]);

  return templates;
}

export function useUpdateRowTemplatesDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (templates: RowTemplate[]) => {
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

            layoutSettings.set(ROW_TEMPLATES_LAYOUT_KEY, JSON.stringify(templates));
          },
        ],
        'updateRowTemplates'
      );
    },
    [sharedRoot, view]
  );
}
