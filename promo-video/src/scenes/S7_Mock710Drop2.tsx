import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  interpolateColors,
  staticFile,
} from 'remotion';
import { Caption } from '../lib/Caption';
import { FONTS, MOTION_TOKENS, STUDIO } from '../theme';
import { f30, getShotById, useFrame30 } from '../timeline';

export const S7_DEFAULTS = {
  scoreValue: '710',
  scoreSub: '全真模考体系 · 四维能力实时雷达',
  radarLabels: ['听力 249', '阅读 249', '翻译 106', '写作 106'] as readonly string[],
  captionText: '710 分全真模考 · 听读写译四维能力雷达',
  amberColor: STUDIO.accent,
  duration: getShotById('S7_Mock710Drop2').duration,
};

export type S7Mock710Drop2Props = Partial<typeof S7_DEFAULTS>;

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// Odometer 命门参数（对齐 odometer-digit-roll.md）
const ROW = 210;
const DW = 132;
const FS = 190;
const SPIN = 0.85;
const START_DECEL = 10;
const STAGGER = 6;
const DECEL_DUR = 14;
const BOUNCE_DUR = 5;

// 纯帧位置函数：位 i 在 START_DECEL + i*STAGGER 开始 14f 减速至 T+0.5 过冲半格，再 5f 弹回锁定
// 位 0/1/2 分别于 29f / 35f / 41f 锁定，验收帧 f848 (局部 38f) 正处于最后一位锁定脉冲高潮！
const posAt = (f: number, i: number, targetDigit: number): number => {
  const s = START_DECEL + i * STAGGER;
  const p0 = SPIN * s;
  const T = Math.ceil((p0 + 6 - targetDigit) / 10) * 10 + targetDigit;
  if (f < s) return SPIN * Math.max(f, 0);
  if (f < s + DECEL_DUR) {
    return interpolate(f, [s, s + DECEL_DUR], [p0, T + 0.5], {
      ...CLAMP,
      easing: Easing.out(Easing.cubic),
    });
  }
  if (f < s + DECEL_DUR + BOUNCE_DUR) {
    return interpolate(f, [s + DECEL_DUR, s + DECEL_DUR + BOUNCE_DUR], [T + 0.5, T], {
      ...CLAMP,
      easing: Easing.out(Easing.cubic),
    });
  }
  return T;
};

const Strip: React.FC<{ pos: number; color: string; opacity?: number; dy?: number }> = ({
  pos,
  color,
  opacity = 1,
  dy = 0,
}) => (
  <div
    style={{
      position: 'absolute',
      left: 0,
      top: 0,
      width: DW,
      transform: `translateY(${-(pos % 10) * ROW + dy}px)`,
      opacity,
    }}
  >
    {Array.from({ length: 20 }).map((_, k) => (
      <div
        key={k}
        style={{
          width: DW,
          height: ROW,
          lineHeight: `${ROW}px`,
          textAlign: 'center',
          fontSize: FS,
          fontWeight: 800,
          fontFamily: FONTS.sans,
          fontVariantNumeric: 'tabular-nums',
          color,
        }}
      >
        {k % 10}
      </div>
    ))}
  </div>
);

const DigitReel: React.FC<{
  frame: number;
  i: number;
  digit: number;
  color: string;
}> = ({ frame, i, digit, color }) => {
  const pos = posAt(frame, i, digit);
  const speed = Math.abs(pos - posAt(frame - 1, i, digit));
  const gate = interpolate(speed, [0.06, 0.5], [0, 1], CLAMP);

  return (
    <div style={{ position: 'relative', width: DW, height: ROW, overflow: 'hidden' }}>
      {gate > 0.001 && (
        <>
          <Strip pos={pos} color={color} opacity={0.25 * gate} dy={ROW * 0.5} />
          <Strip pos={pos} color={color} opacity={0.12 * gate} dy={-ROW * 0.5} />
        </>
      )}
      <Strip pos={pos} color={color} />
    </div>
  );
};

