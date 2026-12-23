// Prop types for every Oppwire component.
import type * as React from 'react';
import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes } from 'react';

export type IconName =
  | 'briefcase' | 'at-sign' | 'camera' | 'play' | 'external-link' | 'bookmark' | 'x' | 'check'
  | 'clock' | 'calendar' | 'triangle-alert' | 'wifi-off' | 'inbox' | 'refresh-cw' | 'key-round'
  | 'cpu' | 'search' | 'chevron-down' | 'chevron-up' | 'eye-off' | 'link' | 'circle-check' | 'circle-x' | 'info' | 'radio'
  | 'sun' | 'list' | 'table-2' | 'plug' | 'copy' | 'command' | 'arrow-right' | 'chevron-left' | 'chevron-right'
  | 'filter' | 'corner-down-left' | 'settings' | 'bookmark-check' | 'sliders-horizontal'
  | 'image' | 'plus' | 'globe' | 'trophy' | 'code' | 'graduation-cap' | 'monitor' | 'moon' | 'download' | 'pencil' | 'rotate-ccw' | 'tag' | 'ban' | 'map-pin' | 'trending-up' | 'file-text' | 'trash-2';
export type Source = 'linkedin' | 'x' | 'instagram' | 'youtube' | 'devfolio' | 'unstop' | 'luma';
export type Category = 'opportunity' | 'event' | 'concept' | 'news' | 'noise';

export interface IconProps { name: IconName; size?: number; strokeWidth?: number; isSpinning?: boolean; title?: string; className?: string; }
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'md' | 'sm'; icon?: IconName; isIconOnly?: boolean; kbd?: string; children?: ReactNode;
}
export interface KbdProps { children: ReactNode; }
export interface SourceGlyphProps { source: Source; hasName?: boolean; }
export interface CategoryChipProps { category: Category; count?: number; }
export interface TagProps { children: ReactNode; }
export interface PriorityBarsProps { value: 0 | 1 | 2 | 3 | 4 | 5; isValueShown?: boolean; }
export interface DeadlineChipProps { daysLeft?: number; hoursLeft?: number; minutesLeft?: number; verb?: 'Closes' | 'Starts'; date?: string; }
export interface PostCardProps {
  source: Source; author: string; seenAgo?: string; title?: string; summary?: string; category: Category;
  priority: 1 | 2 | 3 | 4 | 5; daysLeft?: number; hoursLeft?: number; minutesLeft?: number; deadlineVerb?: 'Closes' | 'Starts';
  location?: string; tags?: string[]; isNew?: boolean; isSaved?: boolean; isCompact?: boolean;
  state?: 'default' | 'hover' | 'selected' | 'dismissed';
  /** App addition: marks the row for the keyboard-selection focus in its dismissed state. */
  isSelected?: boolean;
  /** App addition: batch-selection checkbox state and handler. */
  isChecked?: boolean; onCheck?: (on: boolean) => void;
  onSelect?: () => void; onOpen?: () => void; onSave?: () => void; onDismiss?: () => void; onDone?: () => void; onUndo?: () => void;
}
export interface StatusPillProps { status: 'ok' | 'degraded' | 'broken' | 'offline' | 'syncing' | 'idle'; children?: ReactNode; }
export interface ProviderCardProps {
  name: string; description: string; icon?: IconName; isSelected?: boolean; meta?: string;
  status?: StatusPillProps['status']; statusLabel?: string; onSelect?: () => void; tabIndex?: number;
}
export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string; hint?: string; error?: string; isMono?: boolean; isMasked?: boolean; trailing?: ReactNode;
}
export interface SwitchProps { label?: string; 'aria-label'?: string; isChecked?: boolean; isDefaultChecked?: boolean; onChange?: (on: boolean) => void; isDisabled?: boolean; }
export interface BannerProps { tone?: 'error' | 'warn' | 'info' | 'ok'; title?: string; icon?: IconName; action?: ReactNode; children?: ReactNode; }
export interface ToastProps {
  tone?: 'neutral' | 'ok' | 'warn' | 'error'; title: string; icon?: IconName; action?: ReactNode; onClose?: (() => void) | null;
  onMouseEnter?: () => void; onMouseLeave?: () => void; onFocus?: () => void; onBlur?: (event: React.FocusEvent<HTMLDivElement>) => void;
  children?: ReactNode;
}
export interface EmptyStateProps { icon?: IconName; title: string; action?: ReactNode; size?: 'md' | 'lg'; children?: ReactNode; }


