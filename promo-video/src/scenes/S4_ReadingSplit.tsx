import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
} from 'remotion';
import { EDITORIAL, FONTS, MOTION_TOKENS } from '../theme';
import { useFrame30 } from '../timeline';

export const S4_DEFAULTS = {
  pill1: '79 套阅读真题库',
  pill2: '左文右题 · 同屏对照',
  pill3: '段落证据 · 一键高亮定位',
  sub1: '真题原文持续可读 · 不离视野',
  sub2: '题干与段落同步对照 · 告别翻页',
  sub3: '精准定位答题句 · 复盘一目了然',
  captionText: '79 套双栏精读 · 原文证据一键高亮联动',
  captionSubtext: 'SPLIT READING',
  accentColor: EDITORIAL.accent,
  captionSize: MOTION_TOKENS.subtitleSizeMain,
  duration: 135,
} as const;

export type S4Props = Partial<{
  pill1: string;
  pill2: string;
  pill3: string;
  sub1: string;
  sub2: string;
  sub3: string;
  captionText: string;
  captionSubtext: string;
  accentColor: string;
  captionSize: number;
  duration: number;
}>;

const CL = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const PillIcon: React.FC<{ kind: 'book' | 'split' | 'pin'; color: string }> = ({
  kind,
  color,
}) => (
  <div
    style={{
      width: 52,
      height: 52,
      borderRadius: 26,
      background: EDITORIAL.accentSoft,
      border: `1.5px solid ${color}`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    }}
  >
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      {kind === 'book' && (
        <path
          d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Zm16 0A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 22V5.5Z"
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {kind === 'split' && (
        <path
          d="M4 5h16v14H4V5Zm8 0v14"
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {kind === 'pin' && (
        <path
          d="M5 13l4 4L19 7"
          stroke={color}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  </div>
);

export const S4_ReadingSplit: React.FC<S4Props> = (props) => {
  const cfg = { ...S4_DEFAULTS, ...props };
  const frame = useFrame30();

  // 0–135f（4.5s, B28–B37）：最后 20f（115–135f）真静止呼吸
  const activeFrame = Math.min(frame, 115);

  // 文档左停：6–30f 滑出驻留，仅露左侧约 38–42% 宽（translateX -42% + scale 0.92）
  const park = interpolate(activeFrame, [6, 30], [0, 1], {
    easing: Easing.inOut(Easing.cubic),
    ...CL,
  });

  // 常驻缓慢自动滚动（2 个整数周期，末帧归位稳定）
  const scrollProg = activeFrame / 115;
  const scrollCycle = (scrollProg * 2) % 1;
  const scrollY = -Math.sin(scrollCycle * Math.PI) * 34;

  // 三张药丸严格按 B30 / B32 / B34 拍点错峰发牌（local 30f / 60f / 90f）
  const dealStarts = [30, 60, 90] as const;
  const pills: Array<{
    title: string;
    sub: string;
    icon: 'book' | 'split' | 'pin';
  }> = [
    { title: cfg.pill1, sub: cfg.sub1, icon: 'book' },
    { title: cfg.pill2, sub: cfg.sub2, icon: 'split' },
    { title: cfg.pill3, sub: cfg.sub3, icon: 'pin' },
  ];

  // 底部高对比字幕
  const capIn = interpolate(frame, [10, 20], [0, 1], CL);
  const capOut = interpolate(frame, [124, 134], [1, 0], CL);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: EDITORIAL.canvas,
        overflow: 'hidden',
        fontFamily: FONTS.sans,
      }}
    >
      {/* 左侧双栏阅读真机页面容器：正视可读性优先机位（Q6/Q10：保留左安全边距≥56px，完整入镜不裁切） */}
      <div
        style={{
          position: 'absolute',
          left: 240,
          top: 96,
          width: 1440,
          height: 810,
          transformOrigin: '0% 50%',
          transform: `translateX(${lerp(0, -184, park).toFixed(2)}px) scale(${lerp(1, 0.56, park).toFixed(4)})`,
          borderRadius: 20,
          backgroundColor: EDITORIAL.surface,
          border: `1.5px solid ${EDITORIAL.line}`,
          boxShadow: '0 24px 70px rgba(31, 28, 24, 0.14)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: '100%',
            height: 880,
            transform: `translateY(${scrollY.toFixed(2)}px)`,
          }}
        >
          <Img
            src={staticFile('textures/reading-split.png')}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        </div>
      </div>

      {/* 右侧按 B30 / B32 / B34 错峰发牌的三张「题干证据药丸」 */}
      <div
        style={{
          position: 'absolute',
          left: 930,
          top: 170,
          width: 900,
          display: 'flex',
          flexDirection: 'column',
          gap: 36,
        }}
      >
        {pills.map((pill, idx) => {
          const start = dealStarts[idx];
          // 透明度快入（6f outQuad）+ 位移过冲落定（11f outBack）
          const op = interpolate(activeFrame, [start, start + 6], [0, 1], {
            easing: Easing.out(Easing.quad),
            ...CL,
          });
          const backT = interpolate(activeFrame, [start, start + 11], [0, 1], {
            easing: Easing.out(Easing.back(1.6)),
            ...CL,
          });
          const ty = lerp(24, 0, backT);
          const sc = lerp(0.94, 1, backT);

          // 药丸落定后，下方辅助说明逐词/渐进加深（保持 ≥32px 清晰可读）
          const subT = interpolate(activeFrame, [start + 8, start + 24], [0, 1], {
            easing: Easing.out(Easing.cubic),
            ...CL,
          });

          return (
            <div
              key={pill.title}
              style={{
                opacity: op,
                transform: `translateY(${ty.toFixed(2)}px) scale(${sc.toFixed(4)})`,
                transformOrigin: 'left center',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 22,
                  padding: '22px 32px',
                  borderRadius: 999,
                  backgroundColor: EDITORIAL.surface,
                  border: `1.5px solid ${EDITORIAL.line}`,
                  boxShadow: '0 14px 38px rgba(31, 28, 24, 0.10)',
                }}
              >
                <PillIcon kind={pill.icon} color={cfg.accentColor} />
                <div
                  style={{
                    fontSize: 40,
                    fontWeight: 700,
                    color: EDITORIAL.ink,
                    letterSpacing: '0.02em',
                  }}
                >
                  {pill.title}
                </div>
                <div
                  style={{
                    marginLeft: 'auto',
                    fontFamily: FONTS.mono,
                    fontSize: 32,
                    fontWeight: 700,
                    color: cfg.accentColor,
                  }}
                >
                  0{idx + 1}
                </div>
              </div>

              <div
                style={{
                  paddingLeft: 34,
                  fontSize: 32,
                  fontWeight: 600,
                  color: EDITORIAL.ink2,
                  opacity: 0.25 + 0.75 * subT,
                  transform: `translateY(${(1 - subT) * 6}px)`,
                }}
              >
                {pill.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* 底部高对比主叙事字幕（Q11：≥56px + scrim） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 42,
          display: 'flex',
          justifyContent: 'center',
          opacity: capIn * capOut,
          transform: `translateY(${(1 - capIn) * 10}px)`,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 18,
            padding: '14px 34px',
            borderRadius: 999,
            backgroundColor: 'rgba(253, 251, 247, 0.94)',
            border: `1.5px solid ${EDITORIAL.line}`,
            boxShadow: '0 14px 36px rgba(15, 13, 10, 0.14)',
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: 3,
              background: cfg.accentColor,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: cfg.captionSize,
              fontWeight: 700,
              color: EDITORIAL.ink,
              letterSpacing: '0.03em',
            }}
          >
            {cfg.captionText}
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 32,
              fontWeight: 700,
              color: cfg.accentColor,
              paddingLeft: 16,
              borderLeft: `1.5px solid ${EDITORIAL.line}`,
            }}
          >
            {cfg.captionSubtext}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
