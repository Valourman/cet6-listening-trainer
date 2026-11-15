import React from 'react'
import type { ResolvedSpeaker } from './speaker'
import { cn } from '../../lib/cn'

interface SpeakerBadgeProps {
  speaker: ResolvedSpeaker | null
  className?: string
}

/**
 * 听力原文说话人角色（男声/女声/旁白）标签组件
 */
export default function SpeakerBadge({
  speaker,
  className
}: SpeakerBadgeProps): React.JSX.Element | null {
  if (!speaker) return null

  const { role, label } = speaker

  const roleStyles = {
    male: 'bg-sky-50 text-sky-700 border-sky-200/90 shadow-[0_1px_2px_rgba(3,105,161,0.06)]',
    female: 'bg-rose-50 text-rose-700 border-rose-200/90 shadow-[0_1px_2px_rgba(190,18,60,0.06)]',
    narrator: 'bg-surface-sunken text-ink-3 border-line',
    other: 'bg-slate-100 text-slate-700 border-slate-200'
  }[role]

  return (
    <span
      className={cn(
        'mr-2 inline-flex shrink-0 items-center select-none rounded-[5px] border px-1.5 py-0.5 text-[11px] font-medium leading-none align-middle tracking-tight transition-colors',
        roleStyles,
        className
      )}
      aria-label={`说话人：${label}`}
    >
      {label}
    </span>
  )
}
