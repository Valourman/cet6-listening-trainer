import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
} from 'remotion';
import { PageCam } from '../lib/PageCam';
import { EDITORIAL, FONTS, STUDIO } from '../theme';
import { getShotById, useFrame30 } from '../timeline';

export const S9_DEFAULTS = {
  brandTitle: '声墨四六级',
  brandEn: 'Vox & Ink',
  tagline: '纯本地 · 零广告 · 全开源',
  ctaUrl: 'github.com/vox-ink/cet6-listening-trainer · v0.2.0',
  accentColor: EDITORIAL.accent,
  duration: getShotById('S9_KeynoteFinale').duration,
};

export type S9KeynoteFinaleProps = Partial<typeof S9_DEFAULTS>;

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const FLY_EASE = Easing.bezier(0.34, 1.4, 0.44, 1); // y1 > 1 真过冲
const CRANE_EASE = Easing.bezier(0.3, 0, 0.2, 1);

type FlyEl = {
  key: string;
  label: string;
  file: string;
  w: number;
  h: number;
  cx: number;
  cy: number;
  scale: number;
  rot: number;
  dx: number;
  dy: number;
  radius: number;
  cue: number;
};

// 全片 8 大代表功能元素，render order = cue order（后到者叠上）
const FLY_ELEMENTS: readonly FlyEl[] = [
  {
    key: 'library',
    label: '86 套历年真题',
    file: 'library-light.png',
    w: 440,
    h: 248,
    cx: 280,
    cy: 210,
    scale: 0.74,
    rot: -4,
    dx: -480,
    dy: -220,
    radius: 16,
    cue: 8,
  },
  {
    key: 'studio',
    label: 'Studio 琥珀精听',
    file: 'player-studio.png',
    w: 440,
    h: 275,
    cx: 1650,
    cy: 210,
    scale: 0.74,
    rot: 3.5,
    dx: 480,
    dy: -220,
    radius: 16,
    cue: 13,
  },
  {
    key: 'reading',
    label: '79 套双栏精读',
    file: 'reading-split.png',
    w: 440,
    h: 275,
    cx: 235,
    cy: 540,
    scale: 0.72,
    rot: -3,
    dx: -500,
    dy: 0,
    radius: 16,
    cue: 18,
  },
  {
    key: 'writing',
    label: '140 套写译 AI',
    file: 'writing-translation.png',
    w: 440,
    h: 275,
    cx: 1685,
    cy: 540,
    scale: 0.72,
    rot: 3,
    dx: 500,
    dy: 0,
    radius: 16,
    cue: 23,
  },
  {
    key: 'vocab',
    label: '3.79 万 SM-2 词典',
    file: 'vocab-center.png',
    w: 420,
    h: 262,
    cx: 285,
    cy: 875,
    scale: 0.74,
    rot: 2.5,
    dx: -440,
    dy: 280,
    radius: 16,
    cue: 28,
  },
  {
    key: 'mock',
    label: '710 分全真模考',
    file: 'mock-exam.png',
    w: 420,
    h: 262,
    cx: 1635,
    cy: 875,
    scale: 0.74,
    rot: -2.5,
    dx: 440,
    dy: 280,
    radius: 16,
    cue: 33,
  },
  {
    key: 'radar',
    label: '四维能力雷达',
    file: 'stats-radar.png',
    w: 390,
    h: 244,
    cx: 960,
    cy: 135,
    scale: 0.68,
    rot: -1.5,
    dx: 0,
    dy: -280,
    radius: 14,
    cue: 38,
  },
  {
    key: 'cmd',
    label: 'Ctrl+K & Alt+P',
    file: 'command-palette.png',
    w: 390,
    h: 244,
    cx: 960,
    cy: 950,
    scale: 0.68,
    rot: 1.5,
    dx: 0,
    dy: 280,
    radius: 14,
    cue: 43,
  },
];

// 20 颗确定性金尘（全参数 index 派生，严禁 Math.random）
const GOLD_DUST = Array.from({ length: 20 }, (_, i) => ({
  x: (i * 439 + 137) % 1920,
  y0: (i * 613 + 271) % 1080,
  rise: 0.32 + (i % 5) * 0.1,
  swayAmp: 8 + (i % 4) * 5,
  swayFreq: 0.02 + (i % 3) * 0.008,
  phase: (i * 0.83) % (Math.PI * 2),
  size: 2.2 + (i % 3) * 0.6,
  opacity: 0.18 + ((i * 7) % 5) * 0.05,
}));

