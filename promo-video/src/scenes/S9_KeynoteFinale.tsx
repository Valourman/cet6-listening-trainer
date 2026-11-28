import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { dampedSettle } from '../lib/helpers/motion';
import { mulberry32 } from '../lib/helpers/rand';
import { FONTS, STUDIO } from '../theme';

interface ScreenCardSpec {
  id: string;
  src: string;
  label: string;
  /** 拱形发布会合影最终落位（相对于 1920x1080 中心偏上舞台） */
  finalX: number;
  finalY: number;
  finalScale: number;
  rotY: number;
  rotZ: number;
  zIndex: number;
  /** 入场起点（从四面八方汇聚） */
  startX: number;
  startY: number;
  startRotZ: number;
  arriveFrame: number;
}

/** 7 张真实应用屏幕切片构成对称穹顶扇形发布会合影阵列 */
const FINALE_SCREENS: readonly ScreenCardSpec[] = [
  {
    id: 'mock-exam',
    src: 'textures/mock-exam.png',
    label: '全真模考',
    finalX: 88,
    finalY: 222,
    finalScale: 0.72,
    rotY: 22,
    rotZ: -6,
    zIndex: 1,
    startX: -520,
    startY: 520,
    startRotZ: -24,
    arriveFrame: 52,
  },
  {
    id: 'writing-translation',
    src: 'textures/writing-translation.png',
    label: '写译精批',
    finalX: 296,
    finalY: 162,
    finalScale: 0.82,
    rotY: 14,
    rotZ: -3.5,
    zIndex: 2,
    startX: -360,
    startY: -340,
    startRotZ: -16,
    arriveFrame: 54,
  },
  {
    id: 'library-light',
    src: 'textures/library-light.png',
    label: '真题题库',
    finalX: 528,
    finalY: 112,
    finalScale: 0.92,
    rotY: 7,
    rotZ: -1.5,
    zIndex: 3,
    startX: 160,
    startY: -460,
    startRotZ: -8,
    arriveFrame: 57,
  },
  {
    id: 'player-studio',
    src: 'textures/player-studio.png',
    label: '精听暗室',
    finalX: 770,
    finalY: 78,
    finalScale: 1.04,
    rotY: 0,
    rotZ: 0,
    zIndex: 4,
    startX: 770,
    startY: -480,
    startRotZ: 0,
    arriveFrame: 60,
  },
  {
    id: 'reading-split',
    src: 'textures/reading-split.png',
    label: '双栏精读',
    finalX: 1012,
    finalY: 112,
    finalScale: 0.92,
    rotY: -7,
    rotZ: 1.5,
    zIndex: 3,
    startX: 1380,
    startY: -460,
    startRotZ: 8,
    arriveFrame: 57,
  },
  {
    id: 'vocab-center',
    src: 'textures/vocab-center.png',
    label: '真题词汇',
    finalX: 1244,
    finalY: 162,
    finalScale: 0.82,
    rotY: -14,
    rotZ: 3.5,
    zIndex: 2,
    startX: 1920,
    startY: -340,
    startRotZ: 16,
    arriveFrame: 54,
  },
  {
    id: 'stats-radar',
    src: 'textures/stats-radar.png',
    label: '四维诊断',
    finalX: 1452,
    finalY: 222,
    finalScale: 0.72,
    rotY: -22,
    rotZ: 6,
    zIndex: 1,
    startX: 2120,
    startY: 520,
    startRotZ: 24,
    arriveFrame: 52,
  },
] as const;

interface AmberParticle {
  x: number;
  baseY: number;
  size: number;
  speed: number;
  driftAmp: number;
  phase: number;
  opacity: number;
}

/** 确定性 mulberry32 琥珀金微粒 */
const AMBER_PARTICLES: readonly AmberParticle[] = (() => {
  const rand = mulberry32(90210);
  return Array.from({ length: 44 }, () => ({
    x: rand() * 1920,
    baseY: 260 + rand() * 880,
    size: 2.2 + rand() * 4.4,
    speed: 1.4 + rand() * 2.4,
    driftAmp: 10 + rand() * 22,
    phase: rand() * Math.PI * 2,
    opacity: 0.28 + rand() * 0.62,
  }));
})();

