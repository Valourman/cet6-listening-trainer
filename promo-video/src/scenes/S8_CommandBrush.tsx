import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
} from 'remotion';
import { Caption } from '../lib/Caption';
import { PageCam } from '../lib/PageCam';
import { DARK_INK, FONTS, MOTION_TOKENS, STUDIO } from '../theme';
import { f30, getShotById, useFrame30 } from '../timeline';

export const S8_DEFAULTS = {
  queryText: 'mock',
  shortcut1: 'Ctrl + K 全局指令面板',
  shortcut2: 'Alt + P 真题荧光画笔',
  captionText: 'Ctrl+K 全局指令面板 · Alt+P 真题荧光画笔',
  accentColor: DARK_INK.accent,
  duration: getShotById('S8_CommandBrush').duration,
};

export type S8CommandBrushProps = Partial<typeof S8_DEFAULTS>;

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// 时间轴：0-6f 静置 -> 6-14f 压暗+blur -> 10-22f 面板弹落 -> 18-32f 候选浮现
// -> 26/36f 输入关键词并收窄 (验收帧 f950 = 局部 35f 正处于收窄高亮瞬间)
// -> 52-58f 面板收起切入 Alt+P 荧光画笔 -> 58-80f 划出批注轨迹 -> 80-105f 真静止 25f (验收帧 f1000 = 局部 85f)
const DIM0 = 6;
const DIM1 = 14;
const PANEL_IN = 10;
const ROWS_START = 18;
const KEY1 = 26;
const KEY2 = 34;
const HL = 38;
const PANEL_OUT = 52;
const BRUSH_START = 58;
const BRUSH_END = 80;

const PANEL_W = 860;
const PANEL_X = (1920 - PANEL_W) / 2;
const PANEL_Y = 185;
const ROW_H = 74;
const ROW_GAP = 10;
const EXIT_DUR = 8;

const COMMAND_ROWS = [
  { title: '进入 710 分全真模考体系', shortcut: 'Mock · Enter', exitAt: 0 },
  { title: '开启 Alt + P 真题荧光画笔批注', shortcut: 'Alt + P', exitAt: 0 },
  { title: '打开 2024年12月 四级/六级真题卷', shortcut: 'Library', exitAt: 2 },
  { title: '切换 Studio 琥珀暗室精听场', shortcut: 'Theme', exitAt: 1 },
  { title: '打开 3.79 万离线 SM-2 生词本', shortcut: 'Vocab', exitAt: 1 },
] as const;

const PaletteRow: React.FC<{
  i: number;
  frame: number;
  accentColor: string;
}> = ({ i, frame, accentColor }) => {
  const { title, shortcut, exitAt } = COMMAND_ROWS[i];
  const inStart = ROWS_START + i * 3;
  const exitStart = exitAt === 1 ? KEY1 + 2 : exitAt === 2 ? KEY2 + 2 : null;

  if (exitStart !== null && frame >= exitStart + EXIT_DUR) return null;

  const inOp = interpolate(frame, [inStart, inStart + 7], [0, 1], CLAMP);
  const inY = interpolate(frame, [inStart, inStart + 7], [12, 0], {
    ...CLAMP,
    easing: Easing.out(Easing.cubic),
  });
  const exitT =
    exitStart === null
      ? 1
      : interpolate(frame, [exitStart, exitStart + EXIT_DUR], [1, 0], {
          ...CLAMP,
          easing: Easing.inOut(Easing.cubic),
        });

  const hl = i === 0 ? interpolate(frame, [HL, HL + 7], [0, 1], CLAMP) : 0;

  return (
    <div
      style={{
        height: (ROW_H + ROW_GAP) * exitT,
        opacity: inOp * exitT,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          height: ROW_H,
          borderRadius: 14,
          background: hl > 0 ? `rgba(107, 166, 232, ${0.18 * hl})` : 'rgba(255,255,255,0.03)',
          boxShadow: hl > 0 ? `inset 4px 0 0 ${accentColor}` : 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          padding: '0 22px',
          boxSizing: 'border-box',
          transform: `translateY(${inY}px)`,
        }}
      >
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 9,
            background: hl > 0 ? accentColor : DARK_INK.line,
            display: 'grid',
            placeItems: 'center',
            color: hl > 0 ? DARK_INK.canvas : DARK_INK.ink2,
            fontFamily: FONTS.mono,
            fontSize: 16,
            fontWeight: 700,
          }}
        >
          ⌘
        </div>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 24,
            fontWeight: 600,
            color: DARK_INK.ink,
          }}
        >
          {title}
        </div>
        <div
          style={{
            marginLeft: 'auto',
            padding: '5px 14px',
            borderRadius: 8,
            background: DARK_INK.sunken,
            border: `1px solid ${DARK_INK.line}`,
            fontFamily: FONTS.mono,
            fontSize: 18,
            color: hl > 0 ? accentColor : DARK_INK.ink2,
          }}
        >
          {shortcut}
        </div>
      </div>
    </div>
  );
};

