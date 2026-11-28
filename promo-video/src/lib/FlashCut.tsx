// origin: template/src/aifl/FlashCut.tsx（适配 Vox & Ink 切场光晕）
import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';

export type FlashTint = 'warm' | 'amber' | 'cobalt' | 'ink';

const TINT_GRADIENT: Record<FlashTint, string> = {
  warm: 'radial-gradient(ellipse at 50% 45%, rgba(255,248,235,0.98), rgba(255,244,224,0.55) 55%, transparent 80%)',
  amber: 'radial-gradient(ellipse at 50% 50%, rgba(255,229,158,0.92), rgba(245,158,11,0.42) 52%, transparent 80%)',
  cobalt: 'radial-gradient(ellipse at 50% 48%, rgba(232,240,248,0.96), rgba(29,79,122,0.35) 55%, transparent 82%)',
  ink: 'radial-gradient(ellipse at 50% 50%, rgba(19,17,14,0.92), rgba(11,17,28,0.55) 60%, transparent 88%)',
};

/** 跨镜头硬切瞬态光晕（通常前置 cut - 5 帧、持续 10 帧） */
export const FlashCut: React.FC<{
  duration?: number;
  tint?: FlashTint;
  peakOpacity?: number;
}> = ({ duration = 10, tint = 'warm', peakOpacity = 0.85 }) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [0, duration * 0.4, duration], [0, peakOpacity, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        opacity: o,
        background: TINT_GRADIENT[tint],
      }}
    />
  );
};
