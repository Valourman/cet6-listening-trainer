// origin: template/src/aifl/Caption.tsx（适配 Vox & Ink 双语/信息条字幕）
import React from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { DARK_INK, EDITORIAL, FONTS, STUDIO } from '../theme';

export type CaptionMode = 'light' | 'dark' | 'studio';

/**
 * 屏幕空间叙事字幕条：支持 Editorial 亮场 / Dark Ink 暗墨场 / Studio 琥珀暗场。
 * 同时支持主文案 `text` 与可选副标 `subtext`（用于双语或节拍标签）。
 */
export const Caption: React.FC<{
  text: string;
  duration: number;
  bottom?: number;
  subtext?: string;
  mode?: CaptionMode;
  fontSize?: number;
  accentColor?: string;
  textColor?: string;
}> = ({
  text,
  duration,
  bottom = 64,
  subtext,
  mode = 'light',
  fontSize = 34,
  accentColor,
  textColor,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fade = Math.max(8, Math.round((8 * fps) / 30));
  const inT = interpolate(frame, [0, fade], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const outT = interpolate(frame, [Math.max(fade, duration - fade), duration], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const palette =
    mode === 'studio' ? STUDIO : mode === 'dark' ? DARK_INK : EDITORIAL;
  const dotColor = accentColor ?? palette.accent;
  const fgColor = textColor ?? palette.ink2;
  const bgPill =
    mode === 'light'
      ? 'rgba(253, 251, 247, 0.86)'
      : mode === 'studio'
        ? 'rgba(11, 17, 28, 0.78)'
        : 'rgba(19, 17, 14, 0.82)';

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        opacity: inT * outT,
        transform: `translateY(${(1 - inT) * 8}px)`,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 14,
          padding: '9px 22px',
          borderRadius: 999,
          backgroundColor: bgPill,
          border: `1px solid ${palette.line}`,
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          boxShadow: '0 8px 24px rgba(15, 13, 10, 0.08)',
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: 2,
            background: dotColor,
            display: 'inline-block',
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontFamily: FONTS.sans,
            fontSize,
            fontWeight: 600,
            letterSpacing: '0.08em',
            color: fgColor,
          }}
        >
          {text}
        </span>
        {subtext ? (
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: Math.max(14, Math.round(fontSize * 0.72)),
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: dotColor,
              paddingLeft: 10,
              borderLeft: `1px solid ${palette.line}`,
            }}
          >
            {subtext}
          </span>
        ) : null}
      </div>
    </div>
  );
};
