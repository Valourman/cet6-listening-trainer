import React, { useMemo } from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { mulberry32 } from '../lib/helpers/rand';
import { FONTS, STUDIO } from '../theme';

interface DustMote {
  x: number;
  y: number;
  r: number;
  alpha: number;
  speedY: number;
  phase: number;
  amber: boolean;
}

const INK_LINES = [
  {
    d: 'M 268 368 C 312 360 356 361 394 368',
    stroke: '#1B365D',
    width: 24,
    opacity: 1,
    len: 132,
    start: 20,
    end: 34,
  },
  {
    d: 'M 268 440 C 328 430 392 436 438 452',
    stroke: '#36557C',
    width: 16,
    opacity: 0.88,
    len: 176,
    start: 24,
    end: 38,
  },
  {
    d: 'M 268 504 C 328 494 392 500 438 516',
    stroke: '#36557C',
    width: 16,
    opacity: 0.78,
    len: 176,
    start: 28,
    end: 42,
  },
  {
    d: 'M 268 568 C 310 561 350 562 384 569',
    stroke: '#54749B',
    width: 16,
    opacity: 0.68,
    len: 122,
    start: 32,
    end: 45,
  },
] as const;

const WAVE_BARS = [
  { x: 528, y: 430, w: 38, h: 164, rx: 19, main: false, delay: 28, phase: 0.0 },
  { x: 596, y: 330, w: 40, h: 364, rx: 20, main: true, delay: 32, phase: 0.9 },
  { x: 666, y: 398, w: 38, h: 228, rx: 19, main: false, delay: 36, phase: 1.8 },
  { x: 734, y: 358, w: 40, h: 308, rx: 20, main: true, delay: 40, phase: 2.7 },
  { x: 804, y: 446, w: 36, h: 132, rx: 18, main: false, delay: 44, phase: 3.6 },
] as const;

/**
 * S1: 品牌序幕 · Vox & Ink 声墨启封（local 0–120f）
 * 深邃墨蓝 Studio 暗场，SVG 方章书页展开 + 4 道墨线书写 + 5 根 120 BPM 声波跃动，
 * f30–78 品牌字标优雅落定，f78–120 保持沉稳静止呼吸。
 */
