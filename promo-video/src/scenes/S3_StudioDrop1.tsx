import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
} from 'remotion';
import { EDITORIAL, FONTS, MOTION_TOKENS, STUDIO } from '../theme';
import { useFrame30 } from '../timeline';

export const S3_DEFAULTS = {
  lightLabel: '点击进卷 · 切换精听暗室',
  studioTitle: '进卷关灯 · 琥珀暗场精听',
  captionText: '进卷即关灯 · 实时声纹与逐句盲听复盘',
  captionSubtext: 'STUDIO DROP #1',
  amberColor: STUDIO.accent,
  captionSize: MOTION_TOKENS.subtitleSizeMain,
  duration: 180,
} as const;

export type S3Props = Partial<{
  lightLabel: string;
  studioTitle: string;
  captionText: string;
  captionSubtext: string;
  amberColor: string;
  captionSize: number;
  duration: number;
}>;

const CL = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// 严格对齐 B20 (abs f300 = local f60) 的斜扫时间轴
const SWEEP0 = 60;
const SWEEP1 = 96;
const SETTLE0 = 96;
const SETTLE1 = 108;
const FREEZE_AT = 155; // 155–180f 真静止呼吸 25f
const SLANT = 1080 * Math.tan((15 * Math.PI) / 180); // ≈ 289px

/** 确定性伪随机（严禁 Math.random） */
const mulberry32 = (seed: number) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const noiseAt = (x: number): number => {
  const i = Math.floor(x);
  const fr = x - i;
  const a = mulberry32(i * 7919 + 13)();
  const b = mulberry32((i + 1) * 7919 + 13)();
  const s = fr * fr * (3 - 2 * fr);
  return a + (b - a) * s;
};

/** 说话包络（说→停→说）：对齐暗室声纹段（f84–f155） */
const voiceEnvelope = (t: number): number => {
  const seg = (a: number, b: number, rise = 4, fall = 6) =>
    interpolate(t, [a, a + rise, b - fall, b], [0, 1, 1, 0], CL);
  const talk = Math.max(seg(6, 34), seg(44, 72));
  const syllable = 0.55 + 0.45 * noiseAt(t / 4.5 + 200);
  return talk * syllable;
};

const N_BARS = 64;
const SCROLL = 1.6;

