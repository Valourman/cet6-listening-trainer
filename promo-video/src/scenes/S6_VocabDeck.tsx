import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion';
import { PageCam } from '../lib/PageCam';
import { dampedSettle } from '../lib/helpers/motion';
import { DARK_INK, FONTS } from '../theme';

interface VocabCardSpec {
  id: string;
  word: string;
  phonetic: string;
  meaning: string;
  freqLabel: string;
  deckTag: string;
  deckAccent: string;
  sentencePrefix: string;
  sentenceHighlight: string;
  sentenceSuffix: string;
  startFrame: number;
  landFrame: number;
  arcSide: number;
  initRot: number;
}

/** 6 张高质感出版级真题词汇记忆卡（精准对齐 sfxTimeline f15, 31, 45, 57, 67, 75 落点） */
const VOCAB_CARDS: readonly VocabCardSpec[] = [
  {
    id: 'ubiquitous',
    word: 'ubiquitous',
    phonetic: '/juːˈbɪk.wɪ.təs/',
    meaning: 'adj. 无处不在的；普遍存在的',
    freqLabel: 'CET-6 考频 ★★★',
    deckTag: 'CET-6 · 3,871',
    deckAccent: '#6BA6E8',
    sentencePrefix: 'Digital tools have become ',
    sentenceHighlight: 'ubiquitous',
    sentenceSuffix: ' in modern classrooms.',
    startFrame: 2,
    landFrame: 15,
    arcSide: -180,
    initRot: -11,
  },
  {
    id: 'resilience',
    word: 'resilience',
    phonetic: '/rɪˈzɪl.jəns/',
    meaning: 'n. 韧性；恢复力；适应力',
    freqLabel: '写译高频 · 加分词',
    deckTag: 'CET-6 · 3,871',
    deckAccent: '#6BA6E8',
    sentencePrefix: 'Long-term ',
    sentenceHighlight: 'resilience',
    sentenceSuffix: ' depends on steady academic innovation.',
    startFrame: 18,
    landFrame: 31,
    arcSide: 20,
    initRot: 7,
  },
  {
    id: 'paradigm',
    word: 'paradigm',
    phonetic: '/ˈpær.ə.daɪm/',
    meaning: 'n. 范式；典范；思维模式',
    freqLabel: '阅读精读 · 高频',
    deckTag: 'CET-6 · 3,871',
    deckAccent: '#6BA6E8',
    sentencePrefix: 'Remote collaboration marks a shift in the work ',
    sentenceHighlight: 'paradigm',
    sentenceSuffix: '.',
    startFrame: 33,
    landFrame: 45,
    arcSide: 190,
    initRot: 12,
  },
  {
    id: 'mitigate',
    word: 'mitigate',
    phonetic: '/ˈmɪt.ɪ.ɡeɪt/',
    meaning: 'v. 缓和；减轻；缓解风险',
    freqLabel: 'CET-4 考频 ★★★',
    deckTag: 'CET-4 · 3,999',
    deckAccent: '#F59E0B',
    sentencePrefix: 'Urban green belts help ',
    sentenceHighlight: 'mitigate',
    sentenceSuffix: ' extreme climate risks.',
    startFrame: 46,
    landFrame: 57,
    arcSide: -160,
    initRot: -9,
  },
  {
    id: 'unprecedented',
    word: 'unprecedented',
    phonetic: '/ʌnˈpres.ɪ.den.tɪd/',
    meaning: 'adj. 前所未有的；空前的',
    freqLabel: '听力长对话高频',
    deckTag: 'CET-4 · 3,999',
    deckAccent: '#F59E0B',
    sentencePrefix: 'Learners face an ',
    sentenceHighlight: 'unprecedented',
    sentenceSuffix: ' wave of open resources.',
    startFrame: 57,
    landFrame: 67,
    arcSide: 15,
    initRot: 6,
  },
  {
    id: 'synergy',
    word: 'synergy',
    phonetic: '/ˈsɪn.ə.dʒi/',
    meaning: 'n. 协同效应；增效作用',
    freqLabel: '固定搭配 · 选项核心',
    deckTag: '高频短语 · 1,500',
    deckAccent: '#34D399',
    sentencePrefix: 'Listening and reading work in ',
    sentenceHighlight: 'synergy',
    sentenceSuffix: ' to build fluency.',
    startFrame: 67,
    landFrame: 75,
    arcSide: 170,
    initRot: 10,
  },
] as const;