export const S8_CommandBrush: React.FC<S8CommandBrushProps> = (props) => {
  const cfg = { ...S8_DEFAULTS, ...props };
  const frame = useFrame30();

  // 背景压暗+blur 在面板收起时同步退场，还给真题页面清晰展示 Alt+P 画笔
  const dimIn = interpolate(frame, [DIM0, DIM1], [0, 0.52], CLAMP);
  const dimOut = interpolate(frame, [PANEL_OUT, PANEL_OUT + 8], [1, 0.14], CLAMP);
  const dim = frame < PANEL_OUT ? dimIn : dimIn * dimOut;

  const blurIn = interpolate(frame, [DIM0, DIM1], [0, 10], CLAMP);
  const blurOut = interpolate(frame, [PANEL_OUT, PANEL_OUT + 8], [1, 0], CLAMP);
  const blur = frame < PANEL_OUT ? blurIn : blurIn * blurOut;

  // 面板弹落：上方 -20px -> +8px 过冲 -> 0 回正
  const panelY =
    frame < PANEL_IN + 8
      ? interpolate(frame, [PANEL_IN, PANEL_IN + 8], [-20, 8], {
          ...CLAMP,
          easing: Easing.out(Easing.cubic),
        })
      : interpolate(frame, [PANEL_IN + 8, PANEL_IN + 13], [8, 0], {
          ...CLAMP,
          easing: Easing.inOut(Easing.cubic),
        });
  const panelOpIn = interpolate(frame, [PANEL_IN, PANEL_IN + 6], [0, 1], CLAMP);
  const panelOpOut = interpolate(frame, [PANEL_OUT, PANEL_OUT + 6], [1, 0], CLAMP);
  const panelOp = panelOpIn * panelOpOut;

  // 模拟输入关键词（按两段步进）
  const typedLen =
    frame < KEY1
      ? 0
      : frame < KEY2
        ? Math.min(2, cfg.queryText.length)
        : cfg.queryText.length;
  const typedStr = cfg.queryText.slice(0, typedLen);
  const cursorOn = frame >= HL ? true : Math.floor(frame - PANEL_IN) % 14 < 7;

  // Alt+P 画笔轨迹进度
  const brush1 = interpolate(frame, [BRUSH_START, BRUSH_START + 10], [0, 1], {
    ...CLAMP,
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const brush2 = interpolate(frame, [BRUSH_START + 8, BRUSH_END - 4], [0, 1], {
    ...CLAMP,
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const brushBox = interpolate(frame, [BRUSH_START + 12, BRUSH_END], [0, 1], {
    ...CLAMP,
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const brushHudOp = interpolate(frame, [BRUSH_START - 4, BRUSH_START + 4], [0, 1], CLAMP);

  return (
    <AbsoluteFill style={{ backgroundColor: DARK_INK.canvas, overflow: 'hidden' }}>
      {/* 真实双栏真题页底图 */}
      <PageCam
        src="textures/reading-split.png"
        pageW={1920}
        pageH={1080}
        blur={blur}
        backgroundColor={DARK_INK.canvas}
        keys={[
          { frame: 0, cx: 960, cy: 520, zoom: 1.0 },
          { frame: BRUSH_END, cx: 960, cy: 540, zoom: 1.03 },
        ]}
      />
      <AbsoluteFill style={{ background: `rgba(19, 17, 14, ${dim})`, pointerEvents: 'none' }} />

      {/* 阶段 1：Ctrl+K 命令面板 */}
      {frame >= PANEL_IN && panelOp > 0.01 && (
        <div
          style={{
            position: 'absolute',
            left: PANEL_X,
            top: PANEL_Y,
            width: PANEL_W,
            transform: `translateY(${panelY}px)`,
            opacity: panelOp,
            background: DARK_INK.surface,
            borderRadius: 20,
            border: `2px solid ${DARK_INK.line}`,
            boxShadow: '0 32px 96px rgba(0, 0, 0, 0.55)',
            padding: 22,
            boxSizing: 'border-box',
          }}
        >
          {/* 输入框 */}
          <div
            style={{
              height: 76,
              borderBottom: `2px solid ${DARK_INK.line}`,
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: '0 10px 14px 10px',
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                background: DARK_INK.sunken,
                border: `1px solid ${DARK_INK.line}`,
                fontFamily: FONTS.mono,
                fontSize: 18,
                fontWeight: 700,
                color: cfg.accentColor,
              }}
            >
              Ctrl + K
            </div>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 32,
                fontWeight: 600,
                color: DARK_INK.ink,
                letterSpacing: '0.02em',
              }}
            >
              {typedStr}
            </span>
            {cursorOn && (
              <div
                style={{
                  width: 3,
                  height: 36,
                  background: cfg.accentColor,
                  borderRadius: 2,
                }}
              />
            )}
            {typedLen === 0 && (
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 24,
                  color: DARK_INK.ink2,
                  opacity: 0.75,
                }}
              >
                输入指令、题号或快捷键…
              </span>
            )}
          </div>

          {/* 候选行 */}
          <div style={{ paddingTop: 14 }}>
            {COMMAND_ROWS.map((_, i) => (
              <PaletteRow key={i} i={i} frame={frame} accentColor={cfg.accentColor} />
            ))}
          </div>
        </div>
      )}

      {/* 阶段 2：Alt+P 真题荧光画笔批注 */}
      {frame >= BRUSH_START - 4 && (
        <AbsoluteFill style={{ pointerEvents: 'none' }}>
          {/* 顶部工具状态悬浮条（置于正上方居中，避免遮挡左右功能按钮） */}
          <div
            style={{
              position: 'absolute',
              top: 28,
              left: '50%',
              transform: 'translateX(-50%)',
              opacity: brushHudOp,
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 24px',
              borderRadius: 999,
              background: 'rgba(19, 17, 14, 0.90)',
              border: `2px solid ${STUDIO.accent}`,
              boxShadow: '0 14px 36px rgba(0,0,0,0.35)',
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: 99,
                background: STUDIO.accent,
              }}
            />
            <span
              style={{
                fontFamily: FONTS.sans,
                fontSize: 32,
                fontWeight: 700,
                color: DARK_INK.ink,
              }}
            >
              {cfg.shortcut2}
            </span>
          </div>

          {/* 荧光画笔 SVG 轨迹叠加在真实双栏原文句段上 */}
          <svg
            width="1920"
            height="1080"
            viewBox="0 0 1920 1080"
            style={{ position: 'absolute', inset: 0 }}
          >
            {/* 第一道琥珀荧光高亮线 */}
            <path
              d="M 220 398 Q 480 392 785 400"
              fill="none"
              stroke="rgba(245, 158, 11, 0.56)"
              strokeWidth="26"
              strokeLinecap="round"
              strokeDasharray="600"
              strokeDashoffset={600 * (1 - brush1)}
            />
            {/* 第二道普鲁士蓝荧光下划线 */}
            <path
              d="M 220 532 Q 520 526 830 534"
              fill="none"
              stroke="rgba(107, 166, 232, 0.62)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray="640"
              strokeDashoffset={640 * (1 - brush2)}
            />
            {/* 右侧题目关键证据圈选框 */}
            <rect
              x="1080"
              y="330"
              width="580"
              height="148"
              rx="18"
              fill="rgba(245, 158, 11, 0.10)"
              stroke={STUDIO.accent}
              strokeWidth="5"
              strokeDasharray="1500"
              strokeDashoffset={1500 * (1 - brushBox)}
            />
          </svg>
        </AbsoluteFill>
      )}

      {/* 底部高可读叙事字幕 */}
      <Caption
        text={cfg.captionText}
        subtext="COMMAND & BRUSH"
        mode="dark"
        fontSize={MOTION_TOKENS.subtitleSizeMain}
        duration={cfg.duration - f30(8)}
        bottom={40}
        accentColor={cfg.accentColor}
      />
    </AbsoluteFill>
  );
};
