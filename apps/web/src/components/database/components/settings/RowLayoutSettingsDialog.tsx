import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  FieldVisibility,
  useDatabaseView,
  usePrimaryFieldId,
  usePropertiesSelector,
  useRowLayoutSettings,
  useUpdateRowLayoutSettingsDispatch,
} from '@/application/database-yjs';
import type {
  RowLayoutSettings,
  RowPropertyDisplayMode,
  RowSectionDisplayMode,
} from '@/application/database-yjs';
import { YjsDatabaseKey } from '@/application/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type RowLayoutLabelKey =
  | 'grid.settings.rowLayout.propertyAlways'
  | 'grid.settings.rowLayout.propertyHideWhenEmpty'
  | 'grid.settings.rowLayout.propertyCollapsed'
  | 'grid.settings.rowLayout.sectionExpanded'
  | 'grid.settings.rowLayout.sectionMinimized'
  | 'grid.settings.rowLayout.sectionHidden';

const PROPERTY_MODE_OPTIONS: { value: RowPropertyDisplayMode; labelKey: RowLayoutLabelKey }[] = [
  { value: 'always', labelKey: 'grid.settings.rowLayout.propertyAlways' },
  { value: 'hide_when_empty', labelKey: 'grid.settings.rowLayout.propertyHideWhenEmpty' },
  { value: 'collapsed', labelKey: 'grid.settings.rowLayout.propertyCollapsed' },
];

const SECTION_MODE_OPTIONS: { value: RowSectionDisplayMode; labelKey: RowLayoutLabelKey }[] = [
  { value: 'expanded', labelKey: 'grid.settings.rowLayout.sectionExpanded' },
  { value: 'minimized', labelKey: 'grid.settings.rowLayout.sectionMinimized' },
  { value: 'hidden', labelKey: 'grid.settings.rowLayout.sectionHidden' },
];

function RowLayoutSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const view = useDatabaseView();
  const savedSettings = useRowLayoutSettings();
  const updateSettings = useUpdateRowLayoutSettingsDispatch();
  const { properties } = usePropertiesSelector(false);
  const primaryFieldId = usePrimaryFieldId();
  const [settings, setSettings] = useState<RowLayoutSettings>(savedSettings);

  useEffect(() => {
    if (open) setSettings(savedSettings);
  }, [open, savedSettings]);

  const propertyOptions = useMemo(() => {
    return properties
      .filter((property) => property.id !== primaryFieldId && property.type !== FieldType.Relation)
      .map((property) => {
        const fieldSetting = view?.get(YjsDatabaseKey.field_settings)?.get(property.id);
        const visibility = fieldSetting?.has(YjsDatabaseKey.visibility)
          ? (Number(fieldSetting.get(YjsDatabaseKey.visibility)) as FieldVisibility)
          : FieldVisibility.AlwaysShown;
        const fallbackMode: RowPropertyDisplayMode =
          visibility === FieldVisibility.AlwaysHidden
            ? 'collapsed'
            : visibility === FieldVisibility.HideWhenEmpty
              ? 'hide_when_empty'
              : 'always';

        return {
          ...property,
          mode: settings.properties?.[property.id] || fallbackMode,
        };
      });
  }, [primaryFieldId, properties, settings.properties, view]);

  const setPropertyMode = (fieldId: string, mode: RowPropertyDisplayMode) => {
    setSettings((prev) => ({
      ...prev,
      properties: { ...(prev.properties || {}), [fieldId]: mode },
    }));
  };

  const setSectionMode = (key: 'relations' | 'discussions', mode: RowSectionDisplayMode) => {
    setSettings((prev) => ({ ...prev, [key]: mode }));
  };

  const handleSave = () => {
    updateSettings({
      properties: settings.properties,
      relations: settings.relations || 'expanded',
      discussions: settings.discussions || 'minimized',
    });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(status) => { if (!status) onClose(); }}>
      <DialogContent data-testid='row-layout-settings-dialog' className='max-w-[560px]'>
        <DialogHeader>
          <DialogTitle>{t('grid.settings.rowLayout.title')}</DialogTitle>
        </DialogHeader>
        <div className='flex max-h-[60vh] flex-col gap-4 overflow-y-auto py-2 pr-1'>
          <div className='flex flex-col gap-2'>
            <span className='text-sm font-medium text-text-primary'>{t('grid.rowPage.discussions')}</span>
            <select
              data-testid='row-layout-discussions-mode'
              value={settings.discussions || 'minimized'}
              onChange={(event) => setSectionMode('discussions', event.target.value as RowSectionDisplayMode)}
              className='h-9 rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none'
            >
              {SECTION_MODE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
          </div>

          <div className='flex flex-col gap-2'>
            <span className='text-sm font-medium text-text-primary'>{t('grid.rowPage.relations')}</span>
            <select
              data-testid='row-layout-relations-mode'
              value={settings.relations || 'expanded'}
              onChange={(event) => setSectionMode('relations', event.target.value as RowSectionDisplayMode)}
              className='h-9 rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none'
            >
              {SECTION_MODE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
          </div>

          <div className='flex flex-col gap-2'>
            <span className='text-sm font-medium text-text-primary'>{t('grid.rowPage.properties')}</span>
            <span className='text-xs text-text-secondary'>
              {t('grid.settings.rowLayout.propertiesHint')}
            </span>
            <div className='flex flex-col divide-y divide-border-primary rounded-300 border border-border-primary'>
              {propertyOptions.map((property) => (
                <div
                  key={property.id}
                  data-testid={`row-layout-property-${property.id}`}
                  className='flex items-center justify-between gap-3 px-2 py-1.5'
                >
                  <span className='min-w-0 truncate text-sm text-text-primary'>{property.name || t('untitled')}</span>
                  <select
                    value={property.mode}
                    onChange={(event) =>
                      setPropertyMode(property.id, event.target.value as RowPropertyDisplayMode)
                    }
                    className='h-8 w-[190px] shrink-0 rounded-300 border border-border-primary bg-background-primary px-1.5 text-xs text-text-primary outline-none'
                  >
                    {PROPERTY_MODE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {t(option.labelKey)}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={onClose}>{t('button.cancel')}</Button>
          <Button data-testid='row-layout-settings-save' onClick={handleSave}>{t('button.save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default RowLayoutSettingsDialog;
