import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { PageCam } from '../lib/PageCam';
import { EDITORIAL, FONTS, SEMANTIC, STUDIO } from '../theme';

const HANDWRITING_LINES = [
  {
    path: 'M 24 44 C 46 32, 62 50, 86 42 C 110 34, 128 48, 156 40 C 184 32, 210 47, 238 41 C 266 35, 294 49, 326 42 C 354 36, 386 48, 424 41 C 454 35, 488 46, 524 42',
    transcript: 'With the rapid advancement of digital technology,',
    upgradeFrom: 'rapid advancement',
    upgradeTo: 'unprecedented proliferation',
    len: 540,
    scanStart: 54,
    scanEnd: 66,
  },
  {
    path: 'M 24 106 C 50 96, 78 112, 108 103 C 142 93, 174 111, 212 104 C 248 97, 282 110, 318 102 C 356 94, 398 110, 442 104 C 476 99, 510 109, 542 103',
    transcript: 'artificial intelligence has profoundly reshaped',
    upgradeFrom: 'profoundly reshaped',
    upgradeTo: 'fundamentally revolutionized',
    len: 560,
    scanStart: 63,
    scanEnd: 75,
  },
  {
    path: 'M 24 168 C 56 158, 88 174, 124 166 C 158 158, 194 173, 232 165 C 272 157, 314 172, 356 164 C 392 157, 428 171, 466 165',
    transcript: 'modern higher education and workplace efficiency.',
    upgradeFrom: 'workplace efficiency',
    upgradeTo: 'institutional productivity',
    len: 480,
    scanStart: 72,
    scanEnd: 84,
  },
] as const;

/**
 * S5: 作文批改 · 手写扫码 AI 精批（local 0–120f）
 * PageCam 2.5D 桌面俯扫聚焦写作翻译工作区，local f35–65 右侧沿物理弹性曲线飞入
 * 「手写答题纸扫码秒拍 → 逐字母忠实转录 + 卷面书写诊断」出版级 UI 卡片，f95–120 静帧稳态。
 */