/** 完整矢量「声墨四六级 · Vox & Ink」圆角方章 Logo（源自 resources/icon.svg，ID 加 s9- 前缀防冲突） */
const VoxInkSealSvg: React.FC<{ size?: number }> = ({ size = 156 }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width={size} height={size} fill="none">
    <defs>
      <linearGradient id="s9-bg-ink" x1="120" y1="80" x2="904" y2="944" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1C3150" />
        <stop offset="46%" stopColor="#101C30" />
        <stop offset="100%" stopColor="#080E1A" />
      </linearGradient>
      <radialGradient id="s9-glow-amber" cx="680" cy="430" r="440" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.24" />
        <stop offset="52%" stopColor="#D97706" stopOpacity="0.08" />
        <stop offset="100%" stopColor="#080E1A" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="s9-glow-cool" cx="250" cy="210" r="420" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.14" />
        <stop offset="100%" stopColor="#1C3150" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="s9-rim-light" x1="160" y1="64" x2="864" y2="960" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.32" />
        <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.08" />
        <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.26" />
      </linearGradient>
      <linearGradient id="s9-paper-left" x1="214" y1="320" x2="492" y2="560" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFDF9" />
        <stop offset="76%" stopColor="#F7F1E5" />
        <stop offset="100%" stopColor="#E3D9C6" />
      </linearGradient>
      <linearGradient id="s9-paper-stack" x1="190" y1="500" x2="488" y2="780" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#D6CCB8" />
        <stop offset="100%" stopColor="#B5A992" />
      </linearGradient>
      <linearGradient id="s9-paper-right-ghost" x1="488" y1="420" x2="764" y2="520" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.11" />
        <stop offset="62%" stopColor="#93C5FD" stopOpacity="0.04" />
        <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="s9-paper-right-stroke" x1="488" y1="512" x2="758" y2="512" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.42" />
        <stop offset="68%" stopColor="#F59E0B" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="s9-amber-wave" x1="612" y1="320" x2="612" y2="704" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFE59E" />
        <stop offset="38%" stopColor="#FBBF24" />
        <stop offset="78%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#D97706" />
      </linearGradient>
      <linearGradient id="s9-amber-wave-sub" x1="680" y1="360" x2="680" y2="664" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FDE08D" />
        <stop offset="50%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#B45309" />
      </linearGradient>
      <linearGradient id="s9-ribbon-gold" x1="488" y1="730" x2="488" y2="836" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FBBF24" />
        <stop offset="100%" stopColor="#B45309" />
      </linearGradient>
      <filter id="s9-base-shadow" x="12" y="20" width="1000" height="1000" filterUnits="userSpaceOnUse">
        <feDropShadow dx="0" dy="14" stdDeviation="18" floodColor="#020617" floodOpacity="0.48" />
      </filter>
    </defs>

    <g filter="url(#s9-base-shadow)">
      <rect x="64" y="64" width="896" height="896" rx="204" fill="url(#s9-bg-ink)" />
      <rect x="64" y="64" width="896" height="896" rx="204" fill="url(#s9-glow-cool)" />
      <rect x="64" y="64" width="896" height="896" rx="204" fill="url(#s9-glow-amber)" />
      <rect x="67" y="67" width="890" height="890" rx="201" stroke="url(#s9-rim-light)" strokeWidth="6" />
    </g>

    <path
      d="M 488 304 C 568 262 676 250 756 272 L 756 740 C 676 720 568 730 488 770 Z"
      fill="url(#s9-paper-right-ghost)"
    />
    <path
      d="M 488 304 C 568 262 672 251 748 270 M 488 770 C 568 730 672 720 748 738"
      stroke="url(#s9-paper-right-stroke)"
      strokeWidth="4"
      strokeLinecap="round"
    />
    <path d="M 474 756 L 504 756 L 504 834 L 489 817 L 474 834 Z" fill="url(#s9-ribbon-gold)" />
    <path
      d="M 194 298 C 202 295 214 292 224 290 L 488 318 L 488 784 C 406 744 296 734 206 756 C 197 758 190 751 190 742 L 190 311 C 190 304 191 300 194 298 Z"
      fill="url(#s9-paper-stack)"
      opacity="0.92"
    />
    <path
      d="M 230 272 C 310 250 412 262 488 304 L 488 770 C 412 728 310 716 230 738 C 220 740.5 212 733 212 723 L 212 292 C 212 282 220 274.5 230 272 Z"
      fill="url(#s9-paper-left)"
    />
    <g strokeLinecap="round">
      <path d="M 268 368 C 312 360 356 361 394 368" stroke="#1B365D" strokeWidth="24" />
      <path d="M 268 440 C 328 430 392 436 438 452" stroke="#36557C" strokeWidth="16" opacity="0.88" />
      <path d="M 268 504 C 328 494 392 500 438 516" stroke="#36557C" strokeWidth="16" opacity="0.78" />
      <path d="M 268 568 C 310 561 350 562 384 569" stroke="#54749B" strokeWidth="16" opacity="0.68" />
      <circle cx="424" cy="577" r="9" fill="#EA8C15" />
    </g>
    <line x1="488" y1="304" x2="488" y2="770" stroke="#1E293B" strokeOpacity="0.22" strokeWidth="4" />
    <g>
      <rect x="528" y="430" width="38" height="164" rx="19" fill="url(#s9-amber-wave-sub)" />
      <rect x="596" y="330" width="40" height="364" rx="20" fill="url(#s9-amber-wave)" />
      <rect x="666" y="398" width="38" height="228" rx="19" fill="url(#s9-amber-wave-sub)" />
      <rect x="734" y="358" width="40" height="308" rx="20" fill="url(#s9-amber-wave)" />
      <rect x="804" y="446" width="36" height="132" rx="18" fill="url(#s9-amber-wave-sub)" />
    </g>
  </svg>
);

