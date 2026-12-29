import { useCallback, useEffect, useState } from 'react';
import * as Y from 'yjs';

import { useDatabaseView, useSharedRoot } from '@/application/database-yjs/context';
import { executeOperations } from '@/application/slate-yjs/utils/yjs';
import { YDatabaseLayoutSettings, YjsDatabaseKey } from '@/application/types';

export const ROW_LAYOUT_SETTINGS_KEY = 'row_layout';

export type RowPropertyDisplayMode = 'always' | 'hide_when_empty' | 'collapsed';
export type RowSectionDisplayMode = 'expanded' | 'minimized' | 'hidden';

export interface RowLayoutSettings {
  properties?: Record<string, RowPropertyDisplayMode>;
  relations?: RowSectionDisplayMode;
  discussions?: RowSectionDisplayMode;
}

export const DEFAULT_ROW_LAYOUT_SETTINGS: Required<Pick<RowLayoutSettings, 'relations' | 'discussions'>> = {
  relations: 'expanded',
  discussions: 'minimized',
};

const PROPERTY_MODES: RowPropertyDisplayMode[] = ['always', 'hide_when_empty', 'collapsed'];
const SECTION_MODES: RowSectionDisplayMode[] = ['expanded', 'minimized', 'hidden'];

function normalizePropertyMode(value: unknown): RowPropertyDisplayMode | undefined {
  return PROPERTY_MODES.includes(value as RowPropertyDisplayMode)
    ? (value as RowPropertyDisplayMode)
    : undefined;
}

function normalizeSectionMode(value: unknown): RowSectionDisplayMode | undefined {
  return SECTION_MODES.includes(value as RowSectionDisplayMode)
    ? (value as RowSectionDisplayMode)
    : undefined;
}

export function parseRowLayoutSettings(raw: unknown): RowLayoutSettings {
  if (raw === undefined || raw === null || raw === '') return {};

  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const value = parsed as Record<string, unknown>;
    const settings: RowLayoutSettings = {};

    if (value.properties && typeof value.properties === 'object' && !Array.isArray(value.properties)) {
      const properties: Record<string, RowPropertyDisplayMode> = {};

      Object.entries(value.properties as Record<string, unknown>).forEach(([fieldId, mode]) => {
        const normalized = normalizePropertyMode(mode);

        if (normalized) properties[fieldId] = normalized;
      });
      if (Object.keys(properties).length > 0) settings.properties = properties;
    }

    const relations = normalizeSectionMode(value.relations);

    if (relations) settings.relations = relations;
    const discussions = normalizeSectionMode(value.discussions);

    if (discussions) settings.discussions = discussions;

    return settings;
  } catch {
    return {};
  }
}

export function useRowLayoutSettings(): RowLayoutSettings {
  const view = useDatabaseView();
  const [settings, setSettings] = useState<RowLayoutSettings>({});

  useEffect(() => {
    if (!view) {
      setSettings({});
      return;
    }

    const read = () => {
      const layoutSettings = view.get(YjsDatabaseKey.layout_settings) as Y.Map<unknown> | undefined;

      setSettings(parseRowLayoutSettings(layoutSettings?.get(ROW_LAYOUT_SETTINGS_KEY)));
    };

    read();
    view.observeDeep(read);
    return () => view.unobserveDeep(read);
  }, [view]);

  return settings;
}

export function useUpdateRowLayoutSettingsDispatch() {
  const view = useDatabaseView();
  const sharedRoot = useSharedRoot();

  return useCallback(
    (settings: RowLayoutSettings) => {
      if (!view) return;

      executeOperations(
        sharedRoot,
        [
          () => {
            let layoutSettings = view.get(YjsDatabaseKey.layout_settings) as Y.Map<unknown> | undefined;

            if (!layoutSettings) {
              layoutSettings = new Y.Map() as YDatabaseLayoutSettings;
              view.set(YjsDatabaseKey.layout_settings, layoutSettings);
            }

            layoutSettings.set(ROW_LAYOUT_SETTINGS_KEY, JSON.stringify(settings));
          },
        ],
        'updateRowLayoutSettings'
      );
    },
    [sharedRoot, view]
  );
}
