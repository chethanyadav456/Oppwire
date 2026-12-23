import {
  ArrowRight, AtSign, Ban, Bookmark, BookmarkCheck, Briefcase, Calendar, Camera, Check, ChevronDown, ChevronLeft,
  Download, Pencil,
  ChevronRight, ChevronUp, CircleCheck, CircleX, Clock, Command, CornerDownLeft, Copy, Cpu, ExternalLink, EyeOff, FileText,
  Filter, Globe, Image, Inbox, Info, KeyRound, Link, List, MapPin, Monitor, Moon, Play, Plug, Plus, Radio, RefreshCw,
  RotateCcw, Search, Settings, SlidersHorizontal, Sun, Table2, Tag, Trash2, TrendingUp, TriangleAlert, WifiOff, X,
  Code, GraduationCap, Trophy,
  type LucideIcon,
} from 'lucide-react';
import { cx } from './cx';
import type { IconName, IconProps } from './types';

const ICONS: Record<IconName, LucideIcon> = {
  briefcase: Briefcase, 'at-sign': AtSign, camera: Camera, play: Play, 'external-link': ExternalLink, bookmark: Bookmark,
  x: X, check: Check, clock: Clock, calendar: Calendar, 'triangle-alert': TriangleAlert, 'wifi-off': WifiOff, inbox: Inbox,
  'refresh-cw': RefreshCw, 'key-round': KeyRound, cpu: Cpu, search: Search, 'chevron-down': ChevronDown, 'eye-off': EyeOff,
  link: Link, 'circle-check': CircleCheck, 'circle-x': CircleX, info: Info, radio: Radio, sun: Sun, list: List,
  'table-2': Table2, plug: Plug, copy: Copy, command: Command, 'arrow-right': ArrowRight, 'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight, 'chevron-up': ChevronUp, filter: Filter, 'corner-down-left': CornerDownLeft, settings: Settings,
  'bookmark-check': BookmarkCheck, 'sliders-horizontal': SlidersHorizontal, image: Image, plus: Plus, globe: Globe,
  monitor: Monitor, moon: Moon, download: Download, pencil: Pencil, 'rotate-ccw': RotateCcw, tag: Tag, ban: Ban, 'map-pin': MapPin, 'trending-up': TrendingUp,
  'file-text': FileText, 'trash-2': Trash2, trophy: Trophy, code: Code, 'graduation-cap': GraduationCap,
};

export function Icon({ name, size = 16, strokeWidth = 1.75, isSpinning: spin, title, className }: IconProps) {
  const Glyph = ICONS[name];
  return (
    <Glyph
      className={cx('ow-icon', spin && 'ow-spin', className)}
      size={size}
      strokeWidth={strokeWidth}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      aria-label={title}
    />
  );
}
