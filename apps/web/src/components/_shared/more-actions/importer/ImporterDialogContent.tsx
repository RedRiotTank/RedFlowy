import { AFConfigContext } from '@/components/main/app.hooks';
import FileDropzone from '@/components/_shared/file-dropzone/FileDropzone';
import { notify } from '@/components/_shared/notify';
import { TabPanel, ViewTab, ViewTabs } from '@/components/_shared/tabs/ViewTabs';

import { ReactComponent as NotionIcon } from '@/assets/icons/notion.svg';
import { NotionApiPreview } from '@/application/services/services.type';
import LinearProgress from '@mui/material/LinearProgress';
import React, { useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';

function ImporterDialogContent({ source, onSuccess }: { source?: string; onSuccess: () => void }) {
  const { t } = useTranslation();
  const service = useContext(AFConfigContext)?.service;
  const [value, setValue] = React.useState<string>(source === 'notion-api' ? 'notion-api' : source || 'notion');
  const [progress, setProgress] = React.useState<number>(0);
  const [isError, setIsError] = React.useState<boolean>(false);

  const [token, setToken] = React.useState('');
  const [clientId, setClientId] = React.useState('');
  const [root, setRoot] = React.useState('');
  const [preview, setPreview] = React.useState<NotionApiPreview | null>(null);
  const [previewing, setPreviewing] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [apiError, setApiError] = React.useState<string | null>(null);

  const handleUpload = useCallback(
    async (file: File) => {
      setIsError(false);
      if (!service) return;
      try {
        await service.importFile(file, setProgress);
        onSuccess();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (e: any) {
        notify.error(e.message);
        setIsError(true);
      }
    },
    [onSuccess, service]
  );

  const cleanPayload = useCallback(() => {
    return {
      token: token.trim(),
      client_id: clientId.trim() || undefined,
      root: root.trim(),
    };
  }, [clientId, root, token]);

  const handlePreview = useCallback(async () => {
    setApiError(null);
    setPreview(null);
    if (!service) return;
    const payload = cleanPayload();

    if (!payload.token || !payload.root) {
      setApiError(t('web.notionCredentialsRequired'));
      return;
    }
    setPreviewing(true);
    try {
      const result = await service.previewNotionApi(payload);

      setPreview(result);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      const message = e?.message || e?.data?.message || 'Failed to preview Notion workspace';

      setApiError(message);
      notify.error(message);
    } finally {
      setPreviewing(false);
    }
  }, [cleanPayload, service, t]);

  const handleNotionImport = useCallback(async () => {
    setApiError(null);
    if (!service) return;
    const payload = cleanPayload();

    if (!payload.token || !payload.root) {
      setApiError(t('web.notionCredentialsRequired'));
      return;
    }
    setImporting(true);
    try {
      await service.importNotionApi(payload);

      setToken('');
      setClientId('');
      notify.success(t('web.notionImportStarted'));
      onSuccess();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      const message = e?.message || e?.data?.message || 'Failed to import Notion workspace';

      setApiError(message);
      notify.error(message);
    } finally {
      setImporting(false);
    }
  }, [cleanPayload, onSuccess, service, t]);

  const previewEntries = React.useMemo(() => {
    if (!preview) return [];

    return Object.entries(preview.view_types || {}).filter(([, count]) => count > 0);
  }, [preview]);

  return (
    <div className={'flex flex-col gap-8'}>
      <ViewTabs
        className={'border-b border-border-primary'}
        onChange={(_e, newValue) => setValue(newValue)}
        value={value}
      >
        <ViewTab
          className={'flex flex-row items-center justify-center gap-1.5'}
          value={'notion'}
          label={t('web.notionZipTab')}
          icon={<NotionIcon className={'mb-0 h-4 w-4'} />}
        />
        <ViewTab
          className={'flex flex-row items-center justify-center gap-1.5'}
          value={'notion-api'}
          label={t('web.importNotionApi')}
          icon={<NotionIcon className={'mb-0 h-4 w-4'} />}
        />
      </ViewTabs>
      <div className={'p-2 pb-0'}>
        <TabPanel
          className={'flex min-w-[480px] max-w-full flex-col gap-2 overflow-hidden max-sm:w-full max-sm:min-w-[80vw]'}
          index={'notion'}
          value={value}
        >
          <FileDropzone
            accept={'.zip,application/zip,application/x-zip,application/x-zip-compressed'}
            multiple={false}
            onChange={(files) => {
              if (!files.length) return;
              void handleUpload(files[0]);
            }}
            disabled={!isError && progress < 1 && progress > 0}
            placeholder={t('web.dropNotionFile')}
          />
          {progress > 0 && (
            <LinearProgress
              variant='determinate'
              color={isError ? 'error' : progress === 1 ? 'success' : 'primary'}
              value={progress * 100}
            />
          )}
        </TabPanel>

        <TabPanel
          className={'flex min-w-[480px] max-w-full flex-col gap-3 max-sm:w-full max-sm:min-w-[80vw]'}
          index={'notion-api'}
          value={value}
        >
          <p className={'text-sm text-text-secondary'}>{t('web.notionApiDescription')}</p>
          <div className={'flex flex-col gap-1.5'}>
            <label htmlFor={'notion-api-token'} className={'text-xs font-medium text-text-secondary'}>
              {t('web.notionToken')}
            </label>
            <input
              id={'notion-api-token'}
              data-testid={'notion-api-token'}
              type={'password'}
              autoComplete={'off'}
              spellCheck={false}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder={t('web.notionTokenPlaceholder')}
              className={
                'h-9 w-full rounded-300 border border-border-primary bg-fill-content px-3 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-border-theme-thick'
              }
            />
          </div>
          <div className={'flex flex-col gap-1.5'}>
            <label htmlFor={'notion-api-root'} className={'text-xs font-medium text-text-secondary'}>
              {t('web.notionRoot')}
            </label>
            <input
              id={'notion-api-root'}
              data-testid={'notion-api-root'}
              type={'text'}
              autoComplete={'off'}
              spellCheck={false}
              value={root}
              onChange={(event) => setRoot(event.target.value)}
              placeholder={t('web.notionRootPlaceholder')}
              className={
                'h-9 w-full rounded-300 border border-border-primary bg-fill-content px-3 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-border-theme-thick'
              }
            />
          </div>
          <div className={'flex flex-col gap-1.5'}>
            <label htmlFor={'notion-api-client-id'} className={'text-xs font-medium text-text-secondary'}>
              {t('web.notionClientId')}
            </label>
            <input
              id={'notion-api-client-id'}
              data-testid={'notion-api-client-id'}
              type={'text'}
              autoComplete={'off'}
              spellCheck={false}
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              placeholder={t('web.notionClientIdPlaceholder')}
              className={
                'h-9 w-full rounded-300 border border-border-primary bg-fill-content px-3 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-border-theme-thick'
              }
            />
          </div>

          {apiError && (
            <div
              data-testid={'notion-api-error'}
              className={'rounded-300 border border-function-error/40 bg-function-error/10 px-3 py-2 text-xs text-function-error'}
            >
              {apiError}
            </div>
          )}

          {preview && (
            <div
              data-testid={'notion-api-preview-result'}
              className={'rounded-300 border border-border-primary bg-fill-content-hover/50 px-3 py-2.5 text-sm text-text-primary'}
            >
              <div className={'font-medium'}>{preview.root_title}</div>
              <div className={'mt-1 text-xs text-text-secondary'}>
                {t('web.notionPreviewSummary', {
                  pages: preview.pages,
                  databases: preview.databases,
                  views: preview.views,
                })}
              </div>
              {previewEntries.length > 0 && (
                <div className={'mt-2 flex flex-wrap gap-1.5'}>
                  {previewEntries.map(([layout, count]) => (
                    <span
                      key={layout}
                      className={'rounded-full bg-background-primary px-2 py-0.5 text-[11px] text-text-secondary'}
                    >
                      {layout}: {count}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {!preview && !apiError && (
            <p className={'text-xs text-text-tertiary'}>{t('web.notionPreviewHint')}</p>
          )}

          {importing && (
            <div className={'flex flex-col gap-1.5'}>
              <div className={'text-xs text-text-secondary'}>{t('web.notionImporting')}</div>
              <LinearProgress color={'primary'} />
            </div>
          )}

          <div className={'flex items-center justify-end gap-2 pt-1'}>
            <button
              type={'button'}
              data-testid={'notion-api-preview-button'}
              disabled={previewing || importing}
              onClick={() => void handlePreview()}
              className={
                'inline-flex h-8 items-center justify-center rounded-300 border border-border-primary bg-background-primary px-3 text-sm font-medium text-text-primary transition-colors hover:bg-fill-content-hover disabled:cursor-not-allowed disabled:opacity-50'
              }
            >
              {previewing ? t('web.notionPreviewing') : t('web.notionPreview')}
            </button>
            <button
              type={'button'}
              data-testid={'notion-api-import-button'}
              disabled={previewing || importing}
              onClick={() => void handleNotionImport()}
              className={
                'inline-flex h-8 items-center justify-center rounded-300 bg-fill-theme-thick px-3 text-sm font-medium text-text-on-fill transition-colors hover:bg-fill-theme-thick-hover disabled:cursor-not-allowed disabled:opacity-50'
              }
            >
              {t('web.notionImportAction')}
            </button>
          </div>
        </TabPanel>
      </div>
    </div>
  );
}

export default ImporterDialogContent;