const DECK_CHIPS = [
  { label: 'CET-4 核心词书', count: '3,999', accent: '#F59E0B' },
  { label: 'CET-6 考纲词书', count: '3,871', accent: '#6BA6E8' },
  { label: '真题高频短语', count: '1,500', accent: '#34D399' },
] as const;

const CARD_W = 532;
const CARD_H = 266;
const COL_GAP = 28;
const ROW_GAP = 24;
const GRID_LEFT = (1920 - (CARD_W * 3 + COL_GAP * 2)) / 2; // 134px
const GRID_TOP = 166;

/** S6: Dark Ink 暗墨场 · 物理发牌硬加速弧线入场 + 45f 饱满静止呼吸 */
export const S6_VocabDeck: React.FC = () => {
  const frame = useCurrentFrame();

  const headerOpacity = interpolate(frame, [0, 12], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const headerY = interpolate(frame, [0, 14], [-18, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // 底部高对比双语字幕：主 ≥58px，副 ≥34px
  const capIn = interpolate(frame, [10, 22], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const capOut = interpolate(frame, [108, 120], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const capOpacity = capIn * capOut;
  const capY = interpolate(frame, [10, 22], [18, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // f75 以后整体保持稳健静止呼吸，仅做一道极轻的暗墨丝绸光泽掠过
  const breathSweep = interpolate(frame, [76, 114], [-35, 135], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.sin),
  });

  // 牌堆底座仅在发牌过程显示，f78 后优雅收隐
  const deckBaseOpacity =
    interpolate(frame, [0, 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) *
    interpolate(frame, [73, 82], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: DARK_INK.canvas, overflow: 'hidden' }}>
      {/* 1. 真实词汇中心页面作为暗墨基底（PageCam CSS zoom 抗模糊） */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: 0.24,
          filter: 'invert(0.92) hue-rotate(180deg) contrast(1.06) saturate(0.75)',
        }}
      >
        <PageCam
          src="textures/vocab-center.png"
          pageW={5760}
          pageH={3600}
          backgroundColor={DARK_INK.canvas}
          keys={[
            { frame: 0, cx: 2880, cy: 1760, zoom: 0.34, rotX: 3, persp: 1800 },
            { frame: 75, cx: 2880, cy: 1720, zoom: 0.352, rotX: 0, persp: 1800 },
            { frame: 120, cx: 2880, cy: 1720, zoom: 0.352, rotX: 0, persp: 1800 },
          ]}
        />
      </div>

      {/* 暗墨径向沉浸蒙版与顶角冷蓝微光 */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse 86% 74% at 50% 42%, rgba(19,17,14,0.58) 0%, rgba(19,17,14,0.92) 72%, #13110E 100%)',
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 22% 14%, rgba(107, 166, 232, 0.14), transparent 46%), radial-gradient(circle at 82% 22%, rgba(245, 158, 11, 0.08), transparent 42%)',
          pointerEvents: 'none',
        }}
      />

      {/* 2. Dark Ink 顶栏：模块定位 + 真题词书总量徽标 */}
      <div
        style={{
          position: 'absolute',
          top: 48,
          left: GRID_LEFT,
          right: GRID_LEFT,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          opacity: headerOpacity,
          transform: `translateY(${headerY}px)`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div
            style={{
              padding: '7px 16px',
              borderRadius: 999,
              border: `1px solid ${DARK_INK.line}`,
              backgroundColor: 'rgba(29, 26, 22, 0.9)',
              fontFamily: FONTS.mono,
              fontSize: 16,
              letterSpacing: '0.14em',
              color: DARK_INK.accent,
            }}
          >
            05 · VOCABULARY DECK
          </div>
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: 28,
              fontWeight: 600,
              color: DARK_INK.ink,
              letterSpacing: '0.02em',
            }}
          >
            近 10 年真题考频词库 · 原句语境精背
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {DECK_CHIPS.map((chip) => (
            <div
              key={chip.label}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 16px',
                borderRadius: 12,
                backgroundColor: 'rgba(29, 26, 22, 0.92)',
                border: `1px solid ${DARK_INK.line}`,
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  backgroundColor: chip.accent,
                }}
              />
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 17,
                  color: DARK_INK.ink2,
                }}
              >
                {chip.label}
              </span>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 18,
                  fontWeight: 700,
                  color: DARK_INK.ink,
                }}
              >
                {chip.count}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 3. 3x2 网格槽位背框（体现卡片精准嵌入页面槽位的秩序感） */}
      {VOCAB_CARDS.map((card, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const slotX = GRID_LEFT + col * (CARD_W + COL_GAP);
        const slotY = GRID_TOP + row * (CARD_H + ROW_GAP);

        return (
          <div
            key={`slot-${card.id}`}
            style={{
              position: 'absolute',
              left: slotX,
              top: slotY,
              width: CARD_W,
              height: CARD_H,
              borderRadius: 20,
              border: '1px dashed rgba(168, 160, 146, 0.16)',
              backgroundColor: 'rgba(14, 12, 10, 0.42)',
            }}
          />
        );
      })}

      {/* 发牌来源底部牌堆意象 */}
      <div
        style={{
          position: 'absolute',
          left: 960 - 150,
          bottom: 138,
          width: 300,
          height: 22,
          borderRadius: 999,
          background: 'radial-gradient(ellipse at center, rgba(107,166,232,0.28), transparent 72%)',
          opacity: deckBaseOpacity,
          pointerEvents: 'none',
        }}
      />

      {/* 4. 6 张物理发牌弧线飞入的高质感词汇记忆卡 */}
      {VOCAB_CARDS.map((card, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const targetX = GRID_LEFT + col * (CARD_W + COL_GAP);
        const targetY = GRID_TOP + row * (CARD_H + ROW_GAP);

        // 牌堆起点（画面底部正中央）
        const originX = 960 - CARD_W / 2;
        const originY = 1040;

        // 硬加速曲线：起手猛烈甩出、末段精准嵌槽制动
        const flightT = interpolate(frame, [card.startFrame, card.landFrame], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.bezier(0.18, 0.88, 0.22, 1),
        });

        // 二次贝塞尔弧线：B(t) = (1-t)^2 P0 + 2(1-t)t P1 + t^2 P2
        const ctrlX = (originX + targetX) * 0.5 + card.arcSide;
        const ctrlY = Math.min(originY, targetY) - 70;
        const inv = 1 - flightT;
        const curX = inv * inv * originX + 2 * inv * flightT * ctrlX + flightT * flightT * targetX;
        const curY = inv * inv * originY + 2 * inv * flightT * ctrlY + flightT * flightT * targetY;

        // 落定瞬间欠阻尼按压回弹
        const settleBounce = dampedSettle(frame - card.landFrame, 0.24, 0.34);
        const cardScale =
          interpolate(flightT, [0, 0.72, 1], [0.58, 1.03, 1]) - settleBounce * 0.022;
        const cardRot = interpolate(flightT, [0, 1], [card.initRot, 0]);
        const cardOpacity = interpolate(flightT, [0, 0.16, 1], [0, 1, 1]);

        // 落槽后瞬时高光脉冲（持续 12 帧后收敛为精工暗墨边）
        const lockGlow = interpolate(
          frame,
          [card.landFrame - 1, card.landFrame + 2, card.landFrame + 14],
          [0, 1, 0],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
        );

        const isSettled = frame >= card.landFrame;

        return (
          <div
            key={card.id}
            style={{
              position: 'absolute',
              left: curX,
              top: curY,
              width: CARD_W,
              height: CARD_H,
              opacity: cardOpacity,
              transform: `scale(${cardScale}) rotate(${cardRot}deg)`,
              transformOrigin: 'center center',
              borderRadius: 20,
              backgroundColor: DARK_INK.surface,
              border: `1px solid ${
                lockGlow > 0.12
                  ? card.deckAccent
                  : isSettled
                    ? 'rgba(239, 235, 226, 0.14)'
                    : DARK_INK.line
              }`,
              boxShadow:
                lockGlow > 0.05
                  ? `0 18px 46px rgba(0,0,0,0.58), 0 0 ${Math.round(28 * lockGlow)}px ${card.deckAccent}55`
                  : '0 16px 40px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
              padding: '22px 26px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              overflow: 'hidden',
            }}
          >
            {/* 呼吸阶段极柔和的纸面丝绸光泽 */}
            {frame >= 75 ? (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: `linear-gradient(112deg, transparent ${breathSweep - 24}%, rgba(255,255,255,0.045) ${breathSweep}%, transparent ${breathSweep + 24}%)`,
                  pointerEvents: 'none',
                }}
              />
            ) : null}

            {/* 顶部标签行：词书标签 + 考频徽标 */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 15,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  color: card.deckAccent,
                  padding: '4px 11px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(14, 12, 10, 0.72)',
                  border: `1px solid ${card.deckAccent}44`,
                }}
              >
                {card.deckTag}
              </span>
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 15,
                  fontWeight: 600,
                  color: DARK_INK.ink2,
                }}
              >
                {card.freqLabel}
              </span>
            </div>

            {/* 核心单词 + 音标 + 释义 */}
            <div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontFamily: FONTS.serif,
                    fontSize: 40,
                    fontWeight: 700,
                    color: DARK_INK.ink,
                    letterSpacing: '-0.01em',
                    lineHeight: 1.08,
                  }}
                >
                  {card.word}
                </span>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 18,
                    color: DARK_INK.accent,
                  }}
                >
                  {card.phonetic}
                </span>
              </div>
              <div
                style={{
                  marginTop: 6,
                  fontFamily: FONTS.sans,
                  fontSize: 19,
                  fontWeight: 500,
                  color: '#D5CFC3',
                }}
              >
                {card.meaning}
              </div>
            </div>

            {/* 真题原句片段 */}
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                backgroundColor: DARK_INK.sunken,
                borderLeft: `3px solid ${card.deckAccent}`,
                fontFamily: FONTS.serif,
                fontSize: 17,
                lineHeight: 1.42,
                color: DARK_INK.ink2,
              }}
            >
              <span>{card.sentencePrefix}</span>
              <span style={{ color: DARK_INK.ink, fontWeight: 700, textDecoration: 'underline', textDecorationColor: card.deckAccent }}>
                {card.sentenceHighlight}
              </span>
              <span>{card.sentenceSuffix}</span>
            </div>
          </div>
        );
      })}

      {/* 5. 底部渐变 Scrim 遮罩 + 1080p 高对比双行字幕（主 60px / 副 35px） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 310,
          background:
            'linear-gradient(to top, rgba(14, 12, 10, 0.96) 0%, rgba(19, 17, 14, 0.84) 54%, rgba(19, 17, 14, 0) 100%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 44,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          opacity: capOpacity,
          transform: `translateY(${capY}px)`,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 60,
            fontWeight: 700,
            letterSpacing: '0.03em',
            color: DARK_INK.ink,
            textShadow: '0 4px 24px rgba(0,0,0,0.65)',
            lineHeight: 1.15,
          }}
        >
          真题原句背词，三模式极速锁牢
        </div>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 35,
            fontWeight: 500,
            letterSpacing: '0.08em',
            color: DARK_INK.accent,
            lineHeight: 1.25,
          }}
        >
          SM-2 翻卡 · 四选一 · 听音盲打
        </div>
      </div>
    </AbsoluteFill>
  );
};
