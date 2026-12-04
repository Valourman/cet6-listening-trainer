import type { SVGAttributes } from 'react'

export type IconSize = 'xs' | 'sm' | 'md' | 'lg'

export interface IconProps extends SVGAttributes<SVGSVGElement> {
  size?: IconSize | number
}

const SIZE_MAP: Record<IconSize, number> = {
  xs: 12,
  sm: 16,
  md: 20,
  lg: 24
}

function resolveSize(size: IconSize | number | undefined): number {
  if (typeof size === 'number') return size
  return SIZE_MAP[size ?? 'sm']
}

function StrokeIcon({
  size,
  children,
  ...rest
}: IconProps & { children: React.ReactNode }): React.JSX.Element {
  const px = resolveSize(size)
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={rest['aria-label'] ? undefined : true}
      {...rest}
    >
      {children}
    </svg>
  )
}

function SolidIcon({
  size,
  children,
  ...rest
}: IconProps & { children: React.ReactNode }): React.JSX.Element {
  const px = resolveSize(size)
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden={rest['aria-label'] ? undefined : true}
      {...rest}
    >
      {children}
    </svg>
  )
}

/* ============================================================================
 * 基础与交互图标
 * ============================================================================ */

export function CheckIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="20 6 9 17 4 12" />
    </StrokeIcon>
  )
}

export function CloseIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </StrokeIcon>
  )
}

export function PlusIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </StrokeIcon>
  )
}

export function MinusIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="5" y1="12" x2="19" y2="12" />
    </StrokeIcon>
  )
}

export function SearchIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </StrokeIcon>
  )
}

export function ExternalLinkIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </StrokeIcon>
  )
}

export function CopyIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </StrokeIcon>
  )
}

export function TrashIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </StrokeIcon>
  )
}

export function PenLineIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
    </StrokeIcon>
  )
}

export const EditIcon = PenLineIcon

export function SlidersIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </StrokeIcon>
  )
}

export function FilterIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </StrokeIcon>
  )
}

export function RefreshIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </StrokeIcon>
  )
}

export function ArrowLeftIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </StrokeIcon>
  )
}

export function ArrowRightIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </StrokeIcon>
  )
}

export function ChevronLeftIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="15 18 9 12 15 6" />
    </StrokeIcon>
  )
}

export function ChevronRightIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="9 18 15 12 9 6" />
    </StrokeIcon>
  )
}

export function ChevronDownIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="6 9 12 15 18 9" />
    </StrokeIcon>
  )
}

export function ChevronUpIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="18 15 12 9 6 15" />
    </StrokeIcon>
  )
}

export function CommandIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
    </StrokeIcon>
  )
}

export function KeyboardIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="6" y1="9" x2="6.01" y2="9" />
      <line x1="10" y1="9" x2="10.01" y2="9" />
      <line x1="14" y1="9" x2="14.01" y2="9" />
      <line x1="18" y1="9" x2="18.01" y2="9" />
      <line x1="6" y1="13" x2="6.01" y2="13" />
      <line x1="18" y1="13" x2="18.01" y2="13" />
      <line x1="10" y1="13" x2="14" y2="13" />
    </StrokeIcon>
  )
}

export function HelpCircleIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </StrokeIcon>
  )
}

/**
 * 侧栏开关图标：展开态左侧栏位实心填充 + 向左收起箭头；收起态栏位留空 + 向右展开箭头。
 * `collapsed` 缺省为 false，保持旧调用方外观兼容。
 */
export function SidebarToggleIcon({
  collapsed = false,
  ...props
}: IconProps & { collapsed?: boolean }): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
      {!collapsed && (
        <rect x="4.5" y="4.5" width="3" height="15" rx="0.75" fill="currentColor" stroke="none" opacity="0.45" />
      )}
      {collapsed ? <polyline points="13.5 9 16.5 12 13.5 15" /> : <polyline points="16.5 9 13.5 12 16.5 15" />}
    </StrokeIcon>
  )
}

