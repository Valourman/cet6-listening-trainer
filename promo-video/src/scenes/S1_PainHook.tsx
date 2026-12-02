import React from 'react';
import { AbsoluteFill, Easing, interpolate } from 'remotion';
import { DARK_INK, EDITORIAL, FONTS, SEMANTIC } from '../theme';
import { useFrame30 } from '../timeline';

export const S1_DEFAULTS = {
  pain1: '满屏弹窗 · 买课推销',
  pain2: 'VIP 会员 · 逐套收费',
  pain3: '网页割裂 · 断网即废',
  revealTitle: '纯本地 · 零广告 · 全开源',
  revealSub: '声墨四六级 · Vox & Ink v0.2.0',
  accentColor: EDITORIAL.accent,
  dangerColor: SEMANTIC.danger,
  titleSize: 78,
  subSize: 34,
  duration: 120,
} as const;

export type S1Props = Partial<{
  pain1: string;
  pain2: string;
  pain3: string;
  revealTitle: string;
  revealSub: string;
  accentColor: string;
  dangerColor: string;
  titleSize: number;
  subSize: number;
  duration: number;
}>;

// 时间轴常量（120f = 4.0s @ 30fps, B0–B8）
const CUT_1 = 0;
const CUT_2 = 15;
const CUT_3 = 30;
const BLACK_START = 45; // 6f 纯黑静默（f45–f51）
const TEAR_START = 51; // 24f glitch-displace 16条带撕裂（f51–f75）
const SWITCH_FRAME = 69; // 抖动衰减中硬切暖纸底
const TEAR_END = 75; // 75f 起摘罩真出裸 B，90–120f 真静止 30f

const STRIPS = 16;
const H = 1080;
const STRIP_H = H / STRIPS; // 67.5
const AMP = 70; // 峰值错位 ±70px（严格不降档）

/** 确定性伪随机（禁止 Math.random / Date.now） */
const hash = (n: number): number => {
  const s = Math.sin(n * 127.3) * 43758.5453;
  return s - Math.floor(s);
};

