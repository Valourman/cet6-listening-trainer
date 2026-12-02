import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
} from 'remotion';
import { Caption } from '../lib/Caption';
import { EDITORIAL, FONTS, MOTION_TOKENS, SEMANTIC } from '../theme';
import { f30, getShotById, useFrame30 } from '../timeline';

export const S6_DEFAULTS = {
  stat1Value: '3.79万',
  stat1Label: '离线权威词典',
  stat2Value: 'SM-2',
  stat2Label: '间隔重复记忆',
  stat3Value: '0ms',
  stat3Label: '断网即时查词',
  captionText: '3.79 万离线词典 · SM-2 间隔重复记忆流',
  accentColor: EDITORIAL.accent,
  duration: getShotById('S6_VocabFlip').duration,
};

export type S6VocabFlipProps = Partial<typeof S6_DEFAULTS>;

const CW = 460;
const CH = 350;
const GAP = 56;
const X0 = (1920 - (CW * 3 + GAP * 2)) / 2; // 214
const Y = 295;

// 节拍参数：卡 i 起点 14 + i*8 -> 18f 翻至 192° -> 8f 回弹至 180°
// 末卡于 30+26=56f 彻底落定，56-120f 共 64f 真静止（含 Breakdown 呼吸）
// 验收帧 f728 (局部 38f) 正好命中卡 2 侧棱 90° 高光扫过！
const FLIP_START = 14;
const STAGGER = 8;
const FLIP_DUR = 18;
const SETTLE = 8;
const OVERSHOOT = 12;

const VOCAB_FRONTS = [
  {
    word: 'resilient',
    phonetic: '/rɪˈzɪliənt/',
    pos: 'adj.',
    meaning: '有弹性的；能迅速恢复的',
    tag: 'CET-6 高频 · 词频 #412',
  },
  {
    word: 'ubiquitous',
    phonetic: '/juːˈbɪkwɪtəs/',
    pos: 'adj.',
    meaning: '无所不在的；普遍存在的',
    tag: 'SM-2 复习 · 间隔 7 天',
  },
  {
    word: 'pragmatic',
    phonetic: '/præɡˈmætɪk/',
    pos: 'adj.',
    meaning: '务实的；讲究实效的',
    tag: '本地离线 · 0ms 检索',
  },
] as const;

const angleAt = (f: number, i: number): number => {
  const s = FLIP_START + i * STAGGER;
  if (f < s + FLIP_DUR) {
    return interpolate(f, [s, s + FLIP_DUR], [0, 180 + OVERSHOOT], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.bezier(0.55, 0, 0.3, 1),
    });
  }
  return interpolate(f, [s + FLIP_DUR, s + FLIP_DUR + SETTLE], [180 + OVERSHOOT, 180], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.poly(5)),
  });
};

// 随角度移动的加深灰高光带：白底用加深不用提亮，严格裁进 borderRadius: 20 内
const Sheen: React.FC<{ angle: number }> = ({ angle }) => {
  const pos = interpolate(angle, [35, 145], [-25, 115], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const op = Math.max(0, 1 - Math.abs(angle - 90) / 55);
  if (op <= 0.004) return null;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: 20,
        pointerEvents: 'none',
        opacity: op,
        background: `linear-gradient(105deg, rgba(0,0,0,0) ${pos - 14}%, rgba(0,0,0,0.32) ${pos}%, rgba(0,0,0,0) ${pos + 14}%)`,
      }}
    />
  );
};