/* ============================================================================
 * 状态与反馈图标
 * ============================================================================ */

export function AlertTriangleIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </StrokeIcon>
  )
}

export const WarningIcon = AlertTriangleIcon

export function AlertCircleIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </StrokeIcon>
  )
}

export function InfoIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </StrokeIcon>
  )
}

export function CheckCircleIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <polyline points="22 4 12 14.01 9 11.01" />
    </StrokeIcon>
  )
}

export function SparklesIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4L12 3z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
    </StrokeIcon>
  )
}

export function LockIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </StrokeIcon>
  )
}

export function EyeIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </StrokeIcon>
  )
}

export function EyeOffIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </StrokeIcon>
  )
}

/* ============================================================================
 * 音频与学习图标
 * ============================================================================ */

export function PlayIcon(props: IconProps): React.JSX.Element {
  return (
    <SolidIcon {...props}>
      <path d="M8 5.14v14l11-7-11-7z" />
    </SolidIcon>
  )
}

export function PauseIcon(props: IconProps): React.JSX.Element {
  return (
    <SolidIcon {...props}>
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </SolidIcon>
  )
}

export function RotateCcwIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </StrokeIcon>
  )
}

export const ReplayIcon = RotateCcwIcon
export const SkipBackSecondsIcon = RotateCcwIcon

export function RotateCwIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </StrokeIcon>
  )
}

export const SkipForwardSecondsIcon = RotateCwIcon

export function SkipPrevIcon(props: IconProps): React.JSX.Element {
  return (
    <SolidIcon {...props}>
      <rect x="5" y="5" width="2.2" height="14" rx="1" />
      <path d="M19 5.5L9.5 12 19 18.5V5.5z" />
    </SolidIcon>
  )
}

export function SkipNextIcon(props: IconProps): React.JSX.Element {
  return (
    <SolidIcon {...props}>
      <rect x="16.8" y="5" width="2.2" height="14" rx="1" />
      <path d="M5 5.5L14.5 12 5 18.5V5.5z" />
    </SolidIcon>
  )
}

export function VolumeIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </StrokeIcon>
  )
}

export function HeadphonesIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
      <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
    </StrokeIcon>
  )
}

export function RepeatIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="17 1 21 5 17 9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </StrokeIcon>
  )
}

export function FlagIcon({
  filled = false,
  size,
  ...rest
}: IconProps & { filled?: boolean }): React.JSX.Element {
  const px = resolveSize(size)
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={rest['aria-label'] ? undefined : true}
      {...rest}
    >
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <line x1="4" y1="22" x2="4" y2="15" />
    </svg>
  )
}

export function BookOpenIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </StrokeIcon>
  )
}

export function LibraryIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </StrokeIcon>
  )
}

export function TargetIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </StrokeIcon>
  )
}

export function FileTextIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
      <polyline points="10 9 9 9 8 9" />
    </StrokeIcon>
  )
}

export function BookmarkIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </StrokeIcon>
  )
}

export function BarChartIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="12" y1="20" x2="12" y2="10" />
      <line x1="18" y1="20" x2="18" y2="4" />
      <line x1="6" y1="20" x2="6" y2="16" />
    </StrokeIcon>
  )
}

export function CompassIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="10" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </StrokeIcon>
  )
}

export function SettingsIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </StrokeIcon>
  )
}

export function SunIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="4" />
      <line x1="12" y1="2" x2="12" y2="4" />
      <line x1="12" y1="20" x2="12" y2="22" />
      <line x1="4.93" y1="4.93" x2="6.34" y2="6.34" />
      <line x1="17.66" y1="17.66" x2="19.07" y2="19.07" />
      <line x1="2" y1="12" x2="4" y2="12" />
      <line x1="20" y1="12" x2="22" y2="12" />
      <line x1="4.93" y1="19.07" x2="6.34" y2="17.66" />
      <line x1="17.66" y1="6.34" x2="19.07" y2="4.93" />
    </StrokeIcon>
  )
}