export interface NavItemProps { icon: IconName; label: string; count?: number | string; isActive?: boolean; hasDot?: boolean; isCollapsed?: boolean; onClick?: () => void; }
export interface SegmentedOption { value: string; label?: string; icon?: IconName; title?: string; }
export interface SegmentedControlProps { options: SegmentedOption[]; value?: string; defaultValue?: string; onChange?: (v: string) => void; label?: string; size?: 'md' | 'sm'; }
export interface TabsProps { items: { value: string; label: string; count?: number }[]; value?: string; defaultValue?: string; onChange?: (v: string) => void; label?: string; idPrefix?: string; }
export interface SelectOption { value: string; label: string; meta?: string | number; leading?: ReactNode; }
export interface SelectProps { label: string; options: SelectOption[]; isMultiple?: boolean; selected?: string[]; defaultSelected?: string[]; onChange?: (v: string[]) => void; valueLabel?: string; icon?: IconName; isDefaultOpen?: boolean; }
export interface FilterChipProps { children: ReactNode; icon?: IconName; isPressed?: boolean; isDefaultPressed?: boolean; onChange?: (on: boolean) => void; }
export interface FeedRow { id?: string; source: Source; author: string; summary: string; category: Category; priority: 1 | 2 | 3 | 4 | 5; daysLeft?: number; hoursLeft?: number; minutesLeft?: number; deadlineVerb?: 'Closes' | 'Starts'; seenAgo: string; isNew?: boolean; dismissed?: boolean; }
export interface FeedTableProps {
  rows: FeedRow[]; selectedIndex?: number; onSelect?: (i: number) => void; density?: 'dense' | 'comfortable';
  /** App addition: the sorted column, its direction and the click handler that make headers sortable. */
  sortBy?: string; sortDir?: 'asc' | 'desc'; onSort?: (column: string) => void;
  /** App addition: batch-selection state per row and the toggle handler; the header cell selects all. */
  checks?: boolean[]; onCheck?: (i: number, on: boolean) => void; onCheckAll?: (on: boolean) => void;
}
export interface TooltipProps { content: ReactNode; kbd?: string; side?: 'top' | 'bottom'; isOpen?: boolean; children: ReactNode; }
export interface SliderProps { label: string; min?: number; max?: number; step?: number; value?: number; defaultValue?: number; onChange?: (v: number) => void; format?: (v: number) => string; hint?: string; isDisabled?: boolean; }
export interface CalendarEvent { title: string; category: Category; time?: string; }
export interface CalendarCellProps {
  day: number; events?: CalendarEvent[]; isToday?: boolean; isSelected?: boolean; isOutside?: boolean; maxEvents?: number;
  isFocused?: boolean; isExpanded?: boolean; onSelectEvent?: (index: number) => void; onExpand?: () => void;
  /** App addition: collapses an expanded cell back to its first events. */
  onCollapse?: () => void;
}
export interface AgendaRowProps { date: string; time?: string; title: string; category: Category; source?: Source; location?: string; daysLeft?: number; hoursLeft?: number; minutesLeft?: number; verb?: 'Closes' | 'Starts'; isSelected?: boolean; onSelect?: () => void; }
export interface PairingCodeProps { code: string; secondsLeft?: number; totalSeconds?: number; steps?: string[]; onCopy?: () => void; onRegenerate?: () => void; }
export interface StepperProps { steps: string[]; current: number; }
export interface CommandItem { label: string; icon?: IconName; source?: Source; hint?: string; kbd?: string; /** App addition: runs when the item is chosen (Enter or click). */ onRun?: () => void; }
export interface CommandPaletteProps { groups: { label: string; items: CommandItem[] }[]; activeIndex?: number; defaultQuery?: string; placeholder?: string; /** App addition: called after an item runs and on Esc. */ onClose?: () => void; }