// 四维能力雷达图（听力、阅读、翻译、写作）
const RADAR_VALUES = [0.92, 0.89, 0.86, 0.88] as const;

const RadarChart: React.FC<{
  progress: number;
  labels: readonly string[];
  amberColor: string;
}> = ({ progress, labels, amberColor }) => {
  const cx = 250;
  const cy = 230;
  const maxR = 148;
  // 顺时针四象限：上(听力)、右(阅读)、下(翻译)、左(写作)
  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ] as const;

  const polyPoints = dirs
    .map(([dx, dy], idx) => {
      const r = maxR * RADAR_VALUES[idx] * progress;
      return `${cx + dx * r},${cy + dy * r}`;
    })
    .join(' ');

  const labelCoords = [
    { x: cx, y: cy - maxR - 36, anchor: 'middle' as const },
    { x: cx + maxR + 24, y: cy + 10, anchor: 'start' as const },
    { x: cx, y: cy + maxR + 48, anchor: 'middle' as const },
    { x: cx - maxR - 24, y: cy + 10, anchor: 'end' as const },
  ];

  return (
    <div style={{ position: 'relative', width: 700, height: 480 }}>
      <svg
        width="700"
        height="480"
        viewBox="-100 0 700 480"
        style={{ overflow: 'visible' }}
      >
        {/* 同心网格菱形 */}
        {[0.33, 0.66, 1].map((scale) => {
          const pts = dirs
            .map(([dx, dy]) => `${cx + dx * maxR * scale},${cy + dy * maxR * scale}`)
            .join(' ');
          return (
            <polygon
              key={scale}
              points={pts}
              fill="none"
              stroke={STUDIO.line}
              strokeWidth="1.5"
            />
          );
        })}
        {/* 十字轴线 */}
        <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke={STUDIO.line} strokeWidth="1.5" />
        <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke={STUDIO.line} strokeWidth="1.5" />

        {/* 能力数据多边形 */}
        <polygon
          points={polyPoints}
          fill="rgba(245, 158, 11, 0.24)"
          stroke={amberColor}
          strokeWidth="3.5"
          strokeLinejoin="round"
        />

        {/* 四个顶点光点 */}
        {dirs.map(([dx, dy], idx) => {
          const r = maxR * RADAR_VALUES[idx] * progress;
          return (
            <circle
              key={idx}
              cx={cx + dx * r}
              cy={cy + dy * r}
              r={6}
              fill={STUDIO.accentGlow}
              stroke={amberColor}
              strokeWidth={2.5}
            />
          );
        })}

        {/* 四维文字标签（>=32px 满足 Q11） */}
        {dirs.map((_, idx) => (
          <text
            key={idx}
            x={labelCoords[idx].x}
            y={labelCoords[idx].y}
            textAnchor={labelCoords[idx].anchor}
            fill={STUDIO.ink}
            fontFamily={FONTS.sans}
            fontSize="32"
            fontWeight="700"
          >
            {labels[idx] ?? ''}
          </text>
        ))}
      </svg>
    </div>
  );
};

