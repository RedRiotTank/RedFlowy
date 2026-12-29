import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useDatabase, useDatabaseContext } from '@/application/database-yjs';
import {
  useAddDatabaseView,
  useReorderDatabaseViewsDispatch,
  useUpdateDatabaseView,
} from '@/application/database-yjs/dispatch';
import { DatabaseViewLayout, View, ViewLayout, YDatabaseView, YjsDatabaseKey } from '@/application/types';
import { ReactComponent as ChevronLeft } from '@/assets/icons/alt_arrow_left.svg';
import { ReactComponent as ChevronRight } from '@/assets/icons/alt_arrow_right.svg';
import { ReactComponent as PlusIcon } from '@/assets/icons/plus.svg';
import RenameModal from '@/components/app/view-actions/RenameModal';
import { DatabaseActions } from '@/components/database/components/conditions';
import DeleteViewConfirm from '@/components/database/components/tabs/DeleteViewConfirm';
import { DatabaseViewActions } from '@/components/database/components/tabs/ViewActions';
import AddViewPanel from '@/components/database/components/tabs/AddViewPanel';
import type { AddViewSubmitPayload } from '@/components/database/components/tabs/AddViewPanel';
import EditViewDialog from '@/components/database/components/tabs/EditViewDialog';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { TabLabel, Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { AFScroller } from '@/components/_shared/scroller';
import DatabaseLayoutIcon from '@/components/database/components/tabs/DatabaseLayoutIcon';
import PageIcon from '@/components/_shared/view-icon/PageIcon';
import { cn } from '@/lib/utils';

export interface DatabaseTabBarProps {
  viewIds: string[];
  selectedViewId?: string;
  setSelectedViewId?: (viewId: string) => void;
  viewName?: string;
  iidIndex: string;
  hideConditions?: boolean;
}

export const DatabaseTabs = forwardRef<HTMLDivElement, DatabaseTabBarProps>(
  ({ viewIds, iidIndex, selectedViewId, setSelectedViewId }, ref) => {
    const { t } = useTranslation();
    const views = useDatabase().get(YjsDatabaseKey.views);
    const context = useDatabaseContext();
    const onAddView = useAddDatabaseView();
    const reorderViews = useReorderDatabaseViewsDispatch();
    const { loadViewMeta, readOnly, showActions = true } = context;
    const updatePage = useUpdateDatabaseView();
    const [meta, setMeta] = useState<View | null>(null);
    const scrollLeft = context.paddingStart;
    const [addLoading, setAddLoading] = useState(false);
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState<string | null>();
    const [renameViewId, setRenameViewId] = useState<string | null>();
    const [menuViewId, setMenuViewId] = useState<string | null>(null);
    const [addPanelOpen, setAddPanelOpen] = useState(false);
    const [editViewId, setEditViewId] = useState<string | null>(null);
    const pendingFocusViewId = useRef<string | null>(null);
    const [dragViewId, setDragViewId] = useState<string | null>(null);
    const [dropTarget, setDropTarget] = useState<{ viewId: string; side: 'before' | 'after' } | null>(null);
    const suppressClickRef = useRef(false);
    const dragCleanupRef = useRef<(() => void) | null>(null);

    const [tabsWidth, setTabsWidth] = useState<number | null>(null);
    const [tabsContainer, setTabsContainer] = useState<HTMLDivElement | null>(null);
    const [showScrollRightButton, setShowScrollRightButton] = useState(false);
    const [showScrollLeftButton, setShowScrollLeftButton] = useState(false);
    const [scrollerContainer, setScrollerContainer] = useState<HTMLDivElement | null>(null);

    const handleObserverScroller = useCallback(() => {
      if (scrollerContainer) {
        const scrollWidth = scrollerContainer.scrollWidth;
        const clientWidth = scrollerContainer.clientWidth;

        setShowScrollRightButton(
          scrollWidth > clientWidth && scrollerContainer.scrollLeft + 1 < scrollWidth - clientWidth
        );
        setShowScrollLeftButton(scrollerContainer.scrollLeft > 0);
      }
    }, [scrollerContainer]);

    useEffect(() => {
      const onResize = () => {
        if (tabsContainer) {
          const clientWidth = tabsContainer.clientWidth;

          setTabsWidth(clientWidth);
        }
      };

      // Initial call to set the width
      onResize();

      const observer = new ResizeObserver(onResize);

      if (tabsContainer) {
        observer.observe(tabsContainer);
      }

      return () => {
        if (tabsContainer) {
          observer.disconnect();
        }
      };
    }, [tabsContainer]);

    useEffect(() => {
      if (!scrollerContainer) return;
      const onResize = () => {
        handleObserverScroller();
      };

      // Initial call to set the width
      onResize();

      const observer = new ResizeObserver(onResize);

      observer.observe(scrollerContainer);

      return () => {
        observer.disconnect();
      };
    }, [handleObserverScroller, scrollerContainer]);

    const reloadView = useCallback(async () => {
      if (loadViewMeta) {
        try {
          const meta = await loadViewMeta(iidIndex);

          setMeta(meta);
        } catch (e) {
          // do nothing
        }
      }
    }, [iidIndex, loadViewMeta]);

    const renameView = useMemo(() => {
      if (renameViewId === iidIndex) return meta;
      return meta?.children.find((v) => v.view_id === renameViewId);
    }, [iidIndex, meta, renameViewId]);

    const menuView = useMemo(() => {
      if (menuViewId === iidIndex) return meta;
      return meta?.children.find((v) => v.view_id === menuViewId);
    }, [iidIndex, menuViewId, meta]);

    const editView = useMemo(() => {
      if (editViewId === iidIndex) return meta;
      return meta?.children.find((v) => v.view_id === editViewId);
    }, [editViewId, iidIndex, meta]);

    const visibleViewIds = useMemo(() => {
      return viewIds.filter((viewId) => {
        const databaseView = views?.get(viewId) as YDatabaseView | null;

        return databaseView && !databaseView.get(YjsDatabaseKey.hidden);
      });
    }, [viewIds, views]);

    const addSourceViews = useMemo(() => {
      return visibleViewIds
        .map((viewId) => {
          const view = views?.get(viewId) as YDatabaseView | null;

          if (!view) return null;
          const folderView = viewId === iidIndex ? meta : meta?.children?.find((v) => v.view_id === viewId);
          const layout = Number(view.get(YjsDatabaseKey.layout)) as DatabaseViewLayout;

          return {
            viewId,
            name: folderView?.name || String(view.get(YjsDatabaseKey.name) || ''),
            layout: Number.isNaN(layout) ? DatabaseViewLayout.Grid : layout,
          };
        })
        .filter(Boolean) as { viewId: string; name: string; layout: DatabaseViewLayout }[];
    }, [iidIndex, meta, views, visibleViewIds]);

    useEffect(() => {
      return () => {
        dragCleanupRef.current?.();
      };
    }, []);

    const handleTabPointerDown = useCallback(
      (event: ReactPointerEvent<HTMLButtonElement>, viewId: string) => {
        if (event.button !== 0 || readOnly) return;
        if (dragCleanupRef.current) {
          dragCleanupRef.current();
          dragCleanupRef.current = null;
        }

        const startX = event.clientX;
        let dragging = false;
        let currentTarget: { viewId: string; side: 'before' | 'after' } | null = null;

        const cleanup = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onCancel);
          document.body.style.removeProperty('user-select');
          document.body.style.removeProperty('cursor');
          dragCleanupRef.current = null;
        };

        const onCancel = () => {
          cleanup();
          setDragViewId(null);
          setDropTarget(null);
        };

        const onMove = (moveEvent: PointerEvent) => {
          const dx = moveEvent.clientX - startX;

          if (!dragging) {
            if (Math.abs(dx) < 6) return;
            dragging = true;
            suppressClickRef.current = true;
            setDragViewId(viewId);
            document.body.style.userSelect = 'none';
            document.body.style.cursor = 'grabbing';
            window.getSelection()?.removeAllRanges();
          }

          moveEvent.preventDefault();
          let target: { viewId: string; side: 'before' | 'after' } | null = null;

          for (const id of viewIds) {
            const el = document.getElementById(`view-tab-${id}`);

            if (!el) continue;
            const rect = el.getBoundingClientRect();

            if (moveEvent.clientX < rect.left + rect.width / 2) {
              target = { viewId: id, side: 'before' };
              break;
            }
            target = { viewId: id, side: 'after' };
          }

          if (target?.viewId === viewId) {
            target = null;
          }
          currentTarget = target;
          setDropTarget(target);
        };

        const onUp = () => {
          cleanup();
          if (dragging && currentTarget) {
            const fromIndex = viewIds.indexOf(viewId);
            let insertIndex = viewIds.indexOf(currentTarget.viewId) + (currentTarget.side === 'after' ? 1 : 0);

            if (fromIndex !== -1 && insertIndex !== -1) {
              if (fromIndex < insertIndex) insertIndex -= 1;
              if (insertIndex !== fromIndex) {
                const next = [...viewIds];

                next.splice(fromIndex, 1);
                next.splice(insertIndex, 0, viewId);
                reorderViews(next);
              }
            }
          }
          setDragViewId(null);
          setDropTarget(null);
          if (dragging) {
            window.setTimeout(() => {
              suppressClickRef.current = false;
            }, 80);
          }
        };

        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        dragCleanupRef.current = cleanup;
      },
      [readOnly, reorderViews, viewIds]
    );

    const focusViewTab = useCallback(
      (viewId: string) => {
        setSelectedViewId?.(viewId);
        setTimeout(() => {
          document.getElementById(`view-tab-${viewId}`)?.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
            inline: 'center',
          });
        }, 200); // scroll to the new tab
      },
      [setSelectedViewId]
    );

    const selectNewView = useCallback(
      (viewId: string) => {
        if (viewIds.includes(viewId)) {
          pendingFocusViewId.current = null;
          focusViewTab(viewId);
          return;
        }

        // The folder outline refreshes asynchronously after creating a view.
        // Wait until the new tab is part of the database view list before
        // selecting it, otherwise DatabaseViews resets an unknown view id.
        pendingFocusViewId.current = viewId;
      },
      [focusViewTab, viewIds]
    );

    useEffect(() => {
      const pendingViewId = pendingFocusViewId.current;

      if (pendingViewId && viewIds.includes(pendingViewId)) {
        pendingFocusViewId.current = null;
        focusViewTab(pendingViewId);
      }
    }, [focusViewTab, viewIds]);

    const handleAddView = useCallback(
      async (payload: AddViewSubmitPayload) => {
        setAddLoading(true);
        try {
          const viewId = await onAddView({
            layout: payload.layout,
            name: payload.name,
            sourceViewId: payload.sourceViewId,
            copyConfig: payload.copyConfig,
          });

          await reloadView();
          setAddPanelOpen(false);
          selectNewView(viewId);

          // eslint-disable-next-line
        } catch (e: any) {
          toast.error(e.message);
        } finally {
          setAddLoading(false);
        }
      },
      [onAddView, reloadView, selectNewView]
    );

    const handleDuplicateView = useCallback(
      async (viewId: string) => {
        setAddLoading(true);
        try {
          const sourceView = views?.get(viewId) as YDatabaseView | null;

          if (!sourceView) {
            throw new Error('View not found');
          }

          const sourceLayout = Number(sourceView.get(YjsDatabaseKey.layout)) as DatabaseViewLayout;
          const sourceFolder =
            viewId === iidIndex ? meta : meta?.children?.find((view) => view.view_id === viewId);
          const baseName =
            sourceFolder?.name?.trim() ||
            String(sourceView.get(YjsDatabaseKey.name) || '').trim() ||
            t('untitled');
          const newViewId = await onAddView({
            layout: sourceLayout,
            name: `${baseName} copy`,
            sourceViewId: viewId,
            copyConfig: true,
            icon: sourceFolder?.icon || undefined,
            extra: sourceFolder?.extra || undefined,
          });

          await reloadView();
          selectNewView(newViewId);
          // eslint-disable-next-line
        } catch (e: any) {
          toast.error(e.message);
        } finally {
          setAddLoading(false);
        }
      },
      [iidIndex, meta, onAddView, reloadView, selectNewView, t, views]
    );

    useEffect(() => {
      void reloadView();
    }, [reloadView]);

    const className = useMemo(() => {
      const classList = [
        '-mb-[0.5px] flex items-center  text-text-primary flex-col  max-sm:!px-6 min-w-0 overflow-hidden',
      ];

      return classList.join(' ');
    }, []);

    useEffect(() => {
      const preventDefault = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
      };

      if (menuViewId) {
        document.addEventListener('contextmenu', preventDefault);
      } else {
        document.removeEventListener('contextmenu', preventDefault);
      }

      return () => {
        document.removeEventListener('contextmenu', preventDefault);
      };
    }, [menuViewId]);
    if (viewIds.length === 0) return null;
    return (
      <div
        ref={ref}
        className={className}
        style={{
          paddingLeft: scrollLeft === undefined ? 96 : scrollLeft,
          paddingRight: scrollLeft === undefined ? 96 : scrollLeft,
        }}
      >
        <div className={`database-tabs flex w-full items-center gap-1.5 overflow-hidden border-b border-border-primary`}>
          <div className='relative flex h-[34px] flex-1 items-end justify-start overflow-hidden'>
            {showScrollLeftButton && (
              <Button
                size={'icon'}
                style={{
                  boxShadow: 'var(--surface-primary) 16px 0px 16px',
                }}
                className={
                  'absolute left-0 top-0 z-10 bg-surface-primary text-icon-secondary hover:bg-surface-primary-hover '
                }
                variant={'ghost'}
                tabIndex={-1}
                onClick={() => {
                  if (scrollerContainer) {
                    scrollerContainer.scrollTo({
                      left: scrollerContainer.scrollLeft - 200,
                      behavior: 'smooth',
                    });
                  }
                }}
              >
                <ChevronLeft className={'h-5 w-5'} />
              </Button>
            )}
            {showScrollRightButton && (
              <div>
                <Button
                  size={'icon'}
                  style={{
                    boxShadow: 'var(--surface-primary) -16px 0px 16px',
                  }}
                  className={
                    'absolute right-9 top-0 z-10 bg-surface-primary text-icon-secondary hover:bg-surface-primary-hover'
                  }
                  variant={'ghost'}
                  tabIndex={-1}
                  onClick={() => {
                    if (scrollerContainer) {
                      scrollerContainer.scrollTo({
                        left: scrollerContainer.scrollLeft + 200,
                        behavior: 'smooth',
                      });
                    }
                  }}
                >
                  <ChevronRight className={'h-5 w-5'} />
                </Button>
              </div>
            )}
            <AFScroller
              hideScrollbars
              style={{
                width: tabsWidth || undefined,
              }}
              className={'relative flex h-full flex-1'}
              overflowYHidden
              ref={(el: HTMLDivElement | null) => {
                setScrollerContainer(el);
                handleObserverScroller();
              }}
              onScroll={() => {
                handleObserverScroller();
              }}
            >
              <div
                ref={setTabsContainer}
                className={'w-fit'}
                onContextMenu={(e) => {
                  e.preventDefault();
                }}
              >
                <Tabs value={selectedViewId} className='relative flex h-full overflow-hidden'>
                  <TabsList className={'w-full'}>
                    {viewIds.map((viewId) => {
                      const view = views?.get(viewId) as YDatabaseView | null;

                      if (!view) return null;
                      const databaseLayout = Number(view.get(YjsDatabaseKey.layout)) as DatabaseViewLayout;
                      const folderView = viewId === iidIndex ? meta : meta?.children?.find((v) => v.view_id === viewId);

                      const name = folderView?.name || view.get(YjsDatabaseKey.name) || t('untitled');

                      return (
                        <TabsTrigger
                          key={viewId}
                          value={viewId}
                          id={`view-tab-${viewId}`}
                          data-testid={`view-tab-${viewId}`}
                          data-dragging={dragViewId === viewId ? 'true' : undefined}
                          className={cn(
                            'relative min-w-[80px] max-w-[200px] transition-opacity',
                            dragViewId === viewId && 'opacity-50'
                          )}
                          onPointerDownCapture={(event) => handleTabPointerDown(event, viewId)}
                          onClickCapture={(event) => {
                            if (suppressClickRef.current) {
                              event.preventDefault();
                              event.stopPropagation();
                            }
                          }}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setMenuViewId(viewId);
                          }}
                        >
                          {dropTarget?.viewId === viewId && (
                            <span
                              data-testid={`view-tab-drop-${dropTarget.side}`}
                              className={cn(
                                'pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-border-theme-thick',
                                dropTarget.side === 'before' ? 'left-0' : 'right-0'
                              )}
                            />
                          )}
                          <TabLabel
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (e.button === 0 && selectedViewId !== viewId && setSelectedViewId) {
                                setSelectedViewId(viewId);
                                return;
                              }

                              if (viewId !== menuViewId) {
                                setMenuViewId(viewId);
                              } else {
                                setMenuViewId(null);
                              }
                            }}
                            className={'flex items-center gap-1.5 overflow-hidden'}
                          >
                            {folderView?.icon?.value ? (
                              <PageIcon
                                view={{
                                  icon: folderView.icon,
                                  layout:
                                    databaseLayout === DatabaseViewLayout.Calendar
                                      ? ViewLayout.Calendar
                                      : databaseLayout === DatabaseViewLayout.Board
                                      ? ViewLayout.Board
                                      : ViewLayout.Grid,
                                }}
                                iconSize={20}
                                className={'flex h-5 w-5 items-center justify-center text-base'}
                              />
                            ) : (
                              <DatabaseLayoutIcon layout={databaseLayout} className={'h-5 w-5'} />
                            )}

                            <Tooltip delayDuration={500}>
                              <TooltipTrigger asChild>
                                <span
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                  }}
                                  className={'flex-1 truncate'}
                                >
                                  {name || t('grid.title.placeholder')}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent sideOffset={10} side={'right'}>
                                {name}
                              </TooltipContent>
                            </Tooltip>
                          </TabLabel>
                          <DropdownMenu
                            modal
                            onOpenChange={(open) => {
                              if (!open) {
                                setMenuViewId(null);
                              }
                            }}
                            open={menuViewId === viewId}
                          >
                            <DropdownMenuTrigger asChild>
                              <div className={'pointer-events-none absolute bottom-0 left-0 opacity-0'} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              side={'bottom'}
                              align={'start'}
                              className={'!min-w-fit'}
                              onCloseAutoFocus={(e) => e.preventDefault()}
                            >
                              {menuView && (
                                <DatabaseViewActions
                                  onClose={() => {
                                    setMenuViewId(null);
                                  }}
                                  onOpenDeleteModal={(viewId: string) => {
                                    setDeleteConfirmOpen(viewId);
                                  }}
                                  onOpenRenameModal={(viewId: string) => {
                                    setRenameViewId(viewId);
                                  }}
                                  onDuplicateView={(viewId: string) => {
                                    setMenuViewId(null);
                                    void handleDuplicateView(viewId);
                                  }}
                                  onOpenEditView={(viewId: string) => {
                                    setMenuViewId(null);
                                    setEditViewId(viewId);
                                  }}
                                  deleteDisabled={visibleViewIds.length <= 1}
                                  view={menuView}
                                  onUpdatedIcon={reloadView}
                                />
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>
                </Tabs>
              </div>
            </AFScroller>

            {!readOnly && (
              <Popover
                open={addPanelOpen}
                onOpenChange={(open) => {
                  if (!addLoading) {
                    setAddPanelOpen(open);
                  }
                }}
              >
                <PopoverTrigger asChild>
                  <Button
                    size={'icon'}
                    variant={'ghost'}
                    loading={addLoading}
                    data-testid='add-view-button'
                    className={'mx-1.5 mb-1.5 text-icon-secondary'}
                  >
                    {addLoading ? <Progress variant={'inherit'} /> : <PlusIcon className={'h-5 w-5'} />}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  side={'bottom'}
                  align={'start'}
                  className={'p-3'}
                  onCloseAutoFocus={(e) => e.preventDefault()}
                >
                  <AddViewPanel
                    views={addSourceViews}
                    loading={addLoading}
                    onSubmit={handleAddView}
                    onCancel={() => setAddPanelOpen(false)}
                  />
                </PopoverContent>
              </Popover>
            )}
          </div>

          {!readOnly ? (
            <div style={{ opacity: showActions ? 1 : 0 }} className={'mb-1 ml-auto'}>
              <DatabaseActions />
            </div>
          ) : null}
        </div>

        {renameView && Boolean(renameViewId) && (
          <RenameModal
            open={Boolean(renameViewId)}
            onClose={() => {
              setRenameViewId(null);
            }}
            view={renameView}
            updatePage={async (viewId, payload) => {
              await updatePage(viewId, payload);
              void reloadView();
            }}
            viewId={renameViewId || ''}
          />
        )}

        <DeleteViewConfirm
          viewId={deleteConfirmOpen || ''}
          open={Boolean(deleteConfirmOpen)}
          onClose={() => {
            setDeleteConfirmOpen(null);
          }}
          onDeleted={() => {
            if (!meta) return;

            const deletedId = deleteConfirmOpen;
            const remaining = visibleViewIds.filter((id) => id !== deletedId);

            if (setSelectedViewId) {
              if (selectedViewId && selectedViewId !== deletedId && remaining.includes(selectedViewId)) {
                setSelectedViewId(selectedViewId);
              } else {
                setSelectedViewId(remaining[0] || meta.view_id);
              }
            }

            setDeleteConfirmOpen(null);
            void reloadView();
          }}
        />
        <EditViewDialog
          open={Boolean(editViewId)}
          viewId={editViewId || ''}
          folderView={editView}
          databaseView={editViewId ? (views?.get(editViewId) as YDatabaseView | null) : null}
          onClose={() => setEditViewId(null)}
          onSaved={() => {
            void reloadView();
          }}
        />
      </div>
    );
  }
);