export function MoonIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </StrokeIcon>
  )
}

export function MonitorIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
      <line x1="8" y1="21" x2="16" y2="21" />
      <line x1="12" y1="17" x2="12" y2="21" />
    </StrokeIcon>
  )
}

export function WaveformIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="4" y1="10" x2="4" y2="14" />
      <line x1="8" y1="6" x2="8" y2="18" />
      <line x1="12" y1="3" x2="12" y2="21" />
      <line x1="16" y1="7" x2="16" y2="17" />
      <line x1="20" y1="10" x2="20" y2="14" />
    </StrokeIcon>
  )
}

export function ClockIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15.5 14" />
    </StrokeIcon>
  )
}

/* ============================================================================
 * 10 大专项主题图标（TopicDrillPage 专属，禁止 emoji）
 * ============================================================================ */

export function GraduationCapIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M22 10L12 5 2 10l10 5 10-5z" />
      <path d="M6 12v5c0 1.66 2.69 3 6 3s6-1.34 6-3v-5" />
      <line x1="22" y1="10" x2="22" y2="16" />
    </StrokeIcon>
  )
}

export function BriefcaseIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
      <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
      <line x1="2" y1="12" x2="22" y2="12" />
    </StrokeIcon>
  )
}

export function CpuIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" />
      <line x1="9" y1="2" x2="9" y2="6" />
      <line x1="15" y1="2" x2="15" y2="6" />
      <line x1="9" y1="18" x2="9" y2="22" />
      <line x1="15" y1="18" x2="15" y2="22" />
      <line x1="2" y1="9" x2="6" y2="9" />
      <line x1="2" y1="15" x2="6" y2="15" />
      <line x1="18" y1="9" x2="22" y2="9" />
      <line x1="18" y1="15" x2="22" y2="15" />
    </StrokeIcon>
  )
}

export function LeafIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M11 20A7 7 0 0 1 4 13c0-5 5-9 16-9 0 11-4 16-9 16z" />
      <path d="M4 20c3-3 6-6 10-8" />
    </StrokeIcon>
  )
}

export function HeartPulseIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M19.5 12.572l-7.5 7.428-7.5-7.428A5 5 0 1 1 12 6.006a5 5 0 1 1 7.5 6.566z" />
      <polyline points="7 12 9.5 12 11 9.5 13 14.5 14.5 12 17 12" />
    </StrokeIcon>
  )
}

export function BrainIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M12 5a3 3 0 0 0-5.98-.36A3.5 3.5 0 0 0 3.5 8a3.5 3.5 0 0 0 .5 6.96V16a3 3 0 0 0 3 3h2v-6" />
      <path d="M12 5a3 3 0 0 1 5.98-.36A3.5 3.5 0 0 1 20.5 8a3.5 3.5 0 0 1-.5 6.96V16a3 3 0 0 1-3 3h-2v-6" />
      <line x1="12" y1="5" x2="12" y2="19" />
    </StrokeIcon>
  )
}

export function TrendingUpIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
      <polyline points="16 7 22 7 22 13" />
    </StrokeIcon>
  )
}

export function LandmarkIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="3" y1="21" x2="21" y2="21" />
      <line x1="6" y1="18" x2="6" y2="11" />
      <line x1="10" y1="18" x2="10" y2="11" />
      <line x1="14" y1="18" x2="14" y2="11" />
      <line x1="18" y1="18" x2="18" y2="11" />
      <polygon points="12 3 3 8 21 8 12 3" />
    </StrokeIcon>
  )
}

export function AtomIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="1.5" />
      <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(45 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-45 12 12)" />
    </StrokeIcon>
  )
}

export function BuildingIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="4" y="3" width="10" height="18" rx="1" />
      <path d="M14 9h5a1 1 0 0 1 1 1v11h-6" />
      <line x1="8" y1="7" x2="10" y2="7" />
      <line x1="8" y1="11" x2="10" y2="11" />
      <line x1="8" y1="15" x2="10" y2="15" />
      <line x1="17" y1="13" x2="17.01" y2="13" />
      <line x1="17" y1="17" x2="17.01" y2="17" />
    </StrokeIcon>
  )
}