export interface SourceRowProps { source: Source; lastSynced?: string; postsToday?: number; health?: 'ok' | 'degraded' | 'broken'; healthLabel?: string; isEnabled?: boolean; isDefaultEnabled?: boolean; onToggle?: (on: boolean) => void; action?: ReactNode; }
export interface BrowserRowProps { name: string; meta?: string; isOnline?: boolean; lastSeen?: string; isCurrent?: boolean; icon?: IconName; onRevoke?: () => void; isDefaultConfirming?: boolean; }
export interface SyncIndicatorProps { state: 'idle' | 'syncing' | 'queued' | 'offline'; count?: number; detail?: string; title?: string; onClick?: () => void; }
export interface ChipInputProps { label?: string; value?: string[]; defaultValue?: string[]; onChange?: (v: string[]) => void; placeholder?: string; hint?: string; tone?: 'default' | 'block'; }
export interface BoostRuleProps { condition: string; boost: number; matches?: number; isDisabled?: boolean; onToggle?: (on: boolean) => void; onEdit?: () => void; onDelete?: () => void; }
export interface CheckboxProps { label?: string; /** App addition: names a compact checkbox that shows no visible label. */ ariaLabel?: string; hint?: string; isChecked?: boolean; isDefaultChecked?: boolean; onChange?: (on: boolean) => void; isDisabled?: boolean; id?: string; }
export interface RadioGroupProps { options: { value: string; label: string; hint?: string; disabled?: boolean }[]; value?: string; defaultValue?: string; onChange?: (v: string) => void; label?: string; name?: string; }
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> { label?: string; hint?: string; }
export interface MediaItem { kind: 'image' | 'video'; src?: string; alt: string; duration?: string; }
export interface MediaStripProps { items: MediaItem[]; more?: number; /** Opens the original post; when set, each media tile becomes a button. */ onOpen?: () => void; }
export interface WhyRankedProps { priority: 1 | 2 | 3 | 4 | 5; matched?: string[]; boosts?: string[]; classifier?: string; model?: string; confidence?: number; onReclassify?: () => void; category?: Category; taste?: number; onCorrect?: (c: Category) => void; }
export type ToastTone = 'neutral' | 'ok' | 'warn' | 'error';
export interface ToastMessage { title: string; body?: string; tone?: ToastTone; }
export interface DetailPost extends Omit<PostCardProps, 'state' | 'isCompact' | 'tags' | 'isNew'> { original?: string; url?: string | null; mediaText?: string; mediaFailed?: boolean; videoText?: string; videoFrom?: 'captions' | 'speech'; videoFailed?: boolean; date?: string; media?: MediaItem[]; moreMedia?: number; notes?: string; why?: Omit<WhyRankedProps, 'priority' | 'onReclassify' | 'onCorrect' | 'category'>; }
export interface DetailPanelProps { post: DetailPost; defaultTab?: 'summary' | 'original' | 'why' | 'notes'; isOverlay?: boolean; onClose?: () => void; onOpen?: () => void; onSave?: () => void; onDone?: () => void; onDismiss?: () => void; onReclassify?: () => void; onCorrect?: (c: Category) => void; onNotesChange?: (notes: string) => void; onToast?: (t: ToastMessage) => void; }
export interface DialogProps { title: string; description?: string; children?: ReactNode; footer?: ReactNode; size?: 'md' | 'sm'; onClose?: () => void; isContained?: boolean; }
export interface SkeletonProps { kind?: 'card' | 'row'; count?: number; label?: string; }