export const S3_StudioDrop1: React.FC<S3Props> = (props) => {
  const cfg = { ...S3_DEFAULTS, ...props };
  const frame = useFrame30();

  // 前 60f 暖纸蓄势缓推（1.0 -> 1.045），60f 起锁定画面以保证斜扫稳定对齐
  const prePush = interpolate(frame, [0, SWEEP0], [1, 1.045], {
    easing: Easing.out(Easing.cubic),
    ...CL,
  });
  const clickPulse = interpolate(frame, [52, 56, 60], [1, 0.96, 1.02], CL);

  // 15° 斜向亮线扫场（超扫 SLANT + 40 防止右下角残留浅色三角）
  const sweepX = interpolate(frame, [SWEEP0, SWEEP1], [-20, 1920 + SLANT + 40], {
    easing: Easing.out(Easing.poly(3)),
    ...CL,
  });
  const sweepDone = frame >= SWEEP1 + 2;
  const sweeping = frame >= SWEEP0 && frame < SWEEP1 + 2;
  const lineOp = interpolate(frame, [SWEEP0, SWEEP0 + 4, SWEEP1 - 4, SWEEP1 + 2], [0, 1, 1, 0], CL);

  // 深版坐实微缩（1 -> 0.985 -> 1）
  const settle = interpolate(frame, [SETTLE0, SETTLE0 + 2, SETTLE1], [1, 0.985, 1], {
    easing: Easing.out(Easing.cubic),
    ...CL,
  });

  // 声纹胶囊入场与真静止冻结（f155 后锁定静止）
  const waveFrame = Math.min(frame, FREEZE_AT);
  const waveT = Math.max(0, waveFrame - 82);
  const waveInOp = interpolate(waveFrame, [82, 94], [0, 1], {
    easing: Easing.out(Easing.ease),
    ...CL,
  });
  const waveInScale = interpolate(waveFrame, [82, 96], [1.04, 1], {
    easing: Easing.out(Easing.cubic),
    ...CL,
  });

  const bars = Array.from({ length: N_BARS }).map((_, i) => {
    const sampleT = waveT - (N_BARS - 1 - i) * SCROLL;
    const env = sampleT < 0 ? 0 : voiceEnvelope(sampleT);
    const center = Math.pow(Math.sin((i / (N_BARS - 1)) * Math.PI), 0.8);
    const jitter = 0.35 + 0.65 * noiseAt(sampleT * 1.7 + i * 0.13);
    const hRaw = env * center * jitter;
    return Math.max(5, hRaw * 136); // 静默钳位 5px 点线
  });

  const micGlow = voiceEnvelope(waveT);

  // 底部高对比 Studio 字幕（f72–f172）
  const capIn = interpolate(frame, [68, 78], [0, 1], CL);
  const capOut = interpolate(frame, [168, 178], [1, 0], CL);

  return (
    <AbsoluteFill style={{ backgroundColor: STUDIO.canvas, overflow: 'hidden' }}>
      {/* 底层 Editorial 暖纸亮场（扫场完成后条件卸载） */}
      {!sweepDone ? (
        <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas }}>
          <div
            style={{
              width: 1920,
              height: 1080,
              transform: `scale(${prePush})`,
              transformOrigin: '50% 45%',
            }}
          >
            <Img
              src={staticFile('textures/library-light.png')}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          </div>

          {/* 暖纸蓄势指示标签 */}
          <div
            style={{
              position: 'absolute',
              top: 60,
              right: 72,
              transform: `scale(${clickPulse})`,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 26px',
              borderRadius: 999,
              backgroundColor: 'rgba(253, 251, 247, 0.94)',
              border: `1.5px solid ${EDITORIAL.accent}`,
              boxShadow: '0 12px 32px rgba(31, 28, 24, 0.14)',
              fontFamily: FONTS.sans,
              fontSize: 32,
              fontWeight: 700,
              color: EDITORIAL.ink,
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: 6,
                background: EDITORIAL.accent,
              }}
            />
            {cfg.lightLabel}
          </div>
        </AbsoluteFill>
      ) : null}

      {/* 上层 Studio 琥珀暗场（15° clip-path 斜切揭出，扫完后移除 clipPath） */}
      {frame >= SWEEP0 ? (
        <AbsoluteFill
          style={{
            clipPath: sweepDone
              ? undefined
              : `polygon(0 0, ${sweepX}px 0, ${sweepX - SLANT}px 1080px, 0 1080px)`,
            transform: `scale(${settle})`,
            transformOrigin: '50% 50%',
            backgroundColor: STUDIO.canvas,
          }}
        >
          <Img
            src={staticFile('textures/player-studio.png')}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          {/* 暗场底部微压暗衬托声纹与字幕 */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(180deg, rgba(7,12,20,0.28) 0%, rgba(7,12,20,0.08) 40%, rgba(7,12,20,0.72) 100%)',
              pointerEvents: 'none',
            }}
          />

          {/* Studio 暗室顶部角标 */}
          <div
            style={{
              position: 'absolute',
              top: 56,
              left: 72,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 14,
              padding: '12px 26px',
              borderRadius: 999,
              backgroundColor: 'rgba(11, 17, 28, 0.86)',
              border: `1.5px solid ${cfg.amberColor}`,
              boxShadow: `0 10px 30px rgba(0, 0, 0, 0.45)`,
              fontFamily: FONTS.sans,
              fontSize: 32,
              fontWeight: 700,
              color: STUDIO.ink,
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: 6,
                background: cfg.amberColor,
                boxShadow: `0 0 12px ${cfg.amberColor}`,
              }}
            />
            {cfg.studioTitle}
          </div>

          {/* 64 条实时琥珀声纹胶囊（voice-waveform-live） */}
          {frame >= 82 ? (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 196,
                display: 'flex',
                justifyContent: 'center',
                opacity: waveInOp,
                transform: `scale(${waveInScale})`,
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  width: 1320,
                  height: 196,
                  borderRadius: 98,
                  padding: 2,
                  boxSizing: 'border-box',
                  background: `linear-gradient(180deg, rgba(245, 158, 11, 0.6), rgba(245, 158, 11, 0.14) 55%, rgba(0, 0, 0, 0.4))`,
                  boxShadow: '0 28px 72px rgba(0, 0, 0, 0.58)',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 96,
                    background: 'rgba(15, 22, 34, 0.88)',
                    boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 32,
                    padding: '0 38px',
                    boxSizing: 'border-box',
                  }}
                >
                  {/* 真实 SVG 麦克风圆钮 */}
                  <div
                    style={{
                      width: 78,
                      height: 78,
                      borderRadius: 39,
                      flexShrink: 0,
                      background: `rgba(245, 158, 11, ${0.14 + micGlow * 0.2})`,
                      border: `2px solid ${cfg.amberColor}`,
                      boxShadow: `0 0 ${26 * micGlow}px rgba(245, 158, 11, ${micGlow * 0.55})`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
                      <rect
                        x="9"
                        y="3"
                        width="6"
                        height="11"
                        rx="3"
                        stroke={STUDIO.accentLight}
                        strokeWidth="2.2"
                      />
                      <path
                        d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7"
                        stroke={STUDIO.accentLight}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>

                  {/* 64 条实时声纹 */}
                  <div
                    style={{
                      flex: 1,
                      height: 144,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      overflow: 'hidden',
                    }}
                  >
                    {bars.map((h, i) => (
                      <div
                        key={i}
                        style={{
                          flex: 1,
                          height: h,
                          borderRadius: 4,
                          background: `linear-gradient(180deg, ${STUDIO.accentGlow} 0%, ${cfg.amberColor} 100%)`,
                          opacity: 0.45 + (h / 136) * 0.55,
                        }}
                      />
                    ))}
                  </div>

                  {/* 实时状态标签 */}
                  <div
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 32,
                      fontWeight: 700,
                      color: STUDIO.accentLight,
                      letterSpacing: '0.06em',
                      flexShrink: 0,
                    }}
                  >
                    REC · LIVE
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </AbsoluteFill>
      ) : null}

      {/* 15° 扫场 4px 白亮线 + 琥珀辉光（条件卸载） */}
      {sweeping ? (
        <div
          style={{
            position: 'absolute',
            left: sweepX - SLANT / 2 - 2,
            top: 540 - 620,
            width: 4,
            height: 1240,
            background: '#FFFFFF',
            boxShadow: `0 0 18px 4px rgba(245, 158, 11, 0.8), 0 0 36px 8px rgba(255, 255, 255, 0.55)`,
            transform: 'rotate(15deg)',
            transformOrigin: '50% 50%',
            opacity: lineOp,
            pointerEvents: 'none',
          }}
        />
      ) : null}

      {/* 底部高对比 Studio 主字幕（Q11：≥56px） */}
      {frame >= 68 ? (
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
              backgroundColor: 'rgba(11, 17, 28, 0.90)',
              border: `1.5px solid ${STUDIO.line}`,
              boxShadow: '0 14px 36px rgba(0, 0, 0, 0.45)',
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                background: cfg.amberColor,
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontFamily: FONTS.sans,
                fontSize: cfg.captionSize,
                fontWeight: 700,
                color: STUDIO.ink,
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
                color: cfg.amberColor,
                paddingLeft: 16,
                borderLeft: `1.5px solid ${STUDIO.line}`,
              }}
            >
              {cfg.captionSubtext}
            </span>
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
