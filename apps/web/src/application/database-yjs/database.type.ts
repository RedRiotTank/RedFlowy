import { FieldId, RowCoverType } from '@/application/types';

// Reserved field-settings key for the Gallery view's virtual "text" (page content preview) toggle.
export const GALLERY_TEXT_FIELD_ID = '__redflowy_gallery_text__';

export enum FieldVisibility {
  AlwaysShown = 0,
  HideWhenEmpty = 1,
  AlwaysHidden = 2,
}

export enum FieldType {
  RichText = 0,
  Number = 1,
  DateTime = 2,
  SingleSelect = 3,
  MultiSelect = 4,
  Checkbox = 5,
  URL = 6,
  Checklist = 7,
  LastEditedTime = 8,
  CreatedTime = 9,
  Relation = 10,
  AISummaries = 11,
  AITranslations = 12,
  FileMedia = 14
}

export enum CalculationType {
  Average = 0,
  Max = 1,
  Median = 2,
  Min = 3,
  Sum = 4,
  Count = 5,
  CountEmpty = 6,
  CountNonEmpty = 7,
}

export enum SortCondition {
  Ascending = 0,
  Descending = 1,
}

export enum FilterType {
  Data = 0,
  And = 1,
  Or = 2,
}

export interface Filter {
  fieldId: FieldId;
  filterType: FilterType;
  condition: number;
  id: string;
  content: string;
}

export enum TimelineZoomLevel {
  Day = 0,
  Week = 1,
  Month = 2,
  Quarter = 3,
}

export interface TimelineLayoutSetting {
  fieldId: string;
  zoomLevel: TimelineZoomLevel;
  showTable: boolean;
  previewFieldIds: string[];
}

export enum CalendarLayout {
  MonthLayout = 0,
  WeekLayout = 1,
  DayLayout = 2,
}

export interface CalendarDocumentTemplate {
  id: string;
  pageId: string;
  name?: string;
  defaultForAllDays?: boolean;
  showProgress?: boolean;
}

export interface CalendarPageTemplate {
  id: string;
  name: string;
  title: string;
  icon?: string;
  fields?: string[];
  values?: Record<string, string | boolean>;
  content?: string;
}

export interface CalendarLayoutSetting {
  fieldId: string;
  firstDayOfWeek: number;
  showWeekNumbers: boolean;
  showWeekends: boolean;
  layout: CalendarLayout;
  showTimeGrid: boolean;
  addPageFieldIds: string[];
  addPageDefaultTitle: string;
  addPageTemplates: CalendarPageTemplate[];
  documentTemplates: CalendarDocumentTemplate[];
  previewFieldIds: string[];
  showTemplateProgress: boolean;
}

export enum RowMetaKey {
  DocumentId = 'document_id',
  IconId = 'icon_id',
  CoverId = 'cover_id',
  IsDocumentEmpty = 'is_document_empty',
}

export interface RowMeta {
  documentId: string;
  cover: {
    data: string,
    cover_type: RowCoverType,
  } | null;
  icon: string;
  isEmptyDocument: boolean;
  calendarTemplatePageId?: string;
  calendarEntry?: boolean;
  templateDocumentId?: string;
}

export enum AITranslateLanguage {
  Traditional_Chinese,
  English,
  French,
  German,
  Hindi,
  Spanish,
  Portuguese,
  Standard_Arabic,
  Simplified_Chinese
}

export enum DateGroupCondition {
  Relative = 0,
  Day = 1,
  Week = 2,
  Month = 3,
  Year = 4
}