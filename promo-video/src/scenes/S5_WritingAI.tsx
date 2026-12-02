import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
} from 'remotion';
import { Caption } from '../lib/Caption';
import { PageCam } from '../lib/PageCam';
import { EDITORIAL, FONTS, MOTION_TOKENS, SEMANTIC } from '../theme';
import { f30, getShotById, useFrame30 } from '../timeline';

export const S5_DEFAULTS = {
  summaryText: '140 套写作与翻译 · 手机扫码传图，AI 逐句批改',
  row1: '审题立意与段落衔接 · 结构完整',
  meta1: '结构 · 92%',
  row2: '高级句式替换建议 · 3 处倒装与非谓语',
  meta2: '句式 · +3 处',
  row3: '四六级核心词汇升级 · 精准学术表达',
  meta3: '词汇 · 6 处',
  row4: '中式英语纠偏与逐句润色 · 预估 128 / 150',
  meta4: '润色 · 完成',
  captionText: '140 套写译 · 手机扫码传图 AI 逐句批改',
  accentColor: EDITORIAL.accent,
  duration: getShotById('S5_WritingAI').duration,
};

export type S5WritingAIProps = Partial<typeof S5_DEFAULTS>;

const CLAMP = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const STREAM_EASE = Easing.bezier(0.2, 0.75, 0.25, 1);

// 节拍锚点：摘要 cue 18，落定后 hold >=12f，首行 cue 42，间隔 11->10->9 收紧
const ROW_CUES = [42, 53, 63, 72] as const;