export const S1_BrandIntro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // 确定性背景浮尘（mulberry32 种子）
  const dust = useMemo<DustMote[]>(() => {
    const rand = mulberry32(202601);
    return Array.from({ length: 24 }, () => ({
      x: rand() * 1920,
      y: rand() * 1080,
      r: 1.4 + rand() * 2.4,
      alpha: 0.14 + rand() * 0.28,
      speedY: 0.25 + rand() * 0.55,
      phase: rand() * Math.PI * 2,
      amber: rand() > 0.45,
    }));
  }, []);

  // 整体徽标入场（f0–22）与上升让位（f28–56）
  const sealEntrance = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 120, mass: 0.9 },
    durationInFrames: 28,
  });
  const sealScale = interpolate(sealEntrance, [0, 1], [0.84, 1]);
  const sealOpacity = interpolate(frame, [0, 12], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 徽标在字标登场前平滑上移，与下方字标构成仪式感纵轴构图
  const sealLiftY = interpolate(frame, [26, 62], [48, -112], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  // 内高光边框描画（f4–26）
  const rimProgress = interpolate(frame, [4, 26], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.33, 0, 0.2, 1),
  });
  const rimPerimeter = 3280;

  // 左侧宣纸书页折叠展开（以书脊 x=488 为轴心）
  const pageUnfold = interpolate(frame, [10, 32], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const leftPageScaleX = interpolate(pageUnfold, [0, 1], [0.08, 1]);
  const rightGhostOpacity = interpolate(frame, [16, 36], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 书脊丝带滑出（f18–36）
  const ribbonSlide = interpolate(frame, [18, 36], [-28, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  // 琥珀焦点圆点弹出（f40–52）
  const dotPop = spring({
    frame: Math.max(0, frame - 40),
    fps,
    config: { damping: 12, stiffness: 220, mass: 0.6 },
  });

  // 120 BPM 脉冲相位（15f = 1 beat），f78 后衰减至极克制呼吸
  const beatAngle = (frame / 15) * Math.PI * 2;
  const pulseAmp = interpolate(frame, [56, 78], [1, 0.16], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 品牌字标 f30–78 优雅落定，f78–120 完全静止呼吸
  const titleT = interpolate(frame, [30, 62], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const titleY = interpolate(titleT, [0, 1], [34, 0]);
  const titleOpacity = interpolate(frame, [30, 48], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const subT = interpolate(frame, [44, 76], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const subY = interpolate(subT, [0, 1], [22, 0]);
  const subOpacity = interpolate(frame, [44, 62], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const subTracking = interpolate(subT, [0, 1], [0.28, 0.18]);

  // 呼吸期（f78–120）舞台暖光微呼吸，无位移
  const ambientBreath =
    frame >= 78 ? 1 + 0.04 * Math.sin(((frame - 78) / 42) * Math.PI) : 1;

  // 背景浮动微尘在 f78 前逐渐定格减缓
  const dustMotionFactor = interpolate(frame, [50, 78], [1, 0.12], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        background:
          'radial-gradient(ellipse 110% 90% at 50% 42%, #172844 0%, #0E1729 52%, #070C16 100%)',
        overflow: 'hidden',
      }}
    >
      {/* 左上冷光晕染 + 右侧琥珀暖光晕染（呼应 icon.svg） */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle 680px at 26% 24%, rgba(96, 165, 250, 0.14), transparent 70%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: ambientBreath,
          background:
            'radial-gradient(circle 760px at 66% 42%, rgba(245, 158, 11, 0.19), rgba(217, 119, 6, 0.05) 54%, transparent 78%)',
          pointerEvents: 'none',
        }}
      />

      {/* 极克制背景氛围微尘（确定性 mulberry32） */}
      {dust.map((m, idx) => {
        const yOffset = (frame * m.speedY * dustMotionFactor) % 120;
        const opacityFade = interpolate(frame, [0, 24], [0, m.alpha], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        return (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: m.x,
              top: m.y - yOffset,
              width: m.r * 2,
              height: m.r * 2,
              borderRadius: '50%',
              backgroundColor: m.amber ? '#FBBF24' : '#93C5FD',
              opacity: opacityFade,
              boxShadow: m.amber
                ? '0 0 10px rgba(251, 191, 36, 0.5)'
                : '0 0 8px rgba(147, 197, 253, 0.35)',
            }}
          />
        );
      })}

      {/* 中央精绘「声墨四六级」SVG 物理构造徽标 */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `translateY(${sealLiftY}px) scale(${sealScale})`,
          opacity: sealOpacity,
        }}
      >
        <svg
          viewBox="0 0 1024 1024"
          width={430}
          height={430}
          fill="none"
          style={{ overflow: 'visible' }}
        >
          <defs>
            <linearGradient id="s1-bg-ink" x1="120" y1="80" x2="904" y2="944" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1C3150" />
              <stop offset="46%" stopColor="#101C30" />
              <stop offset="100%" stopColor="#080E1A" />
            </linearGradient>
            <radialGradient id="s1-glow-amber" cx="680" cy="430" r="440" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.28" />
              <stop offset="52%" stopColor="#D97706" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#080E1A" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="s1-glow-cool" cx="250" cy="210" r="420" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#1C3150" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="s1-rim-light" x1="160" y1="64" x2="864" y2="960" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
              <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.28" />
            </linearGradient>
            <linearGradient id="s1-paper-left" x1="214" y1="320" x2="492" y2="560" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFDF9" />
              <stop offset="76%" stopColor="#F7F1E5" />
              <stop offset="100%" stopColor="#E3D9C6" />
            </linearGradient>
            <linearGradient id="s1-paper-stack" x1="190" y1="500" x2="488" y2="780" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#D6CCB8" />
              <stop offset="100%" stopColor="#B5A992" />
            </linearGradient>
            <linearGradient id="s1-paper-right-ghost" x1="488" y1="420" x2="764" y2="520" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.13" />
              <stop offset="62%" stopColor="#93C5FD" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="s1-paper-right-stroke" x1="488" y1="512" x2="758" y2="512" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.46" />
              <stop offset="68%" stopColor="#F59E0B" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="s1-amber-wave" x1="612" y1="320" x2="612" y2="704" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFE59E" />
              <stop offset="38%" stopColor="#FBBF24" />
              <stop offset="78%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
            <linearGradient id="s1-amber-wave-sub" x1="680" y1="360" x2="680" y2="664" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE08D" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
            <linearGradient id="s1-ribbon-gold" x1="488" y1="730" x2="488" y2="836" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
            <filter id="s1-base-shadow" x="-40" y="-40" width="1104" height="1104" filterUnits="userSpaceOnUse">
              <feDropShadow dx="0" dy="26" stdDeviation="34" floodColor="#020617" floodOpacity="0.65" />
            </filter>
            <filter id="s1-book-shadow" x="140" y="210" width="420" height="640" filterUnits="userSpaceOnUse">
              <feDropShadow dx="-6" dy="18" stdDeviation="16" floodColor="#030712" floodOpacity="0.48" />
            </filter>
            <filter id="s1-wave-glow" x="480" y="270" width="420" height="490" filterUnits="userSpaceOnUse">
              <feDropShadow dx="0" dy="8" stdDeviation="16" floodColor="#F59E0B" floodOpacity="0.42" />
            </filter>
          </defs>

          {/* 1. 圆角方章底座 */}
          <g filter="url(#s1-base-shadow)">
            <rect x="64" y="64" width="896" height="896" rx="204" fill="url(#s1-bg-ink)" />
            <rect x="64" y="64" width="896" height="896" rx="204" fill="url(#s1-glow-cool)" />
            <rect x="64" y="64" width="896" height="896" rx="204" fill="url(#s1-glow-amber)" />
            <rect
              x="67"
              y="67"
              width="890"
              height="890"
              rx="201"
              stroke="url(#s1-rim-light)"
              strokeWidth="6"
              strokeDasharray={rimPerimeter}
              strokeDashoffset={rimPerimeter * (1 - rimProgress)}
            />
          </g>

          {/* 2. 右侧半透明 Studio 暗场幻影右书页 */}
          <g opacity={rightGhostOpacity}>
            <path
              d="M 488 304 C 568 262 676 250 756 272 L 756 740 C 676 720 568 730 488 770 Z"
              fill="url(#s1-paper-right-ghost)"
            />
            <path
              d="M 488 304 C 568 262 672 251 748 270 M 488 770 C 568 730 672 720 748 738"
              stroke="url(#s1-paper-right-stroke)"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </g>

          {/* 3. 书脊底部琥珀燕尾书签丝带 */}
          <g
            opacity={pageUnfold}
            transform={`translate(0 ${ribbonSlide})`}
          >
            <path
              d="M 474 756 L 504 756 L 504 834 L 489 817 L 474 834 Z"
              fill="url(#s1-ribbon-gold)"
            />
          </g>

          {/* 4-6. 左侧宣纸书页折叠展开（锚定中缝 x=488） + 4 道墨线按 strokeDashoffset 描摹 */}
          <g
            transform={`translate(488 0) scale(${leftPageScaleX} 1) translate(-488 0)`}
            opacity={interpolate(pageUnfold, [0, 0.25], [0, 1], { extrapolateRight: 'clamp' })}
          >
            <path
              d="M 194 298 C 202 295 214 292 224 290 L 488 318 L 488 784 C 406 744 296 734 206 756 C 197 758 190 751 190 742 L 190 311 C 190 304 191 300 194 298 Z"
              fill="url(#s1-paper-stack)"
              opacity="0.92"
            />

            <g filter="url(#s1-book-shadow)">
              <path
                d="M 230 272 C 310 250 412 262 488 304 L 488 770 C 412 728 310 716 230 738 C 220 740.5 212 733 212 723 L 212 292 C 212 282 220 274.5 230 272 Z"
                fill="url(#s1-paper-left)"
              />
            </g>

            {/* 4 道普鲁士蓝墨线书写描摹 */}
            <g strokeLinecap="round">
              {INK_LINES.map((line, i) => {
                const draw = interpolate(frame, [line.start, line.end], [0, 1], {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                  easing: Easing.bezier(0.25, 0.1, 0.25, 1),
                });
                return (
                  <path
                    key={i}
                    d={line.d}
                    stroke={line.stroke}
                    strokeWidth={line.width}
                    opacity={draw > 0 ? line.opacity : 0}
                    strokeDasharray={line.len}
                    strokeDashoffset={line.len * (1 - draw)}
                  />
                );
              })}
              <circle
                cx="424"
                cy="577"
                r={9 * dotPop}
                fill="#EA8C15"
                opacity={dotPop}
              />
            </g>

            <line
              x1="488"
              y1="304"
              x2="488"
              y2="770"
              stroke="#1E293B"
              strokeOpacity="0.22"
              strokeWidth="4"
            />
          </g>

          {/* 7. 右侧 5 根琥珀流金声波随 120 BPM 脉冲跃动破卷而出 */}
          <g filter="url(#s1-wave-glow)">
            {WAVE_BARS.map((bar, idx) => {
              const enter = spring({
                frame: Math.max(0, frame - bar.delay),
                fps,
                config: { damping: 12, stiffness: 190, mass: 0.7 },
              });
              const beatMod =
                1 + 0.11 * pulseAmp * Math.sin(beatAngle - bar.phase);
              const curH = bar.h * enter * beatMod;
              const centerY = bar.y + bar.h / 2;
              const curY = centerY - curH / 2;
              return (
                <rect
                  key={idx}
                  x={bar.x}
                  y={curY}
                  width={bar.w}
                  height={Math.max(0, curH)}
                  rx={bar.rx}
                  fill={bar.main ? 'url(#s1-amber-wave)' : 'url(#s1-amber-wave-sub)'}
                  opacity={enter}
                />
              );
            })}
          </g>
        </svg>
      </div>

      {/* 品牌主字标与副标（f30–78 优雅落定，f78–120 保持完全静止呼吸） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 148,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 20,
            opacity: titleOpacity,
            transform: `translateY(${titleY}px)`,
          }}
        >
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 92,
              fontWeight: 700,
              letterSpacing: '0.14em',
              color: STUDIO.ink,
              textShadow: '0 10px 36px rgba(2, 6, 23, 0.55)',
            }}
          >
            声墨四六级
          </span>
        </div>

        <div
          style={{
            marginTop: 18,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 18,
            opacity: subOpacity,
            transform: `translateY(${subY}px)`,
          }}
        >
          <span
            style={{
              width: 36,
              height: 2,
              background: 'linear-gradient(90deg, transparent, #F59E0B)',
            }}
          />
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 36,
              fontWeight: 500,
              letterSpacing: `${subTracking}em`,
              color: '#E5DEC9',
            }}
          >
            VOX &amp; INK · CET-4/6 全科精研
          </span>
          <span
            style={{
              width: 36,
              height: 2,
              background: 'linear-gradient(90deg, #F59E0B, transparent)',
            }}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};
