import React from 'react'
import type { ResolvedSpeaker } from './speaker'
import { cn } from '../../lib/cn'

interface SpeakerBadgeProps {
  speaker: ResolvedSpeaker | null
  className?: string
}

/**
 * 听力原文说话人角色（男声/女声/旁白）标签组件
 * 消费语义 Token，适配 Light / Dark / Studio 三套表面。
 */
export default function SpeakerBadge({
  speaker,
  className
}: SpeakerBadgeProps): React.JSX.Element | null {
  if (!speaker) return null

  const { role, label } = speaker

  const roleStyles = {
    male: 'border-line-strong bg-surface-sunken text-ink-2',
    female: 'border-accent/40 bg-accent-soft/60 text-accent',
    narrator: 'border-line bg-surface-sunken text-ink-3',
    other: 'border-line-strong bg-surface text-ink-2'
  }[role]

  return (
    <span
      className={cn(
        'mr-2 inline-flex shrink-0 select-none items-center rounded-xs border px-1.5 py-0.5 align-middle font-mono text-caption font-medium leading-none tracking-tight transition-colors',
        roleStyles,
        className
      )}
      aria-label={`说话人：${label}`}
    >
      {label}
    </span>
  )
}
