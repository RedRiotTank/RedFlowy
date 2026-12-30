import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { useTranslation } from 'react-i18next';

import {
  FieldType,
  useCellSelector,
  useDatabaseView,
  useFieldSelector,
  usePropertiesSelector,
  useReadOnly,
  useRowLayoutSettings,
} from '@/application/database-yjs';
import type { RowSectionDisplayMode } from '@/application/database-yjs';
import { RelationCell, RelationCellData } from '@/application/database-yjs/cell.type';
import {
  useUpdateCellDispatch,
  useUpdatePropertyIconDispatch,
  useUpdatePropertyNameDispatch,
} from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout, YjsDatabaseKey } from '@/application/types';
import { ReactComponent as CalendarIcon } from '@/assets/icons/calendar.svg';
import { ReactComponent as CheckCircleIcon } from '@/assets/icons/check_circle.svg';
import { ReactComponent as ChecklistIcon } from '@/assets/icons/checklist.svg';
import { ReactComponent as DeleteIcon } from '@/assets/icons/delete.svg';
import { ReactComponent as DocIcon } from '@/assets/icons/doc.svg';
import { ReactComponent as EditIcon } from '@/assets/icons/edit.svg';
import { ReactComponent as GroupIcon } from '@/assets/icons/group.svg';
import { ReactComponent as HashtagIcon } from '@/assets/icons/hashtag.svg';
import { ReactComponent as LayoutIcon } from '@/assets/icons/layout.svg';
import { ReactComponent as LinkIcon } from '@/assets/icons/link.svg';
import { ReactComponent as RelationIcon } from '@/assets/icons/relation.svg';
import { ReactComponent as SettingsIcon } from '@/assets/icons/settings.svg';
import { ReactComponent as StarIcon } from '@/assets/icons/star.svg';
import CustomIconPopover from '@/components/_shared/cutsom-icon/CustomIconPopover';
import {
  AppContextMenu,
  AppContextMenuEntry,
  AppContextMenuPosition,
} from '@/components/_shared/context-menu/AppContextMenu';
import NoDatabaseSelectedContent from '@/components/database/components/cell/relation/NoDatabaseSelectedContent';
import RelationCellMenuContent from '@/components/database/components/cell/relation/RelationCellMenuContent';
import RelationItems from '@/components/database/components/cell/relation/RelationItems';
import { FieldTypeIcon } from '@/components/database/components/field';
import FieldCustomIcon from '@/components/database/components/field/FieldCustomIcon';
import { useRelationData } from '@/components/database/components/property/relation/useRelationData';
import DeletePropertyConfirm from '@/components/database/components/property/DeletePropertyConfirm';
import RowLayoutSettingsDialog from '@/components/database/components/settings/RowLayoutSettingsDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

function relationSemanticToken(name: string): string | null {
  const lower = name.toLowerCase();

  if (lower.includes('bloques de notas')) return 'bloques';
  const tokens = lower.split(/[^a-z0-9]+/).filter(Boolean);
  const aliases: Record<string, string> = {
    tarea: 'tareas',
    tareas: 'tareas',
    task: 'tareas',
    tasks: 'tareas',
    subtask: 'tareas',
    nota: 'notas',
    notas: 'notas',
    note: 'notas',
    notes: 'notas',
    proyecto: 'proyectos',
    proyectos: 'proyectos',
    project: 'proyectos',
    projects: 'proyectos',
    referencia: 'referencias',
    referencias: 'referencias',
    reference: 'referencias',
    references: 'referencias',
    tema: 'temas',
    temas: 'temas',
    topic: 'temas',
    topics: 'temas',
    objetivo: 'objetivos',
    objetivos: 'objetivos',
    goal: 'objetivos',
    goals: 'objetivos',
    objective: 'objetivos',
    objectives: 'objetivos',
    area: 'areas',
    areas: 'areas',
    destacado: 'destacados',
    destacados: 'destacados',
    highlight: 'destacados',
    highlights: 'destacados',
    evento: 'eventos',
    eventos: 'eventos',
    event: 'eventos',
    events: 'eventos',
    meeting: 'eventos',
    meetings: 'eventos',
    bloque: 'bloques',
    bloques: 'bloques',
    block: 'bloques',
    blocks: 'bloques',
  };

  for (let i = tokens.length - 1; i >= 0; i--) {
    if (aliases[tokens[i]]) return aliases[tokens[i]];
  }
  return null;
}

