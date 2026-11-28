import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { PageCam } from '../lib/PageCam';
import { EDITORIAL, FONTS } from '../theme';

/**
 * S4: 双栏精读 · 段落证据与离线查词浮窗（local 0–120f）
 * 严格正视可读性优先机位（无 3D 倾斜），f0–30 左右两栏错峰滑入落定，
 * f45–75 模拟真人划词高亮并弹出出版级离线词典 Popover 浮窗，f85–120 稳态阅读呼吸。
 */
export const S4_ReadingSplit: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // f0–30 左右两栏微错峰滑入
  const leftColSlide = interpolate(frame, [0, 26], [-34, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const rightColSlide = interpolate(frame, [6, 32], [38, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const splitFade = interpolate(frame, [0, 14], [0.25, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // f44–62 模拟真人阅读节奏划词高亮 [P4] 中的 "definitive"
  const highlightProgress = interpolate(frame, [44, 58], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  });

  // 鼠标光标从左栏上方移动至 [P4] "definitive" 词汇位置并划词 (f34–58)
  const cursorX = interpolate(frame, [34, 44, 58], [352, 393, 459], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const cursorY = interpolate(frame, [34, 44, 58], [516, 574, 574], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const cursorOpacity = interpolate(frame, [32, 38, 86, 100], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // f56–76 离线词典 Popover 优雅弹出
  const popSpring = spring({
    frame: Math.max(0, frame - 56),
    fps,
    config: { damping: 16, stiffness: 185, mass: 0.78 },
  });
  const popOpacity = interpolate(frame, [56, 66], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const popY = interpolate(popSpring, [0, 1], [16, 0]);
  const popScale = interpolate(popSpring, [0, 1], [0.94, 1]);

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
        src="textures/reading-split.png"
        pageW={1440}
        pageH={900}
        backgroundColor={EDITORIAL.canvas}
        keys={[
          { frame: 0, cx: 730, cy: 448, zoom: 1.335 },
          { frame: 40, cx: 730, cy: 452, zoom: 1.38 },
          { frame: 85, cx: 715, cy: 456, zoom: 1.44 },
          { frame: 120, cx: 715, cy: 456, zoom: 1.44 },
        ]}
      >
        {/* f0–32 双栏错峰滑入遮罩覆盖层（归位后与底图完全像素融合） */}
        {frame < 34 ? (
          <>
            {/* 左文章栏区域 (x: 222..898, y: 204..892) */}
            <div
              style={{
                position: 'absolute',
                left: 222,
                top: 204,
                width: 676,
                height: 688,
                overflow: 'hidden',
                backgroundColor: EDITORIAL.canvas,
              }}
            >
              <Img
                src={staticFile('textures/reading-split.png')}
                style={{
                  position: 'absolute',
                  left: -222,
                  top: -204,
                  width: 1440,
                  height: 900,
                  transform: `translateX(${leftColSlide}px)`,
                  opacity: splitFade,
                }}
              />
            </div>

            {/* 右题目栏区域 (x: 906..1422, y: 204..892) */}
            <div
              style={{
                position: 'absolute',
                left: 906,
                top: 204,
                width: 516,
                height: 688,
                overflow: 'hidden',
                backgroundColor: EDITORIAL.canvas,
              }}
            >
              <Img
                src={staticFile('textures/reading-split.png')}
                style={{
                  position: 'absolute',
                  left: -906,
                  top: -204,
                  width: 1440,
                  height: 900,
                  transform: `translateX(${rightColSlide}px)`,
                  opacity: splitFade,
                }}
              />
            </div>
          </>
        ) : null}

        {/* [P4] 第1行 "definitive" 划词高亮条（精确落在 reading-split.png [P4] 首行词汇处） */}
        {frame >= 44 ? (
          <div
            style={{
              position: 'absolute',
              left: 393,
              top: 562,
              width: 66 * highlightProgress,
              height: 22,
              borderRadius: 4,
              backgroundColor: 'rgba(29, 79, 122, 0.22)',
              borderBottom: `2px solid ${EDITORIAL.accent}`,
              pointerEvents: 'none',
            }}
          />
        ) : null}

        {/* 模拟 I-beam / 指针划词光标 */}
        {cursorOpacity > 0 ? (
          <div
            style={{
              position: 'absolute',
              left: cursorX,
              top: cursorY,
              opacity: cursorOpacity,
              transform: 'translate(-4px, -10px)',
              pointerEvents: 'none',
            }}
          >
            <svg width="22" height="26" viewBox="0 0 22 26" fill="none">
              <path
                d="M4 2L18 12.5L10.5 14L14 22.5L10.8 24L7.4 15.6L2.5 20V2Z"
                fill={EDITORIAL.ink}
                stroke="#FFFFFF"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        ) : null}

        {/* 出版级质感 Popover 离线词典释义浮窗 (f56–120)，锚定于 [P4] definitive 正上方 */}
        {frame >= 56 ? (
          <div
            style={{
              position: 'absolute',
              left: 370,
              top: 338,
              width: 446,
              borderRadius: 14,
              backgroundColor: EDITORIAL.surface,
              border: `1px solid ${EDITORIAL.line}`,
              boxShadow:
                '0 24px 56px rgba(31, 28, 24, 0.18), 0 4px 14px rgba(29, 79, 122, 0.10)',
              overflow: 'hidden',
              opacity: popOpacity,
              transform: `translateY(${popY}px) scale(${popScale})`,
              transformOrigin: '24px bottom',
              pointerEvents: 'none',
            }}
          >
            {/* 顶部普鲁士蓝书眉细线 */}
            <div style={{ height: 4, backgroundColor: EDITORIAL.accent }} />
            <div style={{ padding: '16px 20px 18px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                  <span
                    style={{
                      fontFamily: FONTS.serif,
                      fontSize: 28,
                      fontWeight: 700,
                      color: EDITORIAL.ink,
                    }}
                  >
                    definitive
                  </span>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 14,
                      color: EDITORIAL.ink2,
                    }}
                  >
                    /dɪˈfɪnətɪv/
                  </span>
                </div>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '3px 9px',
                    borderRadius: 999,
                    backgroundColor: EDITORIAL.accentSoft,
                    color: EDITORIAL.accent,
                  }}
                >
                  CET-4/6 · 离线词库
                </span>
              </div>

              <div
                style={{
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: `1px solid ${EDITORIAL.line}`,
                  fontFamily: FONTS.sans,
                  fontSize: 16,
                  fontWeight: 600,
                  color: EDITORIAL.ink,
                }}
              >
                adj. 决定性的；权威的；最可靠的
              </div>

              <div
                style={{
                  marginTop: 10,
                  padding: '9px 12px',
                  borderRadius: 8,
                  backgroundColor: EDITORIAL.sunken,
                  fontFamily: FONTS.serif,
                  fontSize: 13.5,
                  lineHeight: 1.48,
                  color: EDITORIAL.ink2,
                }}
              >
                “One thing is <strong style={{ color: EDITORIAL.accent }}>definitive</strong>:
                Organic and conventionally grown food are equally nutritious.”
              </div>
            </div>
          </div>
        ) : null}
      </PageCam>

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
          双栏精读，划词即查离线词典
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
          79 套阅读真题 · 37,900+ 离线词条
        </div>
      </div>
    </AbsoluteFill>
  );
};