const StatusIcon: React.FC<{ progress: number }> = ({ progress }) => {
  const ringOpacity = interpolate(progress, [0, 0.45, 0.75], [0.36, 1, 0], CLAMP);
  const checkOpacity = interpolate(progress, [0.62, 1], [0, 1], CLAMP);
  const checkScale = interpolate(progress, [0.62, 1], [0.72, 1], {
    ...CLAMP,
    easing: STREAM_EASE,
  });

  return (
    <div style={{ position: 'relative', width: 32, height: 32, flex: '0 0 auto' }}>
      <div
        style={{
          position: 'absolute',
          inset: 2,
          borderRadius: 99,
          border: `2.5px solid ${EDITORIAL.line}`,
          borderTopColor: EDITORIAL.accent,
          opacity: ringOpacity,
          transform: `rotate(${progress * 110}deg)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 1,
          borderRadius: 99,
          background: SEMANTIC.success,
          opacity: checkOpacity,
          transform: `scale(${checkScale})`,
          display: 'grid',
          placeItems: 'center',
          boxShadow: '0 4px 12px rgba(30, 111, 78, 0.22)',
        }}
      >
        <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
          <path
            d="M3.4 8.3 6.6 11l6-6"
            stroke="#FDFBF7"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
};

const EvidenceRow: React.FC<{
  cue: number;
  title: string;
  meta: string;
  index: number;
  frame: number;
  accentColor: string;
}> = ({ cue, title, meta, index, frame, accentColor }) => {
  const body = interpolate(frame, [cue, cue + 12], [0, 1], {
    ...CLAMP,
    easing: STREAM_EASE,
  });
  // 状态图标比行体晚 3f 启动，形成主次拖拽层级
  const status = interpolate(frame, [cue + 3, cue + 11], [0, 1], {
    ...CLAMP,
    easing: STREAM_EASE,
  });
  const done = status > 0.78;

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: index * 78,
        height: 66,
        borderRadius: 14,
        border: `1.5px solid ${done ? 'rgba(30, 111, 78, 0.28)' : EDITORIAL.line}`,
        background: done ? 'rgba(230, 244, 237, 0.42)' : EDITORIAL.surface,
        display: 'flex',
        alignItems: 'center',
        padding: '0 22px',
        gap: 16,
        opacity: body,
        transform: `translateY(${18 * (1 - body)}px)`,
        filter: `blur(${6 * (1 - body)}px)`,
        boxShadow: '0 4px 16px rgba(31, 28, 24, 0.04)',
      }}
    >
      <StatusIcon progress={status} />
      <div
        style={{
          fontFamily: FONTS.sans,
          fontSize: 25,
          fontWeight: 600,
          color: EDITORIAL.ink,
          letterSpacing: '-0.01em',
          flex: 1,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {title}
      </div>
      <div
        style={{
          fontFamily: FONTS.mono,
          fontSize: 20,
          fontWeight: 600,
          color: done ? SEMANTIC.success : accentColor,
          fontVariantNumeric: 'tabular-nums',
          padding: '4px 12px',
          borderRadius: 8,
          background: done ? SEMANTIC.successSoft : EDITORIAL.accentSoft,
        }}
      >
        {meta}
      </div>
    </div>
  );
};

// 确定性扫码传图矢量示意矩阵（非敏感示范二维码）
const QR_SIZE = 7;
const QR_MATRIX: readonly number[][] = Array.from({ length: QR_SIZE }, (_, r) =>
  Array.from({ length: QR_SIZE }, (__, c) => {
    const isCorner =
      (r < 3 && c < 3) || (r < 3 && c >= QR_SIZE - 3) || (r >= QR_SIZE - 3 && c < 3);
    if (isCorner) {
      const lr = r >= QR_SIZE - 3 ? r - (QR_SIZE - 3) : r;
      const lc = c >= QR_SIZE - 3 ? c - (QR_SIZE - 3) : c;
      return lr === 1 && lc === 1 ? 1 : lr === 0 || lr === 2 || lc === 0 || lc === 2 ? 1 : 0;
    }
    return ((r * 7 + c * 11 + 3) % 5) < 3 ? 1 : 0;
  }),
);

export const S5_WritingAI: React.FC<S5WritingAIProps> = (props) => {
  const cfg = { ...S5_DEFAULTS, ...props };
  const frame = useFrame30();

  const panelIn = interpolate(frame, [0, 16], [0, 1], {
    ...CLAMP,
    easing: STREAM_EASE,
  });
  const summary = interpolate(frame, [18, 30], [0, 1], {
    ...CLAMP,
    easing: STREAM_EASE,
  });

  // 末行 72+11=83f 完成后，89-99f 做一次面板级完成脉冲，随后 99-135f 真静止
  const pulse = interpolate(frame, [89, 94, 99], [0.25, 0.65, 0.25], CLAMP);
  const complete = interpolate(frame, [89, 99], [0, 1], {
    ...CLAMP,
    easing: STREAM_EASE,
  });

  const rows = [
    [cfg.row1, cfg.meta1],
    [cfg.row2, cfg.meta2],
    [cfg.row3, cfg.meta3],
    [cfg.row4, cfg.meta4],
  ] as const;

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas, overflow: 'hidden' }}>
      {/* 真实写译页面底纹 + 微退运镜 */}
      <PageCam
        src="textures/writing-translation.png"
        pageW={1920}
        pageH={1080}
        backgroundColor={EDITORIAL.canvas}
        blur={2}
        saturate={0.88}
        keys={[
          { frame: 0, cx: 960, cy: 560, zoom: 1.04 },
          { frame: 99, cx: 960, cy: 560, zoom: 1.0 },
        ]}
      />
      {/* 暖纸高可读遮罩 */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(248,245,238,0.72) 10%, rgba(248,245,238,0.90) 88%)',
        }}
      />

      {/* 主 AI 批改响应面板 */}
      <div
        style={{
          position: 'absolute',
          left: 240,
          top: 86,
          width: 1440,
          height: 786,
          borderRadius: 24,
          overflow: 'hidden',
          background: EDITORIAL.surface,
          border: `2px solid rgba(30, 111, 78, ${pulse})`,
          boxShadow:
            '0 32px 84px rgba(31, 28, 24, 0.14), 0 4px 16px rgba(31, 28, 24, 0.06)',
          opacity: panelIn,
          transform: `translateY(${12 * (1 - panelIn)}px) scale(${0.985 + 0.015 * panelIn})`,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* 顶栏 */}
        <div
          style={{
            height: 74,
            display: 'flex',
            alignItems: 'center',
            padding: '0 34px',
            borderBottom: `1.5px solid ${EDITORIAL.line}`,
            background: EDITORIAL.sunken,
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: cfg.accentColor,
              color: '#FDFBF7',
              display: 'grid',
              placeItems: 'center',
              fontFamily: FONTS.serif,
              fontWeight: 700,
              fontSize: 20,
            }}
          >
            墨
          </div>
          <div
            style={{
              marginLeft: 14,
              fontFamily: FONTS.sans,
              fontSize: 24,
              fontWeight: 700,
              color: EDITORIAL.ink,
            }}
          >
            写译智能批改工作台
          </div>
          <div
            style={{
              marginLeft: 'auto',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontFamily: FONTS.mono,
              fontSize: 18,
              color: EDITORIAL.ink2,
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 99,
                background: complete > 0.5 ? SEMANTIC.success : cfg.accentColor,
              }}
            />
            140 SETS · AI CRITIQUE
          </div>
        </div>

        {/* 主体双栏：左批改结论与证据流 + 右扫码传图卡 */}
        <div style={{ flex: 1, display: 'flex', padding: '28px 36px', gap: 32 }}>
          {/* 左侧流式批改主体 */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            {/* 摘要句先到 */}
            <div
              style={{
                padding: '18px 24px',
                borderRadius: 16,
                background: EDITORIAL.accentSoft,
                border: `1.5px solid rgba(29, 79, 122, ${0.18 + pulse * 0.35})`,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  opacity: summary,
                  transform: `translateY(${8 * (1 - summary)}px)`,
                  clipPath: `inset(0 ${100 * (1 - summary)}% 0 0)`,
                }}
              >
                <div
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 16,
                    letterSpacing: '0.12em',
                    color: cfg.accentColor,
                    fontWeight: 700,
                    marginBottom: 6,
                  }}
                >
                  DIAGNOSIS SUMMARY · 总评摘要
                </div>
                <div
                  style={{
                    fontFamily: FONTS.sans,
                    fontSize: 32,
                    fontWeight: 700,
                    color: EDITORIAL.ink,
                    lineHeight: 1.3,
                  }}
                >
                  {cfg.summaryText}
                </div>
              </div>
            </div>

            {/* 4 条批注证据行 */}
            <div style={{ position: 'relative', height: 320, marginTop: 24 }}>
              {rows.map(([title, meta], idx) => (
                <EvidenceRow
                  key={idx}
                  cue={ROW_CUES[idx]}
                  title={title}
                  meta={meta}
                  index={idx}
                  frame={frame}
                  accentColor={cfg.accentColor}
                />
              ))}
            </div>

            {/* 底部完成状态条 */}
            <div
              style={{
                marginTop: 'auto',
                paddingTop: 14,
                borderTop: `1.5px solid ${EDITORIAL.line}`,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                opacity: complete,
                transform: `translateY(${6 * (1 - complete)}px)`,
              }}
            >
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 99,
                  background: SEMANTIC.success,
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M3.4 8.3 6.6 11l6-6"
                    stroke="#FDFBF7"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 22,
                  fontWeight: 700,
                  color: SEMANTIC.success,
                }}
              >
                批改归档完成
              </span>
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 20,
                  color: EDITORIAL.ink2,
                }}
              >
                4 项维度诊断已生成 · 支持一键导出复盘
              </span>
            </div>
          </div>

          {/* 右侧：手机扫码传图预览卡 */}
          <div
            style={{
              width: 310,
              borderRadius: 18,
              background: EDITORIAL.sunken,
              border: `1.5px solid ${EDITORIAL.line}`,
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 16,
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                  color: cfg.accentColor,
                }}
              >
                LAN UPLOAD
              </div>
              <div
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 26,
                  fontWeight: 700,
                  color: EDITORIAL.ink,
                  marginTop: 6,
                }}
              >
                手机扫码传图
              </div>
            </div>

            {/* 矢量 QR 码 */}
            <div
              style={{
                padding: 16,
                borderRadius: 16,
                background: EDITORIAL.surface,
                border: `1.5px solid ${EDITORIAL.line}`,
                boxShadow: '0 8px 24px rgba(31, 28, 24, 0.06)',
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${QR_SIZE}, 22px)`,
                  gap: 4,
                }}
              >
                {QR_MATRIX.flatMap((row, r) =>
                  row.map((cell, c) => (
                    <div
                      key={`${r}-${c}`}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 4,
                        background: cell ? EDITORIAL.ink : 'transparent',
                      }}
                    />
                  )),
                )}
              </div>
            </div>

            {/* 实拍写译页微缩图 */}
            <div
              style={{
                width: '100%',
                height: 150,
                borderRadius: 12,
                overflow: 'hidden',
                border: `1px solid ${EDITORIAL.line}`,
                position: 'relative',
              }}
            >
              <Img
                src={staticFile('textures/writing-translation.png')}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </div>

            <div
              style={{
                fontFamily: FONTS.sans,
                fontSize: 20,
                fontWeight: 600,
                color: EDITORIAL.ink2,
                textAlign: 'center',
              }}
            >
              手写作文拍照即传 · 本地 OCR
            </div>
          </div>
        </div>
      </div>

      {/* 底部高可读叙事字幕 */}
      <Caption
        text={cfg.captionText}
        subtext="AI CRITIQUE"
        mode="light"
        fontSize={MOTION_TOKENS.subtitleSizeMain}
        duration={cfg.duration - f30(10)}
        bottom={36}
        accentColor={cfg.accentColor}
      />
    </AbsoluteFill>
  );
};
