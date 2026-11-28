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
import { EDITORIAL, FONTS, STUDIO } from '../theme';

const LIVE_BARS = [
  0.42, 0.78, 0.56, 0.94, 0.65, 0.88, 0.48, 0.98, 0.72, 0.61, 0.85, 0.52,
  0.91, 0.64, 0.76, 0.44,
];

/**
 * S3: 精听暗室 · 进卷关灯沉浸听写（local 0–150f，local f60 = 全局 f300 冲击#1）
 * local f0–59: 亮场准备态 + 顶部中央拟物化 STUDIO 关灯拨动开关 & 光束聚焦；
 * local f60: 圆形虹膜暗场关灯转场 + 瞬切 Studio 录音棚暗场精听界面，叠加实时琥珀声波与 A-B 复读脉冲。
 */
export const S3_StudioLightsOff: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const isStudio = frame >= 60;

  // f32–52 开关拨动到 STUDIO 侧，f52–60 虹膜急速合拢/切场
  const toggleProgress = interpolate(frame, [32, 48], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const switchPanelIn = spring({
    frame: Math.max(0, frame - 6),
    fps,
    config: { damping: 15, stiffness: 150, mass: 0.85 },
  });

  // 光束聚焦收敛 (f18–56)
  const beamOpacity = interpolate(frame, [18, 42, 58, 60], [0, 0.72, 0.95, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 冲击#1：圆形虹膜关灯遮罩 (f52–60 快速收缩全黑，f60–72 从中心极速张开 Studio 暗场)
  const irisCloseRadius = interpolate(frame, [52, 60], [1250, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.55, 0, 1, 0.45),
  });
  const irisOpenRadius = interpolate(frame, [60, 74], [0, 1300], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  // f60 瞬切琥珀冲击波光环
  const shockwaveT = interpolate(frame, [60, 82], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  // 120 BPM 声波跳动 (f62–150)
  const beatAngle = (frame / 15) * Math.PI * 2;
  const playCursorX = interpolate(frame, [62, 150], [74, 392], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  });

  // A-B 复读按钮脉冲（120 BPM 节拍脉冲）
  const abPulse = 0.5 + 0.5 * Math.sin(beatAngle);

  // 底部字幕过渡
  const capIn = interpolate(frame, [8, 22], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const capOut = interpolate(frame, [136, 150], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ backgroundColor: isStudio ? STUDIO.canvas : EDITORIAL.canvas }}>
      {!isStudio ? (
        /* ============ 上半场 (f0–59): 亮场准备态 + STUDIO 关灯拨动开关 ============ */
        <AbsoluteFill>
          <PageCam
            src="textures/library-light.png"
            pageW={1440}
            pageH={900}
            backgroundColor={EDITORIAL.canvas}
            keys={[
              { frame: 0, cx: 950, cy: 175, zoom: 1.52, rotX: 2, rotY: -2, persp: 1600 },
              { frame: 59, cx: 1035, cy: 152, zoom: 1.68, rotX: 3, rotY: -1, persp: 1500 },
            ]}
          />

          {/* 顶部聚光灯暗角 + 聚焦光束 */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'radial-gradient(circle 460px at 56% 42%, rgba(255,255,255,0) 20%, rgba(11, 17, 28, 0.58) 100%)',
              opacity: beamOpacity,
              pointerEvents: 'none',
            }}
          />

          {/* 顶部中央拟物化 STUDIO 关灯拨动开关 */}
          <div
            style={{
              position: 'absolute',
              top: 72,
              left: '50%',
              transform: `translate(-50%, ${(1 - switchPanelIn) * -36}px) scale(${0.92 + switchPanelIn * 0.08})`,
              opacity: switchPanelIn,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 16,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 24,
                padding: '16px 28px',
                borderRadius: 999,
                backgroundColor: '#121926',
                border: '1.5px solid rgba(251, 191, 36, 0.36)',
                boxShadow:
                  '0 24px 60px rgba(7, 12, 20, 0.42), inset 0 1px 0 rgba(255,255,255,0.14)',
              }}
            >
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 20,
                  fontWeight: 600,
                  letterSpacing: '0.14em',
                  color: toggleProgress < 0.5 ? '#EFEBE2' : '#64748B',
                }}
              >
                EDITORIAL
              </span>

              {/* 拟物化开关轨道 */}
              <div
                style={{
                  position: 'relative',
                  width: 112,
                  height: 52,
                  borderRadius: 999,
                  backgroundColor:
                    toggleProgress > 0.5 ? '#261B0A' : '#1E293B',
                  border: `1.5px solid ${
                    toggleProgress > 0.5 ? '#F59E0B' : '#475569'
                  }`,
                  boxShadow:
                    toggleProgress > 0.5
                      ? '0 0 24px rgba(245, 158, 11, 0.45), inset 0 2px 6px rgba(0,0,0,0.6)'
                      : 'inset 0 2px 6px rgba(0,0,0,0.55)',
                }}
              >
                {/* 金属拨钮 */}
                <div
                  style={{
                    position: 'absolute',
                    top: 5,
                    left: 5 + toggleProgress * 60,
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    background:
                      toggleProgress > 0.5
                        ? 'linear-gradient(145deg, #FDE68A, #F59E0B)'
                        : 'linear-gradient(145deg, #F8FAFC, #94A3B8)',
                    boxShadow:
                      toggleProgress > 0.5
                        ? '0 0 18px rgba(251, 191, 36, 0.85), 0 3px 8px rgba(0,0,0,0.4)'
                        : '0 3px 8px rgba(0,0,0,0.4)',
                  }}
                />
              </div>

              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 20,
                  fontWeight: 700,
                  letterSpacing: '0.14em',
                  color: toggleProgress > 0.5 ? '#FBBF24' : '#94A3B8',
                  textShadow:
                    toggleProgress > 0.5
                      ? '0 0 16px rgba(245, 158, 11, 0.6)'
                      : 'none',
                }}
              >
                STUDIO · 关灯
              </span>
            </div>
          </div>

          {/* 虹膜关灯收缩罩 (f52–60) */}
          {frame >= 52 ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: STUDIO.sunken,
                WebkitMaskImage: `radial-gradient(circle ${irisCloseRadius}px at 50% 48%, transparent 98%, black 100%)`,
                maskImage: `radial-gradient(circle ${irisCloseRadius}px at 50% 48%, transparent 98%, black 100%)`,
                pointerEvents: 'none',
              }}
            />
          ) : null}
        </AbsoluteFill>
      ) : (
        /* ============ 下半场 (f60–150): Studio 录音棚暗场 + 波形/A-B 脉冲叠加 ============ */
        <AbsoluteFill>
          <PageCam
            src="textures/player-studio.png"
            pageW={1440}
            pageH={900}
            backgroundColor={STUDIO.canvas}
            keys={[
              { frame: 60, cx: 470, cy: 365, zoom: 1.54, rotX: 2.2, rotY: 4.5, persp: 1500 },
              { frame: 108, cx: 425, cy: 315, zoom: 1.72, rotX: 3.4, rotY: 5.8, persp: 1450 },
              { frame: 150, cx: 425, cy: 315, zoom: 1.70, rotX: 3.0, rotY: 5.2, persp: 1450 },
            ]}
          >
            {/* 叠加在 waveform 顶部中央纯暗空隙（避开左侧 SENTENCE #13 与右侧图例文字） */}
            <div
              style={{
                position: 'absolute',
                left: 196,
                top: 93,
                width: 388,
                height: 22,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '3px 10px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: '#FBBF24',
                    boxShadow: '0 0 8px #F59E0B',
                  }}
                />
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 10,
                    fontWeight: 600,
                    letterSpacing: '0.1em',
                    color: '#FDE68A',
                  }}
                >
                  LIVE WAVEFORM · 120 BPM
                </span>
              </div>

              {/* 16 根迷你琥珀律动柱 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 18 }}>
                {LIVE_BARS.map((base, idx) => {
                  const mod = 0.45 + 0.55 * Math.abs(Math.sin(beatAngle * 0.75 + idx * 0.55));
                  const barH = Math.max(4, Math.round(base * mod * 16));
                  return (
                    <div
                      key={idx}
                      style={{
                        width: 3,
                        height: barH,
                        borderRadius: 2,
                        backgroundColor: idx % 3 === 0 ? '#FFE59E' : '#F59E0B',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* 已播波形随播放推进柔和琥珀染光 */}
            <div
              style={{
                position: 'absolute',
                left: 52,
                top: 126,
                width: Math.max(0, playCursorX - 52),
                height: 84,
                borderRadius: 6,
                background:
                  'linear-gradient(90deg, rgba(245, 158, 11, 0.04) 0%, rgba(245, 158, 11, 0.18) 100%)',
                mixBlendMode: 'screen',
                pointerEvents: 'none',
              }}
            />

            {/* 叠加在波形窗体内的精细琥珀播放游标线 */}
            <div
              style={{
                position: 'absolute',
                left: playCursorX,
                top: 126,
                width: 2,
                height: 84,
                background:
                  'linear-gradient(to bottom, #FFE59E, #F59E0B 60%, transparent)',
                boxShadow: '0 0 12px rgba(245, 158, 11, 0.9)',
                pointerEvents: 'none',
              }}
            />

            {/* A-B 复读控件区域脉冲光环（完整套住设 A [ 与 设 B ] 按钮外缘，不切穿文字） */}
            <div
              style={{
                position: 'absolute',
                left: 117,
                top: 305,
                width: 154,
                height: 31,
                borderRadius: 8,
                border: '1.5px solid rgba(251, 191, 36, 0.78)',
                boxShadow: `0 0 ${10 + abPulse * 14}px rgba(245, 158, 11, ${0.28 + abPulse * 0.42})`,
                pointerEvents: 'none',
              }}
            />
          </PageCam>

          {/* 虹膜张开转场 (f60–74) */}
          {frame <= 74 ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: STUDIO.sunken,
                WebkitMaskImage: `radial-gradient(circle ${irisOpenRadius}px at 50% 48%, transparent 96%, black 100%)`,
                maskImage: `radial-gradient(circle ${irisOpenRadius}px at 50% 48%, transparent 96%, black 100%)`,
                pointerEvents: 'none',
              }}
            />
          ) : null}

          {/* 冲击#1 克制琥珀光环冲击波 (f60–82) */}
          {frame <= 82 ? (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '48%',
                width: 140 + shockwaveT * 1160,
                height: 140 + shockwaveT * 1160,
                transform: 'translate(-50%, -50%)',
                borderRadius: '50%',
                border: `3px solid rgba(251, 191, 36, ${(1 - shockwaveT) * 0.75})`,
                boxShadow: `0 0 42px rgba(245, 158, 11, ${(1 - shockwaveT) * 0.45})`,
                pointerEvents: 'none',
              }}
            />
          ) : null}
        </AbsoluteFill>
      )}

      {/* 底部高对比渐变 Scrim + 主/副字幕（随亮/暗场平滑适配高对比度） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 270,
          background: isStudio
            ? 'linear-gradient(to top, rgba(7, 12, 20, 0.96) 0%, rgba(11, 17, 28, 0.86) 56%, rgba(11, 17, 28, 0) 100%)'
            : 'linear-gradient(to top, rgba(11, 17, 28, 0.92) 0%, rgba(11, 17, 28, 0.72) 52%, rgba(11, 17, 28, 0) 100%)',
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
            color: STUDIO.ink,
            letterSpacing: '0.04em',
            lineHeight: 1.15,
            textShadow: '0 4px 20px rgba(0,0,0,0.65)',
          }}
        >
          进卷关灯，沉浸录音棚精听
        </div>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 36,
            fontWeight: 500,
            color: STUDIO.accentLight,
            letterSpacing: '0.08em',
          }}
        >
          逐句同步高亮 · A-B 复读 · 听写精研
        </div>
      </div>
    </AbsoluteFill>
  );
};