const CARD_BASE_W = 380;
const CARD_BASE_H = 238;

/** S9: 深邃墨蓝 + 琥珀舞台聚光 · 7屏发布会合影 + Crane 拉远定格 + 60f 呼吸 + 末15f 优雅淡出 */
export const S9_KeynoteFinale: React.FC = () => {
  const frame = useCurrentFrame();

  // Crane 拉远构图：f0-102 从稍近逐渐宏大拉远定格，f105-180 彻底稳如磐石
  const craneScale = interpolate(frame, [0, 60, 102, 180], [1.08, 1.01, 1.0, 1.0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  });
  const craneY = interpolate(frame, [0, 60, 102], [28, 4, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // local f60 冲击#3：舞台聚光灯束 + 琥珀能量晕染点亮
  const spotlightIntensity = interpolate(frame, [54, 62, 105], [0.12, 1.0, 0.88], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const impactRingScale = interpolate(frame, [60, 92], [0.4, 2.2], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.poly(4)),
  });
  const impactRingOpacity = interpolate(frame, [60, 65, 92], [0, 0.65, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 中央圆角方章 Logo 与大号字标落定（f56-98 落定，f105-180 完全静止呼吸）
  const logoT = interpolate(frame, [56, 86], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.2, 0.88, 0.22, 1),
  });
  const logoSettle = dampedSettle(frame - 86, 0.2, 0.36) * 0.02;
  const logoScale = interpolate(logoT, [0, 1], [0.84, 1]) + logoSettle;
  const logoY = interpolate(logoT, [0, 1], [32, 0]);

  const titleT = interpolate(frame, [68, 96], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const titleY = interpolate(titleT, [0, 1], [24, 0]);

  const footerT = interpolate(frame, [82, 105], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // 末 15f（f165-180）优雅淡出至深邃墨蓝
  const endFadeMask = interpolate(frame, [165, 180], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.in(Easing.quad),
  });

  return (
    <AbsoluteFill style={{ backgroundColor: '#080E1A', overflow: 'hidden' }}>
      {/* 1. 深邃墨蓝舞台底景 */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse 92% 76% at 50% 34%, #1C3150 0%, #101C30 48%, #080E1A 100%)',
        }}
      />

      {/* 顶部舞台三道聚光灯束（f60 冲击#3 点亮） */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: spotlightIntensity,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: -120,
            width: 1120,
            height: 1160,
            transform: 'translateX(-50%)',
            background:
              'conic-gradient(from 162deg at 50% 0%, transparent 0deg, rgba(245, 158, 11, 0.16) 14deg, rgba(255, 229, 158, 0.24) 18deg, rgba(245, 158, 11, 0.14) 22deg, transparent 36deg)',
            filter: 'blur(18px)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: -100,
            width: 1580,
            height: 980,
            transform: 'translateX(-50%)',
            background:
              'conic-gradient(from 146deg at 50% 0%, transparent 0deg, rgba(107, 166, 232, 0.13) 26deg, rgba(107, 166, 232, 0.15) 34deg, rgba(107, 166, 232, 0.13) 42deg, transparent 68deg)',
            filter: 'blur(26px)',
          }}
        />
      </div>

      {/* 2. 确定性 mulberry32 琥珀金微粒缓慢上升 */}
      {frame >= 54 ? (
        <AbsoluteFill style={{ pointerEvents: 'none' }}>
          {AMBER_PARTICLES.map((p, idx) => {
            const pOpacity =
              p.opacity *
              interpolate(frame, [54, 72], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              });
            const travel = (frame - 54) * p.speed;
            const py = ((p.baseY - travel) % 1180 + 1180) % 1180 - 60;
            const px = p.x + Math.sin((frame - 54) * 0.045 + p.phase) * p.driftAmp;

            return (
              <div
                key={idx}
                style={{
                  position: 'absolute',
                  left: px,
                  top: py,
                  width: p.size,
                  height: p.size,
                  borderRadius: '50%',
                  backgroundColor: idx % 3 === 0 ? '#FFE59E' : '#F59E0B',
                  boxShadow: `0 0 ${p.size * 3}px rgba(245, 158, 11, 0.72)`,
                  opacity: pOpacity,
                }}
              />
            );
          })}
        </AbsoluteFill>
      ) : null}

      {/* 3. Crane 拉远舞台：7 张真实应用屏幕切片构成对称穹顶合影 */}
      <AbsoluteFill
        style={{
          transform: `translateY(${craneY}px) scale(${craneScale})`,
          perspective: '1800px',
        }}
      >
        {FINALE_SCREENS.map((card) => {
          const t = interpolate(frame, [0, card.arriveFrame], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
            easing: Easing.bezier(0.22, 0.88, 0.22, 1),
          });
          const settle = dampedSettle(frame - card.arriveFrame, 0.22, 0.38);

          const x = interpolate(t, [0, 1], [card.startX, card.finalX]);
          const y = interpolate(t, [0, 1], [card.startY, card.finalY]) - settle * 6;
          const sc = interpolate(t, [0, 1], [0.56, card.finalScale]);
          const ry = interpolate(t, [0, 1], [card.rotY * 1.8, card.rotY]);
          const rz = interpolate(t, [0, 1], [card.startRotZ, card.rotZ]);
          const op = interpolate(t, [0, 0.2, 1], [0, 1, 1]);

          const isCenterHero = card.id === 'player-studio';

          return (
            <div
              key={card.id}
              style={{
                position: 'absolute',
                left: x,
                top: y,
                width: CARD_BASE_W,
                height: CARD_BASE_H,
                zIndex: card.zIndex,
                opacity: op,
                transform: `scale(${sc}) rotateY(${ry}deg) rotateZ(${rz}deg)`,
                transformOrigin: 'center center',
                borderRadius: 16,
                overflow: 'hidden',
                border: isCenterHero
                  ? '1.5px solid rgba(251, 191, 36, 0.72)'
                  : '1px solid rgba(255, 255, 255, 0.24)',
                boxShadow: isCenterHero
                  ? '0 26px 64px rgba(0, 0, 0, 0.72), 0 0 36px rgba(245, 158, 11, 0.26)'
                  : '0 22px 52px rgba(2, 6, 23, 0.74), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
                backgroundColor: '#0B111C',
              }}
            >
              <Img
                src={staticFile(card.src)}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
              {/* 底部精工模块微标（左翼靠左、右翼靠右、中心居中，避免被前层屏遮挡） */}
              <div
                style={{
                  position: 'absolute',
                  ...(isCenterHero
                    ? { left: '50%', transform: 'translateX(-50%)' }
                    : card.rotY < 0
                      ? { right: 10 }
                      : { left: 10 }),
                  bottom: 10,
                  padding: '3px 10px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(8, 14, 26, 0.84)',
                  border: '1px solid rgba(255, 255, 255, 0.18)',
                  fontFamily: FONTS.sans,
                  fontSize: 13,
                  fontWeight: 600,
                  color: isCenterHero ? STUDIO.accentGlow : STUDIO.ink,
                }}
              >
                {card.label}
              </div>
            </div>
          );
        })}
      </AbsoluteFill>

      {/* f60 中心冲击光晕扩散环 */}
      {impactRingOpacity > 0.01 ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 560,
            width: 340,
            height: 340,
            borderRadius: '50%',
            border: '2.5px solid rgba(255, 229, 158, 0.8)',
            boxShadow: '0 0 40px rgba(245, 158, 11, 0.4)',
            transform: `translate(-50%, -50%) scale(${impactRingScale})`,
            opacity: impactRingOpacity,
            pointerEvents: 'none',
          }}
        />
      ) : null}

      {/* 4. 舞台下半区柔和暗墨聚光 Scrim（确保中央 Logo、字标与副标语绝对清晰） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 660,
          background:
            'linear-gradient(to top, rgba(8, 14, 26, 0.98) 0%, rgba(8, 14, 26, 0.90) 56%, rgba(8, 14, 26, 0) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* 5. 中央「声墨四六级 · Vox & Ink」圆角方章 Logo + 字标 + 副标语 + 技术栈注脚 */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 62,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          pointerEvents: 'none',
        }}
      >
        {/* SVG 圆角方章 */}
        <div
          style={{
            opacity: logoT,
            transform: `translateY(${logoY}px) scale(${logoScale})`,
            filter: 'drop-shadow(0 20px 44px rgba(245, 158, 11, 0.24))',
          }}
        >
          <VoxInkSealSvg size={162} />
        </div>

        {/* 主字标 */}
        <div
          style={{
            marginTop: 18,
            opacity: titleT,
            transform: `translateY(${titleY}px)`,
            display: 'flex',
            alignItems: 'baseline',
            gap: 20,
          }}
        >
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 72,
              fontWeight: 800,
              letterSpacing: '0.06em',
              color: STUDIO.ink,
              textShadow: '0 6px 28px rgba(0, 0, 0, 0.65)',
              lineHeight: 1.1,
            }}
          >
            声墨四六级
          </span>
          <span
            style={{
              fontFamily: FONTS.display,
              fontSize: 66,
              fontStyle: 'italic',
              color: STUDIO.accentGlow,
              letterSpacing: '0.01em',
              lineHeight: 1.1,
            }}
          >
            Vox &amp; Ink
          </span>
        </div>

        {/* 副标语（≥34px，保持 60f 饱满静止可读） */}
        <div
          style={{
            marginTop: 14,
            opacity: titleT,
            transform: `translateY(${titleY}px)`,
            fontFamily: FONTS.sans,
            fontSize: 38,
            fontWeight: 600,
            letterSpacing: '0.16em',
            color: STUDIO.accentLight,
            lineHeight: 1.25,
          }}
        >
          听清每一句，写好每一笔
        </div>

        {/* 底部版本 / 技术栈注脚 */}
        <div
          style={{
            marginTop: 26,
            opacity: footerT,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 16,
            padding: '10px 26px',
            borderRadius: 999,
            backgroundColor: 'rgba(16, 28, 48, 0.78)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            fontFamily: FONTS.mono,
            fontSize: 18,
            letterSpacing: '0.12em',
            color: STUDIO.ink2,
          }}
        >
          <span>VOX &amp; INK DESKTOP</span>
          <span style={{ color: STUDIO.accent }}>·</span>
          <span>ELECTRON + REACT + TYPESCRIPT</span>
          <span style={{ color: STUDIO.accent }}>·</span>
          <span>LOCAL FIRST · CET-4 &amp; CET-6</span>
        </div>
      </div>

      {/* 6. 末 15f（f165–180）优雅淡出遮罩 */}
      {endFadeMask > 0 ? (
        <AbsoluteFill
          style={{
            backgroundColor: '#080E1A',
            opacity: endFadeMask,
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