export const S9_KeynoteFinale: React.FC<S9KeynoteFinaleProps> = (props) => {
  const cfg = { ...S9_DEFAULTS, ...props };
  const frame = useFrame30();

  // 背景页 24f 内 blur 0->14 化作景深
  const bgBlur = interpolate(frame, [0, 24], [0, 14], {
    ...CLAMP,
    easing: Easing.bezier(0.4, 0, 0.4, 1),
  });

  // 字标在 B72 (f60) 砸定，前排元素退后让位
  const recede = interpolate(frame, [56, 66], [0, 1], CLAMP);

  // crane 运镜：前 55f 落机位 (4°->0, scale 1.06->1)，55-90f 缓推 +0.025，90-180f 整整 3.0s 真静止
  const craneT = interpolate(frame, [0, 55], [0, 1], {
    ...CLAMP,
    easing: CRANE_EASE,
  });
  const pushT = interpolate(frame, [55, 90], [0, 1], CLAMP);
  const camScale = 1.06 - 0.06 * craneT + 0.025 * pushT;
  const camTilt = 4 * (1 - craneT);

  // 发布会氛围 1：开场光带扫过
  const sweepX = interpolate(frame, [2, 16], [-700, 2020], {
    ...CLAMP,
    easing: Easing.bezier(0.4, 0, 0.6, 1),
  });
  const sweepOpacity = interpolate(frame, [2, 6, 12, 16], [0, 0.14, 0.14, 0], CLAMP);

  // 发布会氛围 2：字标背后舞台光
  const stageLight = interpolate(frame, [56, 64, 74], [0, 0.52, 0.28], CLAMP);
  const vignette = interpolate(frame, [56, 70], [0, 0.12], CLAMP);

  // 中央 rule 长出与延长线射出淡去
  const rule = interpolate(frame, [70, 82], [0, 1], {
    ...CLAMP,
    easing: CRANE_EASE,
  });
  const ruleExt = interpolate(frame, [70, 78], [0, 1], {
    ...CLAMP,
    easing: CRANE_EASE,
  });
  const ruleExtFade = interpolate(frame, [78, 86], [1, 0], CLAMP);

  // 字距呼吸（74-82f），90f 后完全真静止
  const wordSpacing = interpolate(frame, [74, 82], [-0.01, 0.015], {
    ...CLAMP,
    easing: CRANE_EASE,
  });

  const tagOp = interpolate(frame, [76, 88], [0, 1], CLAMP);
  const letters = cfg.brandTitle.split('');

  // 金尘在 f90 后渐稳为定格光斑，保障 90-180f 3.0s 真静止
  const dustFrame = Math.min(frame, 90);

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas, overflow: 'hidden' }}>
      {/* crane 运镜容器 */}
      <AbsoluteFill
        style={{
          transform: `perspective(1400px) rotateX(${camTilt}deg) scale(${camScale})`,
          transformOrigin: '50% 48%',
        }}
      >
        <PageCam
          src="textures/library-light.png"
          pageW={1920}
          pageH={1080}
          backgroundColor={EDITORIAL.canvas}
          blur={bgBlur}
          keys={[{ frame: 0, cx: 960, cy: 560, zoom: 0.9 }]}
        />
        {/* 暖纸径向 scrim */}
        <AbsoluteFill
          style={{
            background:
              'radial-gradient(1200px 760px at 50% 48%, rgba(248,245,238,0.88), rgba(248,245,238,0.68) 60%, rgba(248,245,238,0.45))',
            pointerEvents: 'none',
          }}
        />

        {/* 8 大功能元素四方飞入合影 */}
        <AbsoluteFill style={{ pointerEvents: 'none' }}>
          {FLY_ELEMENTS.map((el) => {
            if (frame < el.cue) return null;
            const t = interpolate(frame, [el.cue, el.cue + 14], [0, 1], {
              ...CLAMP,
              easing: FLY_EASE,
            });
            const opacity = interpolate(frame, [el.cue, el.cue + 4], [0, 1], CLAMP);
            const x = el.dx * (1 - t);
            const y = el.dy * (1 - t);
            const rot = el.rot * (2 - t);
            const scale = el.scale * (1.12 - 0.12 * t);
            const air = Math.max(0, 1 - t);
            const shadow =
              air > 0.01
                ? `0 ${12 + 26 * air}px ${26 + 44 * air}px rgba(31,28,24,${0.18 + 0.1 * air})`
                : '0 12px 28px rgba(31,28,24,0.16), 0 2px 8px rgba(31,28,24,0.08)';
            const settledOpacity = opacity * (1 - 0.14 * recede);
            const saturate = 1 - 0.1 * recede;

            const linT = interpolate(frame, [el.cue, el.cue + 14], [0, 1], CLAMP);
            const showGhost = linT > 0.05 && linT < 0.95;
            const glow = interpolate(frame, [el.cue + 14, el.cue + 20], [0.35, 0], CLAMP);
            const showGlow = frame >= el.cue + 14 && frame < el.cue + 20;
            const glowR = el.w * el.scale * 0.55;

            return (
              <div key={el.key}>
                {showGhost ? (
                  <div
                    style={{
                      position: 'absolute',
                      left: el.cx - el.w / 2,
                      top: el.cy - el.h / 2,
                      width: el.w,
                      height: el.h,
                      transform: `translate(${x + el.dx * 0.08}px, ${y + el.dy * 0.08}px) rotate(${rot}deg) scale(${scale})`,
                      transformOrigin: 'center center',
                      borderRadius: el.radius,
                      overflow: 'hidden',
                      opacity: 0.22 * Math.max(0, 1 - linT),
                      filter: 'blur(8px)',
                    }}
                  >
                    <Img
                      src={staticFile(`textures/${el.file}`)}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </div>
                ) : null}

                <div
                  style={{
                    position: 'absolute',
                    left: el.cx - el.w / 2,
                    top: el.cy - el.h / 2,
                    width: el.w,
                    height: el.h,
                    transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${scale})`,
                    transformOrigin: 'center center',
                    borderRadius: el.radius,
                    overflow: 'hidden',
                    border: `2px solid ${EDITORIAL.line}`,
                    background: EDITORIAL.surface,
                    boxShadow: shadow,
                    opacity: settledOpacity,
                    filter: `saturate(${saturate})`,
                  }}
                >
                  <Img
                    src={staticFile(`textures/${el.file}`)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  {/* 功能角标 */}
                  <div
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: 10,
                      padding: '4px 12px',
                      borderRadius: 8,
                      background: 'rgba(253, 251, 247, 0.94)',
                      border: `1px solid ${EDITORIAL.line}`,
                      fontFamily: FONTS.sans,
                      fontSize: 18,
                      fontWeight: 700,
                      color: EDITORIAL.ink,
                      boxShadow: '0 4px 12px rgba(31,28,24,0.10)',
                    }}
                  >
                    {el.label}
                  </div>
                </div>

                {showGlow ? (
                  <div
                    style={{
                      position: 'absolute',
                      left: el.cx - glowR,
                      top: el.cy - glowR,
                      width: glowR * 2,
                      height: glowR * 2,
                      borderRadius: '50%',
                      background: `radial-gradient(circle, rgba(245, 158, 11, 0.85), rgba(245, 158, 11, 0) 70%)`,
                      opacity: glow,
                      mixBlendMode: 'multiply',
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </AbsoluteFill>
      </AbsoluteFill>

      {/* 发布会氛围 3：20 颗确定性金尘 */}
      <AbsoluteFill style={{ pointerEvents: 'none' }}>
        {GOLD_DUST.map((d, i) => {
          const y = (((d.y0 - dustFrame * d.rise) % 1080) + 1080) % 1080;
          const x = d.x + Math.sin(dustFrame * d.swayFreq + d.phase) * d.swayAmp;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: x,
                top: y,
                width: d.size,
                height: d.size,
                borderRadius: '50%',
                background: STUDIO.accent,
                opacity: d.opacity,
              }}
            />
          );
        })}
      </AbsoluteFill>

      {/* 开场光带扫过 */}
      {sweepOpacity > 0 ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'overlay' }}>
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: sweepX - 300,
              width: 600,
              background:
                'linear-gradient(90deg, rgba(255,244,224,0), rgba(255,244,224,1) 50%, rgba(255,244,224,0))',
              opacity: sweepOpacity,
            }}
          />
        </AbsoluteFill>
      ) : null}

      {/* 字标背后舞台光 */}
      {stageLight > 0 ? (
        <AbsoluteFill
          style={{
            pointerEvents: 'none',
            background:
              'radial-gradient(820px 420px at 960px 510px, rgba(253,251,247,0.98), rgba(248,245,238,0.82) 55%, rgba(248,245,238,0) 80%)',
            opacity: stageLight,
          }}
        />
      ) : null}

      {/* 极克制暗角 */}
      {vignette > 0 ? (
        <AbsoluteFill
          style={{
            pointerEvents: 'none',
            background:
              'radial-gradient(1400px 900px at 50% 50%, rgba(31,28,24,0) 58%, rgba(31,28,24,0.55) 100%)',
            opacity: vignette,
          }}
        />
      ) : null}

      {/* 中央品牌字标定格（>=3.0s 呼吸感真静止） */}
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' }}>
        <div
          style={{
            textAlign: 'center',
            padding: '44px 72px',
            borderRadius: 28,
            background: `rgba(253, 251, 247, ${0.88 * recede})`,
            boxShadow: recede > 0.1 ? '0 28px 90px rgba(31, 28, 24, 0.14)' : 'none',
            border: recede > 0.1 ? `1.5px solid rgba(223, 217, 204, ${recede})` : 'none',
          }}
        >
          {/* 主字标 letterpress 逐字登场 */}
          <div
            style={{
              fontFamily: FONTS.serif,
              fontSize: 112,
              fontWeight: 700,
              color: EDITORIAL.ink,
              letterSpacing: `${wordSpacing}em`,
              display: 'flex',
              justifyContent: 'center',
              lineHeight: 1.1,
            }}
          >
            {letters.map((ch, i) => {
              const delay = Math.round(56 + i * 2);
              const t = interpolate(frame, [delay, delay + 8], [0, 1], {
                ...CLAMP,
                easing: Easing.bezier(0.2, 0.75, 0.3, 1),
              });
              return (
                <span
                  key={i}
                  style={{
                    opacity: t,
                    transform: `translateY(${(1 - t) * 26}px) scale(${1.32 - 0.32 * t})`,
                    filter: `blur(${(1 - t) * 8}px)`,
                    display: 'inline-block',
                    whiteSpace: 'pre',
                  }}
                >
                  {ch}
                </span>
              );
            })}
          </div>

          {/* 英文品牌副标 */}
          <div
            style={{
              fontFamily: FONTS.display,
              fontSize: 46,
              fontStyle: 'italic',
              color: cfg.accentColor,
              marginTop: 8,
              opacity: tagOp,
            }}
          >
            {cfg.brandEn}
          </div>

          {/* 中心金线 + 190px 延长线 */}
          <div style={{ position: 'relative', height: 6, width: 280, margin: '26px auto 0' }}>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: 3,
                background: STUDIO.accent,
                transform: `scaleX(${rule})`,
              }}
            />
            {ruleExt > 0 && ruleExtFade > 0 ? (
              <>
                <div
                  style={{
                    position: 'absolute',
                    top: 2.5,
                    height: 1.5,
                    right: '100%',
                    width: 190 * ruleExt,
                    background: STUDIO.accent,
                    opacity: ruleExtFade,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: 2.5,
                    height: 1.5,
                    left: '100%',
                    width: 190 * ruleExt,
                    background: STUDIO.accent,
                    opacity: ruleExtFade,
                  }}
                />
              </>
            ) : null}
          </div>

          {/* 核心传播句 + 开源 URL（>=32px 满足 Q11） */}
          <div
            style={{
              fontFamily: FONTS.sans,
              fontSize: 38,
              fontWeight: 700,
              color: EDITORIAL.ink,
              marginTop: 26,
              opacity: tagOp,
              letterSpacing: '0.06em',
            }}
          >
            {cfg.tagline}
          </div>
          <div
            style={{
              fontFamily: FONTS.mono,
              fontSize: 32,
              fontWeight: 600,
              color: cfg.accentColor,
              marginTop: 14,
              opacity: tagOp,
            }}
          >
            {cfg.ctaUrl}
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
