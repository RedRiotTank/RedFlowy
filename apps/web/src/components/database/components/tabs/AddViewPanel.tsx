import { useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { DatabaseViewLayout } from '@/application/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ViewLayoutPicker from '@/components/database/components/tabs/ViewLayoutPicker';

export interface AddViewSourceOption {
  viewId: string;
  name: string;
  layout: DatabaseViewLayout;
}

export interface AddViewSubmitPayload {
  layout: DatabaseViewLayout;
  name?: string;
  sourceViewId?: string;
  copyConfig: boolean;
}

export function AddViewPanel({
  views,
  onSubmit,
  onCancel,
  loading,
  initialLayout = DatabaseViewLayout.Grid,
}: {
  views: AddViewSourceOption[];
  onSubmit: (payload: AddViewSubmitPayload) => void | Promise<void>;
  onCancel?: () => void;
  loading?: boolean;
  initialLayout?: DatabaseViewLayout;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const sourceId = useId();
  const [layout, setLayout] = useState<DatabaseViewLayout>(initialLayout);
  const [name, setName] = useState('');
  const [sourceViewId, setSourceViewId] = useState('');

  const layoutLabels = useMemo<Record<DatabaseViewLayout, string>>(
    () => ({
      [DatabaseViewLayout.Grid]: t('grid.settings.viewLayouts.table'),
      [DatabaseViewLayout.Board]: t('grid.settings.viewLayouts.board'),
      [DatabaseViewLayout.Calendar]: t('grid.settings.viewLayouts.calendar'),
      [DatabaseViewLayout.List]: t('grid.settings.viewLayouts.list'),
      [DatabaseViewLayout.Gallery]: t('grid.settings.viewLayouts.gallery'),
      [DatabaseViewLayout.Timeline]: t('grid.settings.viewLayouts.timeline'),
    }),
    [t]
  );

  const handleSourceChange = (value: string) => {
    setSourceViewId(value);

    if (!value) return;

    const source = views.find((view) => view.viewId === value);

    if (source) {
      setLayout(source.layout);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const trimmedName = name.trim();

    void onSubmit({
      layout,
      name: trimmedName || undefined,
      sourceViewId: sourceViewId || undefined,
      copyConfig: Boolean(sourceViewId),
    });
  };

  return (
    <form
      className='flex w-[340px] max-w-[calc(100vw-32px)] flex-col gap-3'
      onSubmit={handleSubmit}
      data-testid='add-view-panel'
    >
      <div className='flex flex-col gap-1.5'>
        <label htmlFor={inputId} className='text-xs font-medium text-text-secondary'>
          {t('grid.settings.viewName')}
        </label>
        <Input
          id={inputId}
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={`${t('grid.settings.viewNamePlaceholder')} (${layoutLabels[layout]})`}
          data-testid='add-view-name-input'
        />
      </div>

      <div className='flex flex-col gap-1.5'>
        <span className='text-xs font-medium text-text-secondary'>
          {t('grid.settings.layout')}
        </span>
        <ViewLayoutPicker value={layout} onChange={setLayout} />
      </div>

      <div className='flex flex-col gap-1.5'>
        <label htmlFor={sourceId} className='text-xs font-medium text-text-secondary'>
          {t('grid.settings.copySettingsFrom')}
        </label>
        <select
          id={sourceId}
          value={sourceViewId}
          onChange={(event) => handleSourceChange(event.target.value)}
          data-testid='add-view-source-select'
          className='h-8 w-full rounded-300 border border-border-primary bg-fill-content px-2 text-sm text-text-primary outline-none hover:border-border-primary-hover focus:border-border-theme-thick'
        >
          <option value=''>{t('grid.settings.blankView')}</option>
          {views.map((view) => (
            <option key={view.viewId} value={view.viewId}>
              {view.name || layoutLabels[view.layout]}
            </option>
          ))}
        </select>
      </div>

      <div className='flex items-center justify-between gap-2 pt-1'>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={loading}
          onClick={onCancel}
        >
          {t('button.cancel')}
        </Button>
        <Button
          type='submit'
          size='sm'
          loading={loading}
          data-testid='add-view-submit'
        >
          {t('grid.settings.createViewAction')}
        </Button>
      </div>
    </form>
  );
}

export default AddViewPanel;
