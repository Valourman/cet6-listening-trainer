// origin: template/src/aifl/DigitRoll.tsx（适配 Vox & Ink 主题）
import React from 'react';
import { interpolate, Easing } from 'remotion';
import { EDITORIAL, FONTS } from '../theme';
import { useFrame30 } from '../timeline';

const DIGITS = '0123456789';

/** 机械里程表式数字滚动组件（等宽 tabular-nums） */
export const DigitRoll: React.FC<{
  value: string;
  delay?: number;
  durationPerDigit?: number;
  stagger?: number;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string;
}> = ({
  value,
  delay = 0,
  durationPerDigit = 22,
  stagger = 4,
  fontSize = 30,
  fontFamily = FONTS.mono,
  fontWeight = 600,
  color = EDITORIAL.accent,
}) => {
  const frame = useFrame30();
  const lineH = fontSize * 1.15;

  return (
    <span
      style={{
        display: 'inline-flex',
        overflow: 'hidden',
        height: lineH,
        verticalAlign: 'bottom',
        fontFamily,
        fontWeight,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {value.split('').map((ch, i) => {
        const target = DIGITS.indexOf(ch);
        if (target < 0) {
          return (
            <span
              key={`${i}-${ch}`}
              style={{
                fontSize,
                lineHeight: `${lineH}px`,
                color,
                fontFamily,
                fontWeight,
              }}
            >
              {ch}
            </span>
          );
        }
        const t = interpolate(
          frame,
          [delay + i * stagger, delay + i * stagger + durationPerDigit],
          [0, 1],
          {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
            easing: Easing.bezier(0.25, 0.8, 0.25, 1),
          },
        );
        const offset = (10 + target) * t * lineH;
        return (
          <span key={`${i}-${ch}`} style={{ display: 'inline-block', height: lineH }}>
            <span style={{ display: 'block', transform: `translateY(${-offset}px)` }}>
              {(DIGITS + DIGITS).split('').map((d, j) => (
                <span
                  key={j}
                  style={{
                    display: 'block',
                    fontSize,
                    lineHeight: `${lineH}px`,
                    color,
                    fontFamily,
                    fontWeight,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {d}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
};