/* ============================================================================
 * 本地平台与载体图标（ResourcesPage 专属，严禁远程图标）
 * ============================================================================ */

export function PlatformBilibiliIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <polyline points="7 4 10 7" />
      <polyline points="17 4 14 7" />
      <rect x="3" y="7" width="18" height="13" rx="3" />
      <line x1="9" y1="12" x2="9" y2="14.5" />
      <line x1="15" y1="12" x2="15" y2="14.5" />
    </StrokeIcon>
  )
}

export function PlatformDouyinIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M14 4v10.5a3.5 3.5 0 1 1-2.5-3.35" />
      <path d="M14 4a5 5 0 0 0 5 5" />
    </StrokeIcon>
  )
}

export function PlatformXiaohongshuIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v18H6.5A2.5 2.5 0 0 1 4 18.5v-13z" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="9" y1="12" x2="13" y2="12" />
    </StrokeIcon>
  )
}

export function PlatformYoutubeIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <rect x="2" y="5" width="20" height="14" rx="4" />
      <polygon points="10 9 16 12 10 15 10 9" />
    </StrokeIcon>
  )
}

export function PlatformPodcastIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="11" r="2" />
      <path d="M8.5 14.5a5 5 0 0 1 0-7" />
      <path d="M15.5 7.5a5 5 0 0 1 0 7" />
      <path d="M5.5 17a9 9 0 0 1 0-12" />
      <path d="M18.5 5a9 9 0 0 1 0 12" />
      <line x1="12" y1="13" x2="12" y2="21" />
    </StrokeIcon>
  )
}

export function PlatformToolIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <path d="M12 3a13 13 0 0 1 3.5 9 13 13 0 0 1-3.5 9 13 13 0 0 1-3.5-9A13 13 0 0 1 12 3z" />
    </StrokeIcon>
  )
}

export function AmbientSoundIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M4 13v-2" />
      <path d="M8 16V8" />
      <path d="M12 19V5" />
      <path d="M16 16V8" />
      <path d="M20 13v-2" />
    </StrokeIcon>
  )
}

export function FolderOpenIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2v1" />
      <path d="M3 10h16.5a1.5 1.5 0 0 1 1.45 1.88l-1.5 5.62A2 2 0 0 1 17.52 19H4.8A1.8 1.8 0 0 1 3 17.2V7z" />
    </StrokeIcon>
  )
}

/* ============================================================================
 * 做题圈点画笔图标
 * ============================================================================ */

export function HighlighterIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="m9 11-6 6v3h9l3-3" />
      <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
    </StrokeIcon>
  )
}

export function EraserIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21" />
      <path d="M22 21H7" />
      <path d="m5 11 9 9" />
    </StrokeIcon>
  )
}

export function CursorArrowIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M4 4l7.07 17 2.51-7.39L21 11.07z" />
    </StrokeIcon>
  )
}

export function SlashLineIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <line x1="5" y1="19" x2="19" y2="5" />
      <circle cx="5" cy="19" r="1.5" />
      <circle cx="19" cy="5" r="1.5" />
    </StrokeIcon>
  )
}

export function UndoIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
    </StrokeIcon>
  )
}

export function RedoIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <path d="M21 7v6h-6" />
      <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" />
    </StrokeIcon>
  )
}

export function GripVerticalIcon(props: IconProps): React.JSX.Element {
  return (
    <StrokeIcon {...props}>
      <circle cx="9" cy="5" r="1" />
      <circle cx="9" cy="12" r="1" />
      <circle cx="9" cy="19" r="1" />
      <circle cx="15" cy="5" r="1" />
      <circle cx="15" cy="12" r="1" />
      <circle cx="15" cy="19" r="1" />
    </StrokeIcon>
  )
}