/** 速剪镜头内部线性微推（1 -> 1.04，避免静帧幻灯片感） */
const pushScale = (frame: number, start: number): number =>
  interpolate(frame, [start, start + 15], [1, 1.04], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

interface PainLayerProps {
  painIndex: 1 | 2 | 3;
  painText: string;
  dangerColor: string;
}

const PainStage: React.FC<PainLayerProps> = ({ painIndex, painText, dangerColor }) => {
  if (painIndex === 1) {
    return (
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 42%, #241918 0%, ${DARK_INK.canvas} 72%)`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: FONTS.sans,
        }}
      >
        {/* 模拟杂乱弹窗层叠 */}
        <div
          style={{
            position: 'absolute',
            width: 1180,
            height: 620,
            borderRadius: 20,
            background: '#1E1A18',
            border: '2px solid #3D312E',
            transform: 'translate(-120px, -60px) rotate(-2deg)',
            opacity: 0.55,
          }}
        />
        <div
          style={{
            position: 'absolute',
            width: 1080,
            height: 540,
            borderRadius: 20,
            background: '#251D1B',
            border: `2px solid ${dangerColor}`,
            transform: 'translate(110px, 70px) rotate(1.8deg)',
            opacity: 0.72,
          }}
        />
        {/* 主痛点弹窗 */}
        <div
          style={{
            position: 'relative',
            width: 1060,
            padding: '54px 64px',
            borderRadius: 24,
            background: '#1A1614',
            border: `2.5px solid ${dangerColor}`,
            boxShadow: '0 32px 90px rgba(0, 0, 0, 0.75)',
            display: 'flex',
            flexDirection: 'column',
            gap: 28,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                padding: '10px 20px',
                borderRadius: 999,
                background: 'rgba(179, 59, 46, 0.2)',
                border: `1px solid ${dangerColor}`,
                color: '#F59F95',
                fontSize: 32,
                fontWeight: 700,
                letterSpacing: '0.06em',
              }}
            >
              限时弹窗广告 · 01
            </div>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                border: '1.5px solid #594A47',
                color: '#A8A092',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 24,
                fontFamily: FONTS.mono,
              }}
            >
              ×
            </div>
          </div>
          <div
            style={{
              fontSize: 68,
              fontWeight: 800,
              color: '#F7EFE6',
              letterSpacing: '0.02em',
              lineHeight: 1.18,
            }}
          >
            {painText}
          </div>
          <div style={{ display: 'flex', gap: 18 }}>
            <div
              style={{
                padding: '14px 28px',
                borderRadius: 12,
                background: dangerColor,
                color: '#FFFFFF',
                fontSize: 32,
                fontWeight: 700,
              }}
            >
              立即抢购 ¥299 冲刺班
            </div>
            <div
              style={{
                padding: '14px 28px',
                borderRadius: 12,
                border: '1.5px solid #4A403D',
                color: '#9C9286',
                fontSize: 32,
                fontWeight: 500,
              }}
            >
              3 秒后再次弹出
            </div>
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  if (painIndex === 2) {
    return (
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 45%, #231D15 0%, ${DARK_INK.canvas} 72%)`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: FONTS.sans,
        }}
      >
        <div
          style={{
            width: 1080,
            padding: '56px 68px',
            borderRadius: 24,
            background: '#1B1813',
            border: '2.5px solid #B45309',
            boxShadow: '0 32px 90px rgba(0, 0, 0, 0.78)',
            display: 'flex',
            flexDirection: 'column',
            gap: 26,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                padding: '10px 20px',
                borderRadius: 999,
                background: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid #F59E0B',
                color: '#FBBF24',
                fontSize: 32,
                fontWeight: 700,
                letterSpacing: '0.06em',
              }}
            >
              付费墙锁定 · 02
            </div>
            <div
              style={{
                fontFamily: FONTS.mono,
                fontSize: 36,
                fontWeight: 700,
                color: '#FBBF24',
              }}
            >
              ¥198 / 年
            </div>
          </div>
          <div
            style={{
              fontSize: 68,
              fontWeight: 800,
              color: '#F7EFE6',
              letterSpacing: '0.02em',
              lineHeight: 1.18,
            }}
          >
            {painText}
          </div>
          <div style={{ display: 'flex', gap: 16 }}>
            {['历年真题精听', '阅读双栏解析', '高频词库'].map((tag) => (
              <div
                key={tag}
                style={{
                  padding: '12px 22px',
                  borderRadius: 10,
                  background: '#27221B',
                  border: '1px solid #493D2D',
                  color: '#C7BAA7',
                  fontSize: 32,
                  fontWeight: 600,
                }}
              >
                🔒 {tag}
              </div>
            ))}
          </div>
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 58% 40%, #161C24 0%, #0E1117 75%)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: FONTS.sans,
      }}
    >
      <div
        style={{
          width: 960,
          padding: '44px 52px',
          borderRadius: 22,
          background: '#161B22',
          border: '2px solid #394659',
          boxShadow: '0 28px 80px rgba(0,0,0,0.8)',
          display: 'flex',
          flexDirection: 'column',
          gap: 22,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignSelf: 'flex-start',
            padding: '8px 18px',
            borderRadius: 999,
            background: 'rgba(179, 59, 46, 0.2)',
            border: `1px solid ${dangerColor}`,
            color: '#F59F95',
            fontFamily: FONTS.mono,
            fontSize: 28,
            fontWeight: 700,
          }}
        >
          ERR_INTERNET_DISCONNECTED · 03
        </div>
        <div
          style={{
            fontSize: 54,
            fontWeight: 800,
            color: '#EFEBE2',
            lineHeight: 1.2,
          }}
        >
          {painText}
        </div>
        <div style={{ fontSize: 30, color: '#9AA8BF', fontWeight: 500 }}>
          听力/阅读/背词分散在 4 个网页 · 音频加载失败
        </div>
      </div>
    </AbsoluteFill>
  );
};

interface RevealBoardProps {
  revealTitle: string;
  revealSub: string;
  accentColor: string;
  titleSize: number;
  subSize: number;
  riseY: number;
  opacity: number;
}