function RelationDefaultIcon({ fieldName, className }: { fieldName: string; className?: string }) {
  const semantic = relationSemanticToken(fieldName);

  switch (semantic) {
    case 'notas':
    case 'bloques':
      return <DocIcon className={className} />;
    case 'tareas':
      return <ChecklistIcon className={className} />;
    case 'eventos':
      return <CalendarIcon className={className} />;
    case 'proyectos':
      return <LayoutIcon className={className} />;
    case 'objetivos':
      return <CheckCircleIcon className={className} />;
    case 'areas':
      return <GroupIcon className={className} />;
    case 'referencias':
      return <LinkIcon className={className} />;
    case 'destacados':
      return <StarIcon className={className} />;
    case 'temas':
      return <HashtagIcon className={className} />;
    default:
      return <RelationIcon className={className} />;
  }
}

function RenameRelationPropertyDialog({
  fieldId,
  open,
  onClose,
}: {
  fieldId: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { field } = useFieldSelector(fieldId);
  const updateName = useUpdatePropertyNameDispatch(fieldId);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open) setName(String(field?.get(YjsDatabaseKey.name) || ''));
  }, [field, open]);

  return (
    <Dialog open={open} onOpenChange={(status) => { if (!status) onClose(); }}>
      <DialogContent data-testid='relation-rename-dialog'>
        <DialogHeader>
          <DialogTitle>{t('grid.rowPage.renameProperty')}</DialogTitle>
        </DialogHeader>
        <Input
          autoFocus
          data-testid='relation-rename-input'
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && name.trim()) {
              updateName(name.trim());
              onClose();
            }
          }}
        />
        <DialogFooter>
          <Button variant='outline' onClick={onClose}>{t('button.cancel')}</Button>
          <Button
            data-testid='relation-rename-save'
            disabled={!name.trim()}
            onClick={() => {
              updateName(name.trim());
              onClose();
            }}
          >
            {t('button.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditRelationPropertyDialog({
  fieldId,
  open,
  onClose,
}: {
  fieldId: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { field } = useFieldSelector(fieldId);
  const updateName = useUpdatePropertyNameDispatch(fieldId);
  const updateIcon = useUpdatePropertyIconDispatch(fieldId);
  const {
    loading,
    relations,
    selectedView,
    setSelectedView,
    onUpdateDatabaseId,
    views,
  } = useRelationData(fieldId);
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setName(String(field?.get(YjsDatabaseKey.name) || ''));
      setNameTouched(false);
    }
  }, [field, open]);

  const selectedViewId = selectedView?.view_id || '';

  return (
    <Dialog open={open} onOpenChange={(status) => { if (!status) onClose(); }}>
      <DialogContent data-testid='relation-edit-dialog'>
        <DialogHeader>
          <DialogTitle>{t('grid.field.editProperty')}</DialogTitle>
        </DialogHeader>
        <div className='flex flex-col gap-4 py-2'>
          <div className='flex items-center gap-3'>
            <CustomIconPopover
              tabs={['icon']}
              defaultActiveTab='icon'
              enableColor={false}
              removeIcon={() => updateIcon('')}
              onSelectIcon={(icon) => updateIcon(icon.value)}
            >
              <Button variant='outline' className='h-10 w-10 p-0' data-testid='relation-edit-icon-picker'>
                <FieldCustomIcon fieldId={fieldId} className='h-5 w-5' />
              </Button>
            </CustomIconPopover>
            <Input
              data-testid='relation-edit-name-input'
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameTouched(true);
              }}
              placeholder={t('grid.settings.viewNamePlaceholder')}
            />
          </div>
          <div className='flex flex-col gap-1.5'>
            <span className='text-xs font-medium text-text-secondary'>
              {t('grid.relation.relatedDatabasePlaceLabel')}
            </span>
            <select
              data-testid='relation-edit-database-select'
              value={selectedViewId}
              disabled={loading}
              onChange={(event) => {
                const nextId = event.target.value;
                const view = views.find((item) => item.view_id === nextId);

                if (view) {
                  setSelectedView(view);
                  const databaseId = Object.entries(relations || {}).find(
                    ([, viewId]) => viewId === view.view_id
                  )?.[0];

                  if (databaseId) onUpdateDatabaseId(databaseId);
                }
              }}
              className='h-9 rounded-300 border border-border-primary bg-background-primary px-2 text-sm text-text-primary outline-none'
            >
              <option value=''>{t('grid.relation.relatedDatabasePlaceholder')}</option>
              {views.map((view) => (
                <option key={view.view_id} value={view.view_id}>
                  {view.name || t('untitled')}
                </option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={onClose}>{t('button.cancel')}</Button>
          <Button
            data-testid='relation-edit-save'
            onClick={() => {
              if (nameTouched && name.trim()) updateName(name.trim());
              onClose();
            }}
          >
            {t('button.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RelationFieldChip({
  rowId,
  fieldId,
  onCustomizeLayout,
}: {
  rowId: string;
  fieldId: string;
  onCustomizeLayout: () => void;
}) {
  const { t } = useTranslation();
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState<AppContextMenuPosition | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const rawCell = useCellSelector({ rowId, fieldId }) as RelationCell | undefined;
  const { field } = useFieldSelector(fieldId);
  const rawData = rawCell?.data;
  const data = rawData instanceof Y.Array ? (rawData as Y.Array<string>) : undefined;
  const cell = data ? rawCell : undefined;
  const relationRowIds = useMemo(() => (data?.toJSON() as RelationCellData) ?? [], [data]);
  const {
    loading,
    relations,
    selectedView,
    setSelectedView,
    onUpdateDatabaseId,
    views,
    relatedDatabaseId,
  } = useRelationData(fieldId);
  const updateCell = useUpdateCellDispatch(rowId, fieldId);

  const onAddRelationRowId = useCallback(
    (nextId: string) => {
      const nextData = new Y.Array<string>();

      if (data) nextData.push(data.toArray());
      nextData.push([nextId]);
      updateCell(nextData);
    },
    [data, updateCell]
  );

  const onRemoveRelationRowId = useCallback(
    (nextId: string) => {
      const nextData = new Y.Array<string>();

      if (data) nextData.push(data.toArray().filter((id) => id !== nextId));
      updateCell(nextData);
    },
    [data, updateCell]
  );

  const fieldName = String(field?.get(YjsDatabaseKey.name) || '');
  const fieldIcon = String(field?.get(YjsDatabaseKey.icon) || '').trim();

  const openContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenuPosition({ x: event.clientX, y: event.clientY });
  };

  const contextMenuItems = useMemo<AppContextMenuEntry[]>(
    () => [
      {
        key: 'rename',
        label: t('grid.rowPage.renameProperty'),
        icon: <EditIcon />,
        disabled: readOnly,
        onSelect: () => setRenameOpen(true),
      },
      {
        key: 'edit-property',
        label: t('grid.field.editProperty'),
        icon: <SettingsIcon />,
        disabled: readOnly,
        onSelect: () => setEditOpen(true),
      },
      {
        key: 'delete-property',
        label: t('grid.rowPage.deleteProperty'),
        icon: <DeleteIcon />,
        disabled: readOnly,
        destructive: true,
        onSelect: () => setDeleteOpen(true),
      },
      {
        type: 'separator',
        key: 'separator-layout',
      },
      {
        key: 'customize-layout',
        label: t('grid.rowPage.customizeLayout'),
        icon: <LayoutIcon />,
        onSelect: onCustomizeLayout,
      },
    ],
    [onCustomizeLayout, readOnly, t]
  );

  return (
    <span
      data-testid={`row-relation-property-${fieldId}`}
      className='inline-flex items-center gap-1'
      onContextMenuCapture={openContextMenu}
    >
      {cell && (
        <div
          data-testid={`row-relation-${fieldId}`}
          className='inline-flex min-h-7 max-w-[260px] items-center gap-1.5 rounded-300 bg-fill-content px-2 text-sm text-text-primary'
        >
          <RelationItems cell={cell} fieldId={fieldId} wrap={false} />
        </div>
      )}
      {!readOnly && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type='button'
              data-testid={`row-add-relation-${fieldId}`}
              className='inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-300 px-2 text-sm text-text-secondary transition-colors hover:bg-fill-content-hover hover:text-text-primary'
            >
              <span className='flex h-4 w-4 shrink-0 items-center justify-center text-icon-secondary'>
                {fieldIcon ? (
                  <FieldCustomIcon fieldId={fieldId} className='h-4 w-4' />
                ) : (
                  <RelationDefaultIcon fieldName={fieldName} className='h-4 w-4' />
                )}
              </span>
              <span className='truncate'>{t('grid.rowPage.addRelationNamed', { name: fieldName })}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align='start'
            side='bottom'
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            className='max-w-[320px] overflow-hidden p-0'
          >
            {!relatedDatabaseId ? (
              <NoDatabaseSelectedContent
                loading={loading}
                views={views}
                onSelect={(view) => {
                  setSelectedView(view);
                  const databaseId = Object.entries(relations || {}).find(
                    ([, viewId]) => viewId === view.view_id
                  )?.[0];

                  if (databaseId) onUpdateDatabaseId(databaseId);
                }}
              />
            ) : (
              <RelationCellMenuContent
                relationRowIds={relationRowIds}
                selectedView={selectedView}
                relatedDatabaseId={relatedDatabaseId}
                loading={loading}
                onAddRelationRowId={onAddRelationRowId}
                onRemoveRelationRowId={onRemoveRelationRowId}
                onClose={() => setOpen(false)}
              />
            )}
          </PopoverContent>
        </Popover>
      )}
      <AppContextMenu
        open={Boolean(contextMenuPosition)}
        position={contextMenuPosition}
        onClose={() => setContextMenuPosition(null)}
        items={contextMenuItems}
        testId='relation-property-context-menu'
      />
      <RenameRelationPropertyDialog fieldId={fieldId} open={renameOpen} onClose={() => setRenameOpen(false)} />
      <EditRelationPropertyDialog fieldId={fieldId} open={editOpen} onClose={() => setEditOpen(false)} />
      <DeletePropertyConfirm open={deleteOpen} fieldId={fieldId} onClose={() => setDeleteOpen(false)} />
    </span>
  );
}

export function DatabaseRowRelations({ rowId }: { rowId: string }) {
  const { t } = useTranslation();
  const layout = useRowLayoutSettings();
  const view = useDatabaseView();
  const readOnly = useReadOnly();
  const { properties } = usePropertiesSelector(false);
  const isCalendarView = Number(view?.get(YjsDatabaseKey.layout)) === DatabaseViewLayout.Calendar;
  const relationFields = useMemo(
    () => properties.filter((property) => property.type === FieldType.Relation),
    [properties]
  );
  const mode: RowSectionDisplayMode = layout.relations || 'expanded';
  const [expanded, setExpanded] = useState(mode !== 'minimized');
  const [layoutSettingsOpen, setLayoutSettingsOpen] = useState(false);

  useEffect(() => {
    setExpanded(mode !== 'minimized');
  }, [mode]);

  if (relationFields.length === 0 || isCalendarView || mode === 'hidden') return null;

  return (
    <>
      <div
        data-testid='row-relations-section'
        className={cn(
          'flex w-full flex-col gap-1.5 py-1',
          readOnly ? 'px-24 max-sm:px-6' : 'px-[70px] max-sm:px-2'
        )}
      >
        <div className='flex items-center gap-2'>
          <span className='text-xs font-medium text-text-secondary'>{t('grid.rowPage.relations')}</span>
          {mode === 'minimized' && (
            <button
              type='button'
              onClick={() => setExpanded((prev) => !prev)}
              className='text-xs text-text-tertiary transition-colors hover:text-text-primary'
            >
              {t('grid.rowPage.sectionExpand')}
            </button>
          )}
        </div>
        {expanded && (
          <div className='flex flex-wrap items-center gap-1'>
            {relationFields.map((property) => (
              <RelationFieldChip
                key={property.id}
                rowId={rowId}
                fieldId={property.id}
                onCustomizeLayout={() => setLayoutSettingsOpen(true)}
              />
            ))}
          </div>
        )}
      </div>
      <RowLayoutSettingsDialog open={layoutSettingsOpen} onClose={() => setLayoutSettingsOpen(false)} />
    </>
  );
}

export default DatabaseRowRelations;