export const S7_Mock710Drop2: React.FC<S7Mock710Drop2Props> = (props) => {
  const cfg = { ...S7_DEFAULTS, ...props };
  const frame = useFrame30();

  const chars = cfg.scoreValue.split('');
  let digitIdx = 0;
  const digitCount = chars.filter((c) => /\d/.test(c)).length;
  const lockFrame = START_DECEL + Math.max(0, digitCount - 1) * STAGGER + DECEL_DUR + BOUNCE_DUR; // 41f

  // 脉冲期：36-44f（围绕全位锁定帧，在 f38=绝对f848 时呈现高能脉冲）
  const inkNow = interpolateColors(
    frame,
    [lockFrame - 5, lockFrame - 1, lockFrame + 5],
    [STUDIO.ink, '#FFFFFF', STUDIO.accentLight],
  );
  const pulseScale = interpolate(
    frame,
    [lockFrame - 5, lockFrame - 1, lockFrame + 5],
    [1, 1.04, 1],
    { ...CLAMP, easing: Easing.inOut(Easing.quad) },
  );

  // 46-68f 左移让位 + 展开四维能力雷达，72-105f 真静止 33f
  const splitT = interpolate(frame, [46, 68], [0, 1], {
    ...CLAMP,
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const radarProgress = interpolate(frame, [50, 72], [0, 1], {
    ...CLAMP,
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const labelOp = interpolate(frame, [38, 52], [0, 1], CLAMP);

  const scoreX = interpolate(splitT, [0, 1], [0, -410]);
  const scoreScale = interpolate(splitT, [0, 1], [1, 0.84]) * pulseScale;

  return (
    <AbsoluteFill style={{ backgroundColor: STUDIO.canvas, overflow: 'hidden' }}>
      {/* 真实模考与雷达页暗场底纹 */}
      <Img
        src={staticFile('textures/mock-exam.png')}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: 0.16,
          filter: 'blur(3px) saturate(0.65)',
        }}
      />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(960px 560px at 50% 44%, rgba(245,158,11,0.14), rgba(11,17,28,0.92) 72%)',
        }}
      />

      {/* 顶部 Drop #2 徽标 */}
      <div
        style={{
          position: 'absolute',
          top: 96,
          left: 0,
          right: 0,
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            fontFamily: FONTS.mono,
            fontSize: 32,
            fontWeight: 700,
            letterSpacing: '0.16em',
            color: cfg.amberColor,
          }}
        >
          DROP #2 · CET-6 FULL MOCK EXAM
        </div>
      </div>

      {/* 710 机械滚轮主视觉（先居中锁定脉冲，后左移让位） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 280,
          width: 1920,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          transform: `translateX(${scoreX}px) scale(${scoreScale})`,
          transformOrigin: '960px 140px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '18px 42px',
            borderRadius: 28,
            background: 'rgba(21, 29, 43, 0.82)',
            border: `2px solid rgba(245, 158, 11, ${0.28 + (pulseScale - 1) * 10})`,
            boxShadow: '0 28px 80px rgba(0, 0, 0, 0.45)',
          }}
        >
          {chars.map((ch, idx) => {
            if (/\d/.test(ch)) {
              const currentIdx = digitIdx++;
              return (
                <DigitReel
                  key={idx}
                  frame={frame}
                  i={currentIdx}
                  digit={Number(ch)}
                  color={inkNow}
                />
              );
            }
            return (
              <div
                key={idx}
                style={{
                  width: 64,
                  height: ROW,
                  lineHeight: `${ROW}px`,
                  textAlign: 'center',
                  fontSize: FS,
                  fontWeight: 800,
                  fontFamily: FONTS.sans,
                  color: inkNow,
                }}
              >
                {ch}
              </div>
            );
          })}
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 44,
              fontWeight: 700,
              color: cfg.amberColor,
              marginLeft: 18,
              alignSelf: 'flex-end',
              marginBottom: 34,
            }}
          >
            满分体系
          </span>
        </div>

        <div
          style={{
            marginTop: 28,
            fontFamily: FONTS.sans,
            fontSize: 34,
            fontWeight: 600,
            color: STUDIO.ink2,
            opacity: labelOp,
          }}
        >
          {cfg.scoreSub}
        </div>
      </div>

      {/* 右侧四维能力雷达图 */}
      <div
        style={{
          position: 'absolute',
          right: 110,
          top: 230,
          opacity: splitT,
          transform: `translateX(${(1 - splitT) * 60}px) scale(${0.92 + 0.08 * splitT})`,
        }}
      >
        <RadarChart
          progress={radarProgress}
          labels={cfg.radarLabels}
          amberColor={cfg.amberColor}
        />
      </div>

      {/* 底部高可读叙事字幕 */}
      <Caption
        text={cfg.captionText}
        subtext="710 MOCK EXAM"
        mode="studio"
        fontSize={MOTION_TOKENS.subtitleSizeMain}
        duration={cfg.duration - f30(8)}
        bottom={40}
        accentColor={cfg.amberColor}
      />
    </AbsoluteFill>
  );
};
