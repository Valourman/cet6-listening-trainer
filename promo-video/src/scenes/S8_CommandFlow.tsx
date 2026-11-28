import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { PageCam } from '../lib/PageCam';
import { dampedSettle } from '../lib/helpers/motion';
import { EDITORIAL, FONTS } from '../theme';

/**
 * 与 sfxTimeline.ts 中 S8_TYPING_KEYS 严格帧级呼应的打字序列：
 * f30:'2', f34:'0', f39:'2', f43:'5', f49:' ', f54:'c', f58:'e', f63:'t', f69:'6'
 */
const TYPING_STAGES: readonly { frame: number; text: string; activeKey: string }[] = [
  { frame: 30, text: '2', activeKey: '2' },
  { frame: 34, text: '20', activeKey: '0' },
  { frame: 39, text: '202', activeKey: '2' },
  { frame: 43, text: '2025', activeKey: '5' },
  { frame: 49, text: '2025 ', activeKey: 'SPACE' },
  { frame: 54, text: '2025 c', activeKey: 'C' },
  { frame: 58, text: '2025 ce', activeKey: 'E' },
  { frame: 63, text: '2025 cet', activeKey: 'T' },
  { frame: 69, text: '2025 cet6', activeKey: '6' },
] as const;

// layout.json 中 command-palette-dialog 在 command-palette.png (5760x3600) 内的精确像素裁剪坐标
const DIALOG_PX = { x: 1536, y: 256, w: 2688, h: 1904 } as const;
const DIALOG_DISPLAY_W = 1140;
const DIALOG_SCALE = DIALOG_DISPLAY_W / DIALOG_PX.w; // ~0.4241 (2.36x 超采样，100%锐利)
const DIALOG_DISPLAY_H = Math.round(DIALOG_PX.h * DIALOG_SCALE); // 808px

/** 物理感键帽组件 */
const KeyCap: React.FC<{
  label: string;
  pressed: boolean;
  accent?: boolean;
  width?: number;
}> = ({ label, pressed, accent = false, width }) => (
  <div
    style={{
      minWidth: width ?? 58,
      height: 48,
      padding: '0 16px',
      borderRadius: 11,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: FONTS.mono,
      fontSize: 19,
      fontWeight: 700,
      backgroundColor: pressed
        ? accent
          ? EDITORIAL.accent
          : '#E8F0F8'
        : EDITORIAL.surface,
      color: pressed ? (accent ? '#FFFFFF' : EDITORIAL.accent) : EDITORIAL.ink,
      border: `1.5px solid ${pressed ? EDITORIAL.accent : '#CFC7B8'}`,
      boxShadow: pressed
        ? '0 1px 0 rgba(31,28,24,0.22)'
        : '0 5px 0 #CFC7B8, 0 8px 18px rgba(31,28,24,0.12)',
      transform: `translateY(${pressed ? 4 : 0}px)`,
    }}
  >
    {label}
  </div>
);