export const S5_WritingAI: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // f35–65 独立手写批改卡片沿弹性曲线从右侧飞入
  const cardSpring = spring({
    frame: Math.max(0, frame - 35),
    fps,
    config: { damping: 15, stiffness: 135, mass: 0.88 },
  });
  const cardX = interpolate(cardSpring, [0, 1], [760, 0]);
  const cardOpacity = interpolate(frame, [35, 46], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 激光扫描线位置（f52–86 从手写纸顶部扫到底部，随后优雅隐去）
  const scanProgress = interpolate(frame, [52, 86], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.28, 0.1, 0.25, 1),
  });
  const scanLineY = interpolate(scanProgress, [0, 1], [10, 198]);
  const scanGlowOpacity = interpolate(frame, [50, 56, 84, 92], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 卷面评分徽标弹出 (f82–95)
  const scoreBadge = spring({
    frame: Math.max(0, frame - 82),
    fps,
    config: { damping: 14, stiffness: 180, mass: 0.7 },
  });

  // 底部主字幕
  const capIn = interpolate(frame, [8, 20], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const capOut = interpolate(frame, [108, 120], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas }}>
      <PageCam
        src="textures/writing-translation.png"
        pageW={1440}
        pageH={900}
        backgroundColor={EDITORIAL.canvas}
        keys={[
          { frame: 0, cx: 700, cy: 445, zoom: 1.34, rotX: 2.5, rotY: -3.2, persp: 1600 },
          { frame: 36, cx: 825, cy: 478, zoom: 1.50, rotX: 3.6, rotY: -4.8, persp: 1500 },
          { frame: 95, cx: 805, cy: 472, zoom: 1.48, rotX: 2.0, rotY: -2.6, persp: 1550 },
          { frame: 120, cx: 805, cy: 472, zoom: 1.48, rotX: 2.0, rotY: -2.6, persp: 1550 },
        ]}
      >
        {/* 对「拍照/粘贴手写卷」按钮给一抹普鲁士蓝微光指示（精准套住按钮外缘） */}
        <div
          style={{
            position: 'absolute',
            left: 676,
            top: 388,
            width: 128,
            height: 29,
            borderRadius: 8,
            border: `1.5px solid ${EDITORIAL.accent}`,
            boxShadow: '0 0 14px rgba(29, 79, 122, 0.35)',
            opacity: interpolate(frame, [18, 30, 50, 65], [0, 1, 1, 0.35], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            }),
            pointerEvents: 'none',
          }}
        />
      </PageCam>

      {/* 右侧飞入：出版级独立手写扫码 AI 精批卡片 */}
      <div
        style={{
          position: 'absolute',
          right: 92,
          top: 96,
          width: 720,
          borderRadius: 20,
          backgroundColor: EDITORIAL.surface,
          border: `1.5px solid ${EDITORIAL.line}`,
          boxShadow:
            '0 32px 84px rgba(15, 23, 42, 0.24), 0 6px 20px rgba(29, 79, 122, 0.12)',
          overflow: 'hidden',
          opacity: cardOpacity,
          transform: `translateX(${cardX}px)`,
          pointerEvents: 'none',
        }}
      >
        {/* 顶部普鲁士蓝标题栏 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '18px 26px',
            background: 'linear-gradient(90deg, #163B5C 0%, #1D4F7A 100%)',
            color: '#FDFBF7',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                backgroundColor: STUDIO.accentLight,
                boxShadow: '0 0 10px rgba(251, 191, 36, 0.9)',
              }}
            />
            <span
              style={{
                fontFamily: FONTS.sans,
                fontSize: 21,
                fontWeight: 700,
                letterSpacing: '0.03em',
              }}
            >
              手写答题纸扫码秒拍 · AI 精批诊断
            </span>
          </div>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 13,
              letterSpacing: '0.1em',
              padding: '4px 12px',
              borderRadius: 999,
              backgroundColor: 'rgba(255,255,255,0.14)',
              color: '#E8F0F8',
            }}
          >
            OCR · FIDELITY 99.4%
          </span>
        </div>

        {/* 上半区：手写横格纸 + SVG 墨迹手写线 + 激光扫描识别 */}
        <div
          style={{
            position: 'relative',
            margin: '20px 24px 14px',
            height: 204,
            borderRadius: 12,
            backgroundColor: '#FAF6EC',
            border: `1px solid ${EDITORIAL.line}`,
            overflow: 'hidden',
          }}
        >
          {/* 答题纸横线与左页装订红线 */}
          <div
            style={{
              position: 'absolute',
              left: 38,
              top: 0,
              bottom: 0,
              width: 1.5,
              backgroundColor: 'rgba(179, 59, 46, 0.25)',
            }}
          />
          {[60, 122, 184].map((yPos) => (
            <div
              key={yPos}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: yPos,
                height: 1,
                backgroundColor: 'rgba(29, 79, 122, 0.14)',
              }}
            />
          ))}

          {/* SVG 模拟英文手写墨迹线条 */}
          <svg
            width="672"
            height="204"
            viewBox="0 0 672 204"
            fill="none"
            style={{ position: 'relative', zIndex: 1 }}
          >
            {HANDWRITING_LINES.map((line, i) => {
              const scanned = interpolate(frame, [line.scanStart, line.scanEnd], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              });
              return (
                <g key={i} transform="translate(32, 0)">
                  {/* 原始蓝色手写墨迹 */}
                  <path
                    d={line.path}
                    stroke="#243B55"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    opacity={0.78}
                  />
                  {/* 扫描线经过后点亮的普鲁士蓝识别轨迹 */}
                  <path
                    d={line.path}
                    stroke="#1D4F7A"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeDasharray={line.len}
                    strokeDashoffset={line.len * (1 - scanned)}
                  />
                </g>
              );
            })}
          </svg>

          {/* 激光扫描光束 */}
          {scanGlowOpacity > 0 ? (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: scanLineY,
                height: 3,
                background:
                  'linear-gradient(90deg, transparent 0%, #1D4F7A 18%, #F59E0B 50%, #1D4F7A 82%, transparent 100%)',
                boxShadow:
                  '0 -14px 28px rgba(29, 79, 122, 0.25), 0 0 18px rgba(245, 158, 11, 0.72)',
                opacity: scanGlowOpacity,
                zIndex: 2,
              }}
            />
          ) : null}
        </div>

        {/* 下半区：逐字母忠实转录 + 高分替换词联动 + 估算评分 */}
        <div style={{ padding: '4px 24px 22px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <span
              style={{
                fontFamily: FONTS.sans,
                fontSize: 15,
                fontWeight: 700,
                color: EDITORIAL.accent,
                letterSpacing: '0.06em',
              }}
            >
              逐字母忠实转录 · 提分词库联动
            </span>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '4px 12px',
                borderRadius: 999,
                backgroundColor: SEMANTIC.successSoft,
                border: '1px solid rgba(30, 111, 78, 0.28)',
                opacity: scoreBadge,
                transform: `scale(${0.9 + scoreBadge * 0.1})`,
              }}
            >
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 13,
                  fontWeight: 700,
                  color: SEMANTIC.success,
                }}
              >
                卷面诊断 · 估算 12.5 / 15 分
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {HANDWRITING_LINES.map((line, i) => {
              const reveal = interpolate(frame, [line.scanStart + 2, line.scanEnd + 4], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: Easing.bezier(0.22, 1, 0.36, 1),
              });
              return (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '9px 14px',
                    borderRadius: 10,
                    backgroundColor: EDITORIAL.sunken,
                    border: `1px solid ${EDITORIAL.line}`,
                    opacity: reveal,
                    transform: `translateY(${(1 - reveal) * 8}px)`,
                  }}
                >
                  <span
                    style={{
                      fontFamily: FONTS.serif,
                      fontSize: 16,
                      color: EDITORIAL.ink,
                    }}
                  >
                    {line.transcript}
                  </span>
                  <span
                    style={{
                      flexShrink: 0,
                      fontFamily: FONTS.mono,
                      fontSize: 12.5,
                      fontWeight: 600,
                      padding: '3px 9px',
                      borderRadius: 6,
                      backgroundColor: EDITORIAL.accentSoft,
                      color: EDITORIAL.accent,
                    }}
                  >
                    → {line.upgradeTo}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 底部高对比渐变 Scrim + 主/副字幕 */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 270,
          background:
            'linear-gradient(to top, rgba(248, 245, 238, 0.98) 0%, rgba(248, 245, 238, 0.90) 56%, rgba(248, 245, 238, 0) 100%)',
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
          opacity: capIn * capOut,
          transform: `translateY(${(1 - capIn) * 14}px)`,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 60,
            fontWeight: 700,
            color: EDITORIAL.ink,
            letterSpacing: '0.04em',
            lineHeight: 1.15,
          }}
        >
          140 套写译真题，手写扫码 AI 精批
        </div>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 36,
            fontWeight: 500,
            color: EDITORIAL.accent,
            letterSpacing: '0.08em',
          }}
        >
          逐字母忠实转录 · 提分词库联动
        </div>
      </div>
    </AbsoluteFill>
  );
};