const FlipCard: React.FC<{
  i: number;
  frame: number;
  statValue: string;
  statLabel: string;
  accentColor: string;
}> = ({ i, frame, statValue, statLabel, accentColor }) => {
  const angle = angleAt(frame, i);
  const front = VOCAB_FRONTS[i];

  return (
    <div
      style={{
        position: 'absolute',
        left: X0 + i * (CW + GAP),
        top: Y,
        width: CW,
        height: CH,
        perspective: 1200,
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
          transformStyle: 'preserve-3d',
          transform: `rotateY(${angle}deg)`,
        }}
      >
        {/* 正面：出版级词典记忆卡片 */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backfaceVisibility: 'hidden',
            background: EDITORIAL.surface,
            border: `2px solid ${EDITORIAL.line}`,
            borderRadius: 20,
            boxSizing: 'border-box',
            boxShadow: '0 18px 46px rgba(31, 28, 24, 0.10)',
            padding: '28px 30px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 15,
                color: accentColor,
                background: EDITORIAL.accentSoft,
                padding: '4px 12px',
                borderRadius: 99,
                fontWeight: 700,
              }}
            >
              {front.tag}
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 16, color: EDITORIAL.ink2 }}>
              #{i + 1}
            </span>
          </div>

          <div>
            <div
              style={{
                fontFamily: FONTS.serif,
                fontSize: 52,
                fontWeight: 700,
                color: EDITORIAL.ink,
                letterSpacing: '-0.02em',
                lineHeight: 1.1,
              }}
            >
              {front.word}
            </div>
            <div
              style={{
                fontFamily: FONTS.mono,
                fontSize: 20,
                color: EDITORIAL.ink2,
                marginTop: 8,
              }}
            >
              {front.phonetic} · {front.pos}
            </div>
            <div
              style={{
                fontFamily: FONTS.sans,
                fontSize: 24,
                fontWeight: 600,
                color: EDITORIAL.ink,
                marginTop: 14,
              }}
            >
              {front.meaning}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              gap: 10,
              paddingTop: 14,
              borderTop: `1px solid ${EDITORIAL.line}`,
            }}
          >
            {['生疏 1d', '模糊 3d', '掌握 7d'].map((btn, bi) => (
              <div
                key={btn}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  padding: '8px 0',
                  borderRadius: 10,
                  fontFamily: FONTS.sans,
                  fontSize: 16,
                  fontWeight: 600,
                  background: bi === 2 ? SEMANTIC.successSoft : EDITORIAL.sunken,
                  color: bi === 2 ? SEMANTIC.success : EDITORIAL.ink2,
                }}
              >
                {btn}
              </div>
            ))}
          </div>
          <Sheen angle={angle} />
        </div>

        {/* 背面：大号核心结论数字 + 清晰标签 */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backfaceVisibility: 'hidden',
            transform: 'rotateY(180deg)',
            background: EDITORIAL.surface,
            border: `2.5px solid ${accentColor}`,
            borderRadius: 20,
            boxSizing: 'border-box',
            boxShadow: '0 20px 52px rgba(29, 79, 122, 0.14)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            overflow: 'hidden',
          }}
        >
          <span
            style={{
              fontFamily: FONTS.sans,
              fontWeight: 800,
              fontSize: 94,
              color: EDITORIAL.ink,
              letterSpacing: '-0.03em',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1.05,
            }}
          >
            {statValue}
          </span>
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 34,
              fontWeight: 700,
              color: accentColor,
              padding: '6px 20px',
              borderRadius: 99,
              background: EDITORIAL.accentSoft,
            }}
          >
            {statLabel}
          </span>
          <Sheen angle={angle} />
        </div>
      </div>
    </div>
  );
};

export const S6_VocabFlip: React.FC<S6VocabFlipProps> = (props) => {
  const cfg = { ...S6_DEFAULTS, ...props };
  const frame = useFrame30();

  const stats = [
    [cfg.stat1Value, cfg.stat1Label],
    [cfg.stat2Value, cfg.stat2Label],
    [cfg.stat3Value, cfg.stat3Label],
  ] as const;

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas, overflow: 'hidden' }}>
      {/* 真实词书页面柔和底纹 */}
      <Img
        src={staticFile('textures/vocab-center.png')}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: 0.14,
          filter: 'blur(3px)',
        }}
      />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(248,245,238,0.55), rgba(248,245,238,0.92) 85%)',
        }}
      />

      {/* 顶部眉标 */}
      <div
        style={{
          position: 'absolute',
          top: 120,
          left: 0,
          right: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <div
          style={{
            fontFamily: FONTS.mono,
            fontSize: 32,
            fontWeight: 700,
            letterSpacing: '0.14em',
            color: cfg.accentColor,
          }}
        >
          OFFLINE LEXICON & SM-2 MEMORY
        </div>
      </div>

      {/* 三张 3D 翻面揭示卡 */}
      {stats.map(([val, label], i) => (
        <FlipCard
          key={i}
          i={i}
          frame={frame}
          statValue={val}
          statLabel={label}
          accentColor={cfg.accentColor}
        />
      ))}

      {/* 底部高可读叙事字幕 */}
      <Caption
        text={cfg.captionText}
        subtext="OFFLINE SM-2"
        mode="light"
        fontSize={MOTION_TOKENS.subtitleSizeMain}
        duration={cfg.duration - f30(10)}
        bottom={44}
        accentColor={cfg.accentColor}
      />
    </AbsoluteFill>
  );
};