/** S8: Editorial 亮场 + 高清正视机位（零斜拍）· Ctrl+K 真人键盘流 */
export const S8_CommandFlow: React.FC = () => {
  const frame = useCurrentFrame();

  // 背景 dim 随命令面板弹出深化
  const paletteOpenT = interpolate(frame, [14, 24], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.2, 0.88, 0.25, 1),
  });
  const enterPressT = interpolate(frame, [84, 88, 96], [0, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const confirmSettleT = interpolate(frame, [86, 102], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // Ctrl+K 键帽指示器在 f8-26 显现并按下（f12-18 按下）
  const ctrlKPressed = frame >= 12 && frame <= 19;
  const ctrlKBadgeOpacity =
    interpolate(frame, [6, 11], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) *
    interpolate(frame, [24, 30], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  // Enter 键帽脉冲（f84-93）
  const enterPressed = frame >= 85 && frame <= 91;

  // 当前已输入字符串与敲击键反馈
  let typedText = '';
  let lastTapFrame = -99;
  let activeKey = '';
  for (const st of TYPING_STAGES) {
    if (frame >= st.frame) {
      typedText = st.text;
      lastTapFrame = st.frame;
      activeKey = st.activeKey;
    }
  }
  const tapFlash = frame - lastTapFrame >= 0 && frame - lastTapFrame <= 3;

  // 光标平滑闪烁（每 14 帧周期，无随机）
  const caretOpacity = frame >= 22 && frame < 85 ? (Math.floor(frame / 7) % 2 === 0 ? 1 : 0.2) : 0;

  // 对话框弹出缩放（带极轻回弹，严禁斜拍 rotX/rotY）
  const dialogScale =
    interpolate(paletteOpenT, [0, 1], [0.93, 1]) +
    dampedSettle(frame - 16, 0.28, 0.42) * 0.012 -
    enterPressT * 0.012;

  // 结果行高亮状态：输入 '2025' 完成后（f43+）锁定首行，按下 Enter（f85）瞬时高亮确认
  const rowActiveT = interpolate(frame, [42, 48], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // 字幕进出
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
  const capY = interpolate(frame, [10, 22], [16, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas, overflow: 'hidden' }}>
      {/* 1. 高清正视机位：真实 library-light.png 基底（rotX/rotY/rotZ 全为 0） */}
      <PageCam
        src="textures/library-light.png"
        pageW={5760}
        pageH={3600}
        backgroundColor={EDITORIAL.canvas}
        keys={[
          { frame: 0, cx: 2880, cy: 1700, zoom: 0.334 },
          { frame: 85, cx: 2880, cy: 1620, zoom: 0.348 },
          { frame: 120, cx: 2880, cy: 1580, zoom: 0.358 },
        ]}
      />

      {/* Editorial 亮场柔和聚焦遮罩（突出居中命令面板） */}
      <AbsoluteFill
        style={{
          backgroundColor: `rgba(31, 28, 24, ${0.26 * paletteOpenT})`,
          backdropFilter: paletteOpenT > 0.05 ? `blur(${(2.5 * paletteOpenT).toFixed(1)}px)` : undefined,
          WebkitBackdropFilter:
            paletteOpenT > 0.05 ? `blur(${(2.5 * paletteOpenT).toFixed(1)}px)` : undefined,
          pointerEvents: 'none',
        }}
      />

      {/* 2. Ctrl + K 实体按键触发指示器（f6-30） */}
      {ctrlKBadgeOpacity > 0.01 ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 410,
            transform: 'translate(-50%, -50%)',
            opacity: ctrlKBadgeOpacity,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '16px 26px',
            borderRadius: 18,
            backgroundColor: 'rgba(253, 251, 247, 0.96)',
            border: `1.5px solid ${EDITORIAL.line}`,
            boxShadow: '0 22px 54px rgba(31, 28, 24, 0.24)',
            zIndex: 20,
          }}
        >
          <KeyCap label="Ctrl" pressed={ctrlKPressed} accent={ctrlKPressed} width={74} />
          <span style={{ fontFamily: FONTS.mono, fontSize: 22, color: EDITORIAL.ink2 }}>+</span>
          <KeyCap label="K" pressed={ctrlKPressed} accent={ctrlKPressed} width={54} />
        </div>
      ) : null}

      {/* 3. 高清正视 Command Palette 聚焦面板（精确裁剪自 command-palette.png） */}
      {paletteOpenT > 0.01 ? (
        <div
          style={{
            position: 'absolute',
            left: (1920 - DIALOG_DISPLAY_W) / 2,
            top: 62,
            width: DIALOG_DISPLAY_W,
            height: DIALOG_DISPLAY_H,
            borderRadius: 20,
            overflow: 'hidden',
            opacity: paletteOpenT,
            transform: `scale(${dialogScale})`,
            transformOrigin: 'center center',
            boxShadow:
              enterPressT > 0.05
                ? `0 32px 84px rgba(29, 79, 122, ${0.28 + 0.24 * enterPressT}), 0 0 0 3px ${EDITORIAL.accent}`
                : '0 32px 84px rgba(31, 28, 24, 0.28), 0 0 0 1px rgba(223, 217, 204, 0.9)',
          }}
        >
          {/* 使用完整原图位移裁剪，保持 2.36x 超采样绝对锐利 */}
          <Img
            src={staticFile('textures/command-palette.png')}
            style={{
              position: 'absolute',
              left: -DIALOG_PX.x * DIALOG_SCALE,
              top: -DIALOG_PX.y * DIALOG_SCALE,
              width: 5760 * DIALOG_SCALE,
              height: 3600 * DIALOG_SCALE,
              display: 'block',
            }}
          />

          {/* 输入框动态打字覆层（从 x=172 起彻底遮住原图蓝色光标与静态 "2025"，保留左侧放大镜与右侧 × / Esc） */}
          <div
            style={{
              position: 'absolute',
              left: 172 * DIALOG_SCALE,
              top: 66 * DIALOG_SCALE,
              width: 1792 * DIALOG_SCALE,
              height: 80 * DIALOG_SCALE,
              backgroundColor: '#FEFCF9',
              display: 'flex',
              alignItems: 'center',
              paddingLeft: 10,
            }}
          >
            {typedText.length === 0 ? (
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 23,
                  color: '#9C9487',
                }}
              >
                搜索真题年份、题型或输入指令...
              </span>
            ) : (
              <span
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 25,
                  fontWeight: 600,
                  color: EDITORIAL.ink,
                  letterSpacing: '0.02em',
                }}
              >
                {typedText}
              </span>
            )}
            <span
              style={{
                display: 'inline-block',
                width: 2.5,
                height: 28,
                marginLeft: 2,
                backgroundColor: EDITORIAL.accent,
                opacity: caretOpacity,
              }}
            />
          </div>

          {/* 尚未输入 '2025' 前的初始列表微遮，输入完成时无缝显露并聚焦第一行 */}
          {rowActiveT < 1 ? (
            <div
              style={{
                position: 'absolute',
                left: 52 * DIALOG_SCALE,
                top: 344 * DIALOG_SCALE,
                width: 2540 * DIALOG_SCALE,
                height: 252 * DIALOG_SCALE,
                backgroundColor: 'rgba(253, 251, 247, 0.56)',
                opacity: 1 - rowActiveT,
                pointerEvents: 'none',
              }}
            />
          ) : null}

          {/* 首行实时高亮边框 + f85 Enter 确认闪光 */}
          <div
            style={{
              position: 'absolute',
              left: 48 * DIALOG_SCALE,
              top: 344 * DIALOG_SCALE,
              width: 2556 * DIALOG_SCALE,
              height: 248 * DIALOG_SCALE,
              borderRadius: 12,
              border: `2px solid rgba(29, 79, 122, ${0.42 * rowActiveT + 0.58 * enterPressT})`,
              backgroundColor: `rgba(29, 79, 122, ${0.18 * enterPressT})`,
              boxShadow:
                enterPressT > 0.05
                  ? `inset 0 0 28px rgba(29, 79, 122, ${0.28 * enterPressT})`
                  : 'none',
              pointerEvents: 'none',
            }}
          />

          {/* f85 回车确认后的瞬时直达徽标提示 */}
          {confirmSettleT > 0.02 ? (
            <div
              style={{
                position: 'absolute',
                right: 34,
                top: 204,
                padding: '8px 18px',
                borderRadius: 999,
                backgroundColor: EDITORIAL.accent,
                color: '#FFFFFF',
                fontFamily: FONTS.sans,
                fontSize: 18,
                fontWeight: 700,
                letterSpacing: '0.04em',
                opacity: confirmSettleT,
                transform: `translateY(${(1 - confirmSettleT) * 6}px)`,
                boxShadow: '0 8px 20px rgba(29, 79, 122, 0.32)',
              }}
            >
              ✓ 瞬时直达 · 2025.12 第 1 套
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 4. 实时键盘节奏 HUD（位于面板右下外侧，与字幕保持安全间距） */}
      {frame >= 26 && frame <= 105 ? (
        <div
          style={{
            position: 'absolute',
            right: 84,
            bottom: 246,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 16px',
            borderRadius: 14,
            backgroundColor: 'rgba(253, 251, 247, 0.94)',
            border: `1px solid ${EDITORIAL.line}`,
            boxShadow: '0 12px 28px rgba(31, 28, 24, 0.14)',
          }}
        >
          <span style={{ fontFamily: FONTS.mono, fontSize: 15, color: EDITORIAL.ink2 }}>KEY</span>
          <KeyCap
            label={activeKey || '…'}
            pressed={tapFlash}
            accent={tapFlash}
            width={activeKey === 'SPACE' ? 88 : 50}
          />
          <KeyCap label="Enter ↵" pressed={enterPressed} accent={enterPressed} width={104} />
        </div>
      ) : null}

      {/* 5. 底部 Editorial 柔和渐变 Scrim + 高对比双行字幕（主 60px / 副 35px） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 295,
          background:
            'linear-gradient(to top, rgba(248, 245, 238, 0.98) 0%, rgba(248, 245, 238, 0.88) 56%, rgba(248, 245, 238, 0) 100%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 42,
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
            color: EDITORIAL.ink,
            lineHeight: 1.15,
          }}
        >
          Ctrl+K 瞬达全科，60fps 零卡顿
        </div>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 35,
            fontWeight: 600,
            letterSpacing: '0.08em',
            color: EDITORIAL.accent,
            lineHeight: 1.25,
          }}
        >
          全键盘效率流 · 离线本地零外泄
        </div>
      </div>
    </AbsoluteFill>
  );
};