const RevealBoard: React.FC<RevealBoardProps> = ({
  revealTitle,
  revealSub,
  accentColor,
  titleSize,
  subSize,
  riseY,
  opacity,
}) => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(ellipse at 50% 45%, ${EDITORIAL.surface} 0%, ${EDITORIAL.canvas} 68%, ${EDITORIAL.sunken} 100%)`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: FONTS.sans,
      overflow: 'hidden',
    }}
  >
    {/* 纸墨格线纹理暗示 */}
    <div
      style={{
        position: 'absolute',
        inset: 44,
        border: `1.5px solid ${EDITORIAL.line}`,
        borderRadius: 20,
        pointerEvents: 'none',
      }}
    />
    <div
      style={{
        opacity,
        transform: `translateY(${riseY}px)`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 28,
        textAlign: 'center',
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 14,
          padding: '10px 26px',
          borderRadius: 999,
          background: EDITORIAL.accentSoft,
          border: `1.5px solid ${accentColor}`,
          color: accentColor,
          fontFamily: FONTS.mono,
          fontSize: Math.max(32, subSize - 2),
          fontWeight: 700,
          letterSpacing: '0.1em',
        }}
      >
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: 5,
            background: accentColor,
          }}
        />
        {revealSub}
      </div>

      <div
        style={{
          fontSize: titleSize,
          fontWeight: 800,
          color: EDITORIAL.ink,
          letterSpacing: '0.04em',
          lineHeight: 1.15,
        }}
      >
        {revealTitle}
      </div>

      <div
        style={{
          width: 140,
          height: 5,
          borderRadius: 3,
          background: accentColor,
        }}
      />
    </div>
  </AbsoluteFill>
);

export const S1_PainHook: React.FC<S1Props> = (props) => {
  const cfg = { ...S1_DEFAULTS, ...props };
  const frame = useFrame30();

  // —— 阶段 1–3：三连 15f 痛点速剪（trailer-bumper） ——
  if (frame < BLACK_START) {
    if (frame < CUT_2) {
      const s = pushScale(frame, CUT_1);
      return (
        <AbsoluteFill style={{ overflow: 'hidden', background: DARK_INK.canvas }}>
          <div style={{ width: 1920, height: 1080, transform: `scale(${s})`, transformOrigin: '50% 50%' }}>
            <PainStage painIndex={1} painText={cfg.pain1} dangerColor={cfg.dangerColor} />
          </div>
        </AbsoluteFill>
      );
    }
    if (frame < CUT_3) {
      const s = pushScale(frame, CUT_2);
      return (
        <AbsoluteFill style={{ overflow: 'hidden', background: DARK_INK.canvas }}>
          <div style={{ width: 1920, height: 1080, transform: `scale(${s})`, transformOrigin: '50% 50%' }}>
            <PainStage painIndex={2} painText={cfg.pain2} dangerColor={cfg.dangerColor} />
          </div>
        </AbsoluteFill>
      );
    }
    // 镜头 3：1.45x 局部特写构图，明显区别于前两镜
    const s = 1.38 * pushScale(frame, CUT_3);
    return (
      <AbsoluteFill style={{ overflow: 'hidden', background: DARK_INK.canvas }}>
        <div style={{ width: 1920, height: 1080, transform: `scale(${s})`, transformOrigin: '58% 42%' }}>
          <PainStage painIndex={3} painText={cfg.pain3} dangerColor={cfg.dangerColor} />
        </div>
      </AbsoluteFill>
    );
  }

  // —— 阶段 4：6f 纯黑静默（f45–f51，严禁放置任何元素） ——
  if (frame < TEAR_START) {
    return <div style={{ width: 1920, height: 1080, background: '#000000' }} />;
  }

  // 揭示页入场动画（f69 起随切点微升落定，f90 起完全静止 30f）
  const revealOpacity = interpolate(frame, [SWITCH_FRAME, SWITCH_FRAME + 12], [0.2, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const revealRise = interpolate(frame, [SWITCH_FRAME, SWITCH_FRAME + 16], [32, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  const renderTarget = (showReveal: boolean) =>
    showReveal ? (
      <RevealBoard
        revealTitle={cfg.revealTitle}
        revealSub={cfg.revealSub}
        accentColor={cfg.accentColor}
        titleSize={cfg.titleSize}
        subSize={cfg.subSize}
        riseY={revealRise}
        opacity={revealOpacity}
      />
    ) : (
      <PainStage painIndex={3} painText={cfg.pain3} dangerColor={cfg.dangerColor} />
    );

  // —— 阶段 6：f75 起摘罩直出裸 B（条件卸载条带、重影、filter），f90–f120 真静止 30f ——
  if (frame >= TEAR_END) {
    return renderTarget(true);
  }

  // —— 阶段 5：f51–f75 16 条带 glitch-displace 噪声撕裂 ——
  const isRevealed = frame >= SWITCH_FRAME;
  const rise = interpolate(frame, [TEAR_START, TEAR_START + 4], [0, 1], {
    easing: Easing.out(Easing.cubic),
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const decay = interpolate(frame, [TEAR_END - 8, TEAR_END], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const env = Math.min(rise, decay);

  return (
    <AbsoluteFill style={{ background: DARK_INK.canvas, overflow: 'hidden' }}>
      {/* 底垫完整页，防止条带横移露底缝 */}
      <AbsoluteFill>{renderTarget(isRevealed)}</AbsoluteFill>

      {/* 明暗错位重影（+12px 压暗 / -12px 反相提亮） */}
      <AbsoluteFill
        style={{
          transform: 'translateX(12px)',
          opacity: 0.35 * env,
          filter: 'brightness(0.45)',
        }}
      >
        {renderTarget(isRevealed)}
      </AbsoluteFill>
      <AbsoluteFill
        style={{
          transform: 'translateX(-12px)',
          opacity: 0.28 * env,
          filter: 'invert(1)',
        }}
      >
        {renderTarget(isRevealed)}
      </AbsoluteFill>

      {/* 16 条水平条带 */}
      {Array.from({ length: STRIPS }).map((_, i) => {
        const dx = (hash(i * 31 + frame * 7) * 2 - 1) * AMP * env;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              top: i * STRIP_H,
              left: 0,
              width: 1920,
              height: STRIP_H,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: 1920,
                height: H,
                transform: `translate(${dx.toFixed(2)}px, ${-i * STRIP_H}px)`,
              }}
            >
              {renderTarget(isRevealed)}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
