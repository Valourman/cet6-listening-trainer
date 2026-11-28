import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { DigitRoll } from '../lib/DigitRoll';
import { dampedSettle } from '../lib/helpers/motion';
import { FONTS, STUDIO } from '../theme';

const DIGIT_POOL = '0123456789';

/**
 * 精准支持任意起始数字（425 → 710）加速滚动至目标值的等宽机械数字滚轮
 */
const ScoreRoller425To710: React.FC<{
  frame: number;
  fontSize?: number;
}> = ({ frame, fontSize = 156 }) => {
  const lineH = Math.round(fontSize * 1.08);
  // 425 -> 710：百位 4->7 (3步), 十位 2->11 (9步), 个位 5->20 (15步，疾速旋转感)
  const columns = [
    { start: 4, steps: 3, endFrame: 52, startFrame: 6 },
    { start: 2, steps: 9, endFrame: 56, startFrame: 4 },
    { start: 5, steps: 15, endFrame: 60, startFrame: 2 },
  ] as const;

  return (
    <div
      style={{
        display: 'inline-flex',
        height: lineH,
        overflow: 'hidden',
        fontFamily: FONTS.mono,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        lineHeight: `${lineH}px`,
      }}
    >
      {columns.map((col, idx) => {
        const progress = interpolate(frame, [col.startFrame, col.endFrame], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.bezier(0.22, 0.85, 0.25, 1),
        });
        // 锁定瞬间的微小机械回弹（<1.5px，只在落定后衰减）
        const lockBounce =
          frame >= col.endFrame ? dampedSettle(frame - col.endFrame, 0.26, 0.38) * 5 : 0;
        const yOffset = (col.start + col.steps * progress) * lineH + lockBounce;

        // 构建长数字柱保证连续向上滚动不穿帮
        const stripDigits = Array.from({ length: 24 }, (_, k) => DIGIT_POOL[k % 10]);

        return (
          <div
            key={idx}
            style={{
              display: 'inline-block',
              height: lineH,
              width: Math.round(fontSize * 0.64),
              textAlign: 'center',
            }}
          >
            <div style={{ transform: `translateY(${-yOffset}px)` }}>
              {stripDigits.map((d, j) => (
                <div
                  key={j}
                  style={{
                    height: lineH,
                    fontSize,
                    lineHeight: `${lineH}px`,
                    background: 'linear-gradient(180deg, #FFF7E0 0%, #FBBF24 55%, #D97706 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    filter: 'drop-shadow(0 8px 24px rgba(245, 158, 11, 0.34))',
                  }}
                >
                  {d}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** S7: 710 分全真考场 + 冲击#2（local f60 / 全局 f810）+ 四维雷达双景过渡 */
export const S7_Mock710Orbit: React.FC = () => {
  const frame = useCurrentFrame();

  // 阶段 A (f0-68)：710 分双答题卡立体 Orbit 环绕 + 冲击#2
  // 阶段 B (f68-150)：平稳过渡到 mock-exam + stats-radar 真实双景页面
  const phaseSwitch = interpolate(frame, [66, 88], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.33, 0, 0.15, 1),
  });

  const stageAOpacity = 1 - phaseSwitch;
  const stageAScale = interpolate(phaseSwitch, [0, 1], [1, 0.86]);
  const stageBOpacity = phaseSwitch;

  // 3D Orbit 环绕参数（f0-60 绕 Y 轴从 -22deg 优雅旋至 +4deg，严禁手抖）
  const orbitRotY = interpolate(frame, [0, 60, 75], [-22, 3, 8], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  });
  const orbitRotX = interpolate(frame, [0, 60], [10, 4], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // local f60 冲击#2：「估算」徽标 + 琥珀冲击波 + 锁止震感
  const impactT = interpolate(frame, [59, 64, 86], [0, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const shockwaveRadius = interpolate(frame, [60, 82], [90, 860], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.poly(4)),
  });
  const shockwaveOpacity = interpolate(frame, [60, 64, 82], [0, 0.78, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const estBadgeOpacity = interpolate(frame, [57, 62], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const estBadgeScale =
    interpolate(frame, [57, 62], [0.76, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.back(1.8)),
    }) +
    dampedSettle(frame - 60, 0.25, 0.35) * 0.06;

  // 倒计时环走针（59:45 倒数效果）
  const ringProgress = interpolate(frame, [0, 68], [0.82, 0.64], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.quad),
  });
  const ringCircumference = 2 * Math.PI * 52;

  // 阶段 B 双景分屏入场推近（f92-150 保留饱满静止可读呼吸）
  const leftPanelX = interpolate(frame, [66, 94], [-140, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.2, 0.85, 0.25, 1),
  });
  const rightPanelX = interpolate(frame, [66, 94], [140, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.2, 0.85, 0.25, 1),
  });
  const dualZoomScale = interpolate(frame, [88, 132, 150], [0.97, 1.0, 1.0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // 字幕进出场
  const capIn = interpolate(frame, [12, 24], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const capOut = interpolate(frame, [136, 150], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const capOpacity = capIn * capOut;
  const capY = interpolate(frame, [12, 24], [18, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  return (
    <AbsoluteFill style={{ backgroundColor: STUDIO.sunken, overflow: 'hidden' }}>
      {/* 拉丝深金属背景纹理 + Studio 琥珀舞台径向光 */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse 75% 65% at 50% 42%, #192334 0%, #0B111C 58%, #070C14 100%)',
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage:
            'repeating-linear-gradient(90deg, rgba(255,255,255,0.018) 0px, rgba(255,255,255,0.018) 1px, transparent 1px, transparent 4px)',
          opacity: 0.7,
          pointerEvents: 'none',
        }}
      />

      {/* ==================== 阶段 A：710 分双卡 Orbit + DigitRoll 冲击#2 ==================== */}
      <AbsoluteFill
        style={{
          opacity: stageAOpacity,
          transform: `scale(${stageAScale})`,
          perspective: '1700px',
        }}
      >
        {/* f60 克制琥珀光环冲击波（以中央 710 主卡为圆心） */}
        {shockwaveOpacity > 0.01 ? (
          <div
            style={{
              position: 'absolute',
              left: 960 - shockwaveRadius / 2,
              top: 196 - shockwaveRadius / 2,
              width: shockwaveRadius,
              height: shockwaveRadius,
              borderRadius: '50%',
              border: `${Math.max(1.5, 5 * (1 - (shockwaveRadius - 90) / 770))}px solid ${STUDIO.accentLight}`,
              boxShadow: `0 0 42px rgba(245, 158, 11, ${0.45 * shockwaveOpacity})`,
              opacity: shockwaveOpacity,
              pointerEvents: 'none',
            }}
          />
        ) : null}

        {/* 中上方焦点：巨型 710 分总分冲击盒（与下方双答题卡彻底错开，零压盖） */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 62,
            transform: 'translate(-50%, 0)',
            padding: '22px 52px 26px',
            borderRadius: 28,
            backgroundColor: 'rgba(11, 17, 28, 0.90)',
            border: `1.5px solid ${
              impactT > 0.1 ? STUDIO.accentGlow : 'rgba(245, 158, 11, 0.45)'
            }`,
            boxShadow: `0 24px 68px rgba(0, 0, 0, 0.72), 0 0 ${Math.round(44 * (0.25 + impactT * 0.75))}px rgba(245, 158, 11, 0.34)`,
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            zIndex: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 4 }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 16,
                letterSpacing: '0.18em',
                color: STUDIO.ink2,
              }}
            >
              CET-4 / CET-6 FULL PAPER SCALE
            </span>
            {/* 必须清晰可见的「估算」徽标 */}
            <span
              style={{
                opacity: estBadgeOpacity,
                transform: `scale(${estBadgeScale})`,
                padding: '4px 14px',
                borderRadius: 999,
                backgroundColor: 'rgba(245, 158, 11, 0.2)',
                border: `1px solid ${STUDIO.accentLight}`,
                color: STUDIO.accentGlow,
                fontFamily: FONTS.sans,
                fontSize: 18,
                fontWeight: 700,
                letterSpacing: '0.06em',
              }}
            >
              估算
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
            <ScoreRoller425To710 frame={frame} fontSize={146} />
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 36,
                fontWeight: 600,
                color: STUDIO.ink2,
              }}
            >
              / 710
            </span>
          </div>
        </div>

        {/* 3D Orbit 双答题卡立体容器（下方左右对称双翼展开，标题与圆环 100% 完整可见） */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transformStyle: 'preserve-3d',
            transform: `rotateX(${orbitRotX}deg) rotateY(${orbitRotY * 0.75}deg)`,
          }}
        >
          {/* 左卡：答题卡 1（写作 + 听力卡） */}
          <div
            style={{
              position: 'absolute',
              left: 164,
              top: 368,
              width: 756,
              height: 404,
              borderRadius: 24,
              background: 'linear-gradient(145deg, #212B3F 0%, #111927 100%)',
              border: `1px solid ${impactT > 0.15 ? STUDIO.accentLight : 'rgba(245, 158, 11, 0.38)'}`,
              boxShadow:
                '0 30px 70px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.1)',
              padding: '28px 34px',
              transform: 'translateZ(20px) rotateY(7deg)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 15,
                  letterSpacing: '0.14em',
                  color: STUDIO.accentLight,
                }}
              >
                ANSWER SHEET · 01
              </span>
              <span
                style={{
                  padding: '5px 14px',
                  borderRadius: 999,
                  backgroundColor: STUDIO.accentSoft,
                  color: STUDIO.accentGlow,
                  fontFamily: FONTS.mono,
                  fontSize: 14,
                }}
              >
                播完即收卡 · 禁暂停
              </span>
            </div>

            <div>
              <div style={{ fontFamily: FONTS.sans, fontSize: 30, fontWeight: 700, color: STUDIO.ink }}>
                答题卡 1 · 写作与听力卡
              </div>
              <div style={{ marginTop: 8, fontFamily: FONTS.sans, fontSize: 18, color: STUDIO.ink2 }}>
                Part I 写作（30m）→ 自动切入 Part II 听力（30m）
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
              <div
                style={{
                  flex: 1,
                  padding: '16px 20px',
                  borderRadius: 14,
                  backgroundColor: 'rgba(7, 12, 20, 0.72)',
                  border: '1px solid rgba(245, 158, 11, 0.25)',
                }}
              >
                <div style={{ fontFamily: FONTS.sans, fontSize: 15, color: STUDIO.ink2 }}>听力分项（估算）</div>
                <div style={{ marginTop: 4 }}>
                  <DigitRoll value="248" delay={6} durationPerDigit={20} stagger={3} fontSize={38} color={STUDIO.accentLight} />
                </div>
              </div>

              {/* 倒计时环（100% 完整露出） */}
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <svg width={124} height={124} viewBox="0 0 120 120">
                  <circle
                    cx="60"
                    cy="60"
                    r="52"
                    fill="none"
                    stroke="rgba(154, 168, 191, 0.2)"
                    strokeWidth="7"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="52"
                    fill="none"
                    stroke={STUDIO.accentLight}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringCircumference * (1 - ringProgress)}
                    transform="rotate(-90 60 60)"
                  />
                  <text
                    x="60"
                    y="57"
                    textAnchor="middle"
                    fill={STUDIO.ink}
                    fontSize="18"
                    fontWeight="700"
                    fontFamily={FONTS.mono}
                  >
                    15s
                  </text>
                  <text
                    x="60"
                    y="77"
                    textAnchor="middle"
                    fill={STUDIO.ink2}
                    fontSize="12"
                    fontFamily={FONTS.sans}
                  >
                    断点续考
                  </text>
                </svg>
              </div>
            </div>
          </div>

          {/* 右卡：答题卡 2（阅读 + 翻译卡） */}
          <div
            style={{
              position: 'absolute',
              left: 1000,
              top: 368,
              width: 756,
              height: 404,
              borderRadius: 24,
              background: 'linear-gradient(145deg, #1B2537 0%, #101724 100%)',
              border: '1px solid rgba(154, 168, 191, 0.28)',
              boxShadow: '0 28px 64px rgba(0,0,0,0.62)',
              padding: '28px 34px',
              transform: 'translateZ(-10px) rotateY(-7deg)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 15,
                  letterSpacing: '0.14em',
                  color: STUDIO.ink2,
                }}
              >
                ANSWER SHEET · 02
              </span>
              <span
                style={{
                  padding: '5px 14px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(107, 166, 232, 0.16)',
                  color: '#8EC1F8',
                  fontFamily: FONTS.mono,
                  fontSize: 14,
                }}
              >
                70 MIN HARD LIMIT
              </span>
            </div>
            <div>
              <div style={{ fontFamily: FONTS.sans, fontSize: 30, fontWeight: 700, color: STUDIO.ink }}>
                答题卡 2 · 阅读与翻译卡
              </div>
              <div style={{ marginTop: 8, fontFamily: FONTS.sans, fontSize: 18, color: STUDIO.ink2 }}>
                Part III 阅读理解（40m）· Part IV 段落翻译（30m）
              </div>
            </div>
            <div style={{ display: 'flex', gap: 18 }}>
              <div
                style={{
                  flex: 1,
                  padding: '16px 20px',
                  borderRadius: 14,
                  backgroundColor: 'rgba(7, 12, 20, 0.65)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <div style={{ fontFamily: FONTS.sans, fontSize: 15, color: STUDIO.ink2 }}>阅读分项（估算）</div>
                <div style={{ marginTop: 4 }}>
                  <DigitRoll value="249" delay={8} durationPerDigit={20} stagger={3} fontSize={38} color="#8EC1F8" />
                </div>
              </div>
              <div
                style={{
                  flex: 1,
                  padding: '16px 20px',
                  borderRadius: 14,
                  backgroundColor: 'rgba(7, 12, 20, 0.65)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <div style={{ fontFamily: FONTS.sans, fontSize: 15, color: STUDIO.ink2 }}>写译分项（估算）</div>
                <div style={{ marginTop: 4 }}>
                  <DigitRoll value="213" delay={12} durationPerDigit={20} stagger={3} fontSize={38} color={STUDIO.accentLight} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </AbsoluteFill>

      {/* ==================== 阶段 B：真实 mock-exam + stats-radar 双景同框 ==================== */}
      <AbsoluteFill
        style={{
          opacity: stageBOpacity,
          transform: `scale(${dualZoomScale})`,
          padding: '54px 72px 210px',
          display: 'flex',
          flexDirection: 'row',
          gap: 32,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {/* 左屏：710 分全真整卷模考中心（外置顶部标题，主内容区 4896px 完整无裁切入镜） */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            transform: `translateX(${leftPanelX}px)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
            <span
              style={{
                padding: '6px 14px',
                borderRadius: 999,
                backgroundColor: 'rgba(11, 17, 28, 0.9)',
                border: `1px solid ${STUDIO.accent}`,
                fontFamily: FONTS.mono,
                fontSize: 14,
                color: STUDIO.accentGlow,
              }}
            >
              MOCK EXAM · 两张答题卡分段硬限时
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 14, color: STUDIO.ink2 }}>
              33 SETS READY
            </span>
          </div>

          <div
            style={{
              position: 'relative',
              width: '100%',
              height: 556,
              borderRadius: 22,
              overflow: 'hidden',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              boxShadow: '0 28px 64px rgba(0, 0, 0, 0.65)',
              backgroundColor: '#F8F5EE',
            }}
          >
            {(() => {
              const zoom = interpolate(frame, [66, 112], [0.168, 0.175], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: Easing.out(Easing.cubic),
              });
              const cx = 3312;
              const cy = interpolate(frame, [66, 112], [1760, 1720], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: Easing.out(Easing.cubic),
              });
              return (
                <Img
                  src={staticFile('textures/mock-exam.png')}
                  style={{
                    position: 'absolute',
                    width: 5760,
                    height: 3600,
                    transformOrigin: '0 0',
                    transform: `translate(${436 - cx * zoom}px, ${278 - cy * zoom}px) scale(${zoom})`,
                    display: 'block',
                  }}
                />
              );
            })()}
          </div>
        </div>

        {/* 右屏：四维能力雷达 + 估算总分诊断（外置顶部标题，四张指标卡+雷达+柱状图完整无裁切） */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            transform: `translateX(${rightPanelX}px)`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
            <span
              style={{
                padding: '6px 14px',
                borderRadius: 999,
                backgroundColor: 'rgba(11, 17, 28, 0.9)',
                border: `1px solid ${STUDIO.accentLight}`,
                fontFamily: FONTS.mono,
                fontSize: 14,
                color: STUDIO.accentGlow,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <span>FOUR-DIMENSIONAL RADAR</span>
              <span
                style={{
                  padding: '1px 7px',
                  borderRadius: 6,
                  backgroundColor: 'rgba(245, 158, 11, 0.24)',
                  fontFamily: FONTS.sans,
                  fontWeight: 700,
                }}
              >
                估算
              </span>
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 14, color: STUDIO.ink2 }}>
              LISTEN · READ · WRITE · TRANS
            </span>
          </div>

          <div
            style={{
              position: 'relative',
              width: '100%',
              height: 556,
              borderRadius: 22,
              overflow: 'hidden',
              border: '1px solid rgba(245, 158, 11, 0.36)',
              boxShadow: '0 28px 64px rgba(0, 0, 0, 0.65)',
              backgroundColor: '#F8F5EE',
            }}
          >
            {(() => {
              const zoom = interpolate(frame, [66, 112], [0.168, 0.175], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: Easing.out(Easing.cubic),
              });
              const cx = 3312;
              const cy = interpolate(frame, [66, 112], [1860, 1910], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: Easing.out(Easing.cubic),
              });
              return (
                <Img
                  src={staticFile('textures/stats-radar.png')}
                  style={{
                    position: 'absolute',
                    width: 5760,
                    height: 3600,
                    transformOrigin: '0 0',
                    transform: `translate(${436 - cx * zoom}px, ${278 - cy * zoom}px) scale(${zoom})`,
                    display: 'block',
                  }}
                />
              );
            })()}
          </div>
        </div>
      </AbsoluteFill>

      {/* ==================== 底部渐变 Scrim + 高对比大字幕 ==================== */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 300,
          background:
            'linear-gradient(to top, rgba(7, 12, 20, 0.96) 0%, rgba(11, 17, 28, 0.85) 54%, rgba(11, 17, 28, 0) 100%)',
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
            color: STUDIO.ink,
            textShadow: '0 4px 24px rgba(0,0,0,0.72)',
            lineHeight: 1.15,
          }}
        >
          710 分全真考场，四维精准诊断
        </div>
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 35,
            fontWeight: 500,
            letterSpacing: '0.08em',
            color: STUDIO.accentLight,
            lineHeight: 1.25,
          }}
        >
          两张答题卡硬限时 · 15s 断点续考
        </div>
      </div>
    </AbsoluteFill>
  );
};
