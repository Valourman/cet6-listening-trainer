import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
} from 'remotion';
import layoutJson from '../../public/layout.json';
import { PageCam, type CamKey } from '../lib/PageCam';
import { EDITORIAL, FONTS, MOTION_TOKENS } from '../theme';
import { useFrame30 } from '../timeline';

export const S2_DEFAULTS = {
  badgeText: '86 套历年真题',
  noteLine1: '86 套历年真题',
  noteLine2: '纸墨排版 · 毫秒检索',
  captionText: '86 套四六级真题 · 纸墨版式一触即达',
  captionSubtext: 'EXAM LIBRARY',
  accentColor: EDITORIAL.accent,
  highlightColor: 'rgba(245, 158, 11, 0.34)',
  captionSize: MOTION_TOKENS.subtitleSizeMain,
  duration: 120,
} as const;

export type S2Props = Partial<{
  badgeText: string;
  noteLine1: string;
  noteLine2: string;
  captionText: string;
  captionSubtext: string;
  accentColor: string;
  highlightColor: string;
  captionSize: number;
  duration: number;
}>;

const PUSH_EASE = Easing.bezier(0.35, 0, 0.2, 1);
const POP_EASE = Easing.bezier(0.2, 1.25, 0.3, 1);
const RESEAT_EASE = Easing.bezier(0.4, 0, 0.3, 1.05);
const RADIUS = 14;
const BEAM_CORE = 'rgba(255, 248, 232, 0.98)';

export const S2_LibraryHero: React.FC<S2Props> = (props) => {
  const cfg = { ...S2_DEFAULTS, ...props };
  const frame = useFrame30();

  const pageW = layoutJson.logicalViewport?.width ?? 1440;
  const pageH = layoutJson.logicalViewport?.height ?? 900;
  const heroCss = layoutJson.elements?.['library-hero-card']?.css ?? {
    x: 256,
    y: 314,
    w: 274,
    h: 193,
  };

  const mcx = heroCss.x + heroCss.w / 2;
  const mcy = heroCss.y + heroCss.h / 2;
  const baseZoom = Math.min(1920 / pageW, 1080 / pageH) * 0.92;
  const pushZoom = Math.max(2.35, (640 / heroCss.w) * 1.05);

  // 相机轨迹：0–24f 正视全页 → 24–40f 斜侧 34° 推进 → 40–120f 锁死（严禁尾漂）
  const camKeys: CamKey[] = [
    { frame: 0, cx: pageW / 2, cy: pageH / 2, zoom: baseZoom, rotX: 0, rotY: 0, rotZ: 0, persp: 1200 },
    { frame: 24, cx: pageW / 2, cy: pageH / 2, zoom: baseZoom, rotX: 0, rotY: 0, rotZ: 0, persp: 1200 },
    { frame: 40, cx: mcx - 26, cy: mcy, zoom: pushZoom, rotX: 8, rotY: 34, rotZ: 1.8, persp: 1200 },
    { frame: 120, cx: mcx - 26, cy: mcy, zoom: pushZoom, rotX: 8, rotY: 34, rotZ: 1.8, persp: 1200 },
  ];

  // 开场淡入
  const macroIn = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.3, 0, 0.2, 1),
  });

  // 游走聚光灯：4 个中间站后锁定卡心，随推近移向屏幕中央
  const lockSpotX = ((960 + (mcx - pageW / 2) * baseZoom) / 1920) * 100;
  const lockSpotY = ((540 + (mcy - pageH / 2) * baseZoom) / 1080) * 100;
  const spotEase = Easing.bezier(0.4, 0, 0.3, 1);
  const spotX = interpolate(frame, [2, 6, 12, 18, 24, 40], [72, 72, 26, 56, lockSpotX, 52], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: spotEase,
  });
  const spotY = interpolate(frame, [2, 6, 12, 18, 24, 40], [26, 26, 68, 32, lockSpotY, 50], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: spotEase,
  });
  const spotOn = interpolate(frame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const poolBase = interpolate(frame, [16, 24, 40], [620, 420, 360], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.4, 0, 0.3, 1),
  });
  const poolPulse = interpolate(frame, [24, 28, 33], [0, 0.06, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const poolRx = poolBase * (1 + poolPulse);
  const poolRy = poolBase * 0.82 * (1 + poolPulse);
  const vignette = interpolate(frame, [16, 24, 40], [0.16, 0.32, 0.40], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // 4x 高清 Hero 卡交叉淡入
  const hiresIn = interpolate(frame, [24, 30], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Hero 卡动作弧：38–48f rise（过冲）→ 48–86f 悬停（sin bob）→ 86–102f reseat → 102–120f 真静止 18f
  const rise = interpolate(frame, [38, 48], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: POP_EASE,
  });
  const reseat = interpolate(frame, [86, 102], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: RESEAT_EASE,
  });
  const lift = rise * (1 - reseat);
  const bob = Math.sin(((frame - 48) / 40) * Math.PI * 2) * 4 * lift;
  const z = 110 * lift + bob;
  const landed = frame >= 102;
  const press = interpolate(frame, [99, 101, 102], [1, 0.997, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const shadow = `0 ${8 * lift}px ${10 + 12 * lift}px rgba(31,28,24,${0.18 * lift}), 0 ${46 * lift}px ${90 * lift}px rgba(31,28,24,${0.24 * lift})`;

  // 原位暖纸补丁与呼吸描边
  const slotVis = Math.min(1, rise * 2) * (1 - reseat);
  const landPulse = interpolate(frame, [99, 102, 106], [0, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const slotEdge = Math.min(1, 0.42 * (1 - reseat)) + landPulse * 0.58;

  // 轮廓光束两圈（只给主角一次：lap1 46–60f 快而亮；lap2 64–82f 慢而弱）
  const beam1Prog = interpolate(frame, [46, 60], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.linear,
  });
  const beam1On = frame >= 45 && frame <= 61;
  const beam2Prog = interpolate(frame, [64, 82], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.4, 0, 0.4, 1),
  });
  const beam2On = frame >= 63 && frame <= 83;
  const beamTrail = interpolate(frame, [82, 92], [0.35, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const bw = heroCss.w + 6;
  const bh = heroCss.h + 6;
  const beamColor = cfg.accentColor;

  // 同 3D 空间左侧悬空注记（48–92f）
  const noteVisible = frame >= 48 && frame <= 96;
  const noteIn = interpolate(frame, [48, 56], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.2, 0.75, 0.3, 1),
  });
  const noteOut = interpolate(frame, [86, 94], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const noteVis = noteIn * noteOut;
  const noteZ = 92 + Math.sin(((frame - 48) / 44) * Math.PI * 2) * 3;
  const noteHl = interpolate(frame, [56, 68], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.3, 0, 0.2, 1),
  });

  // 底部字幕（f12–f110）
  const capIn = interpolate(frame, [10, 20], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const capOut = interpolate(frame, [108, 118], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas }}>
      <AbsoluteFill style={{ opacity: macroIn }}>
        <PageCam
          src="textures/library-light.png"
          pageW={pageW}
          pageH={pageH}
          keys={camKeys}
          ease={PUSH_EASE}
          backgroundColor={EDITORIAL.canvas}
        >
          {/* 倾斜平面近边缘高光 */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 8,
              background: 'rgba(255, 255, 255, 0.85)',
              filter: 'blur(6px)',
              opacity: 0.6 * Math.min(1, lift + Math.max(0, (frame - 24) / 16)),
              pointerEvents: 'none',
            }}
          />

          <div style={{ transformStyle: 'preserve-3d' }}>
            {/* 原位暖纸补丁与强调色呼吸描边 */}
            {slotVis > 0.02 ? (
              <div
                style={{
                  position: 'absolute',
                  left: heroCss.x - 2,
                  top: heroCss.y - 2,
                  width: heroCss.w + 4,
                  height: heroCss.h + 4,
                  background: EDITORIAL.canvas,
                  borderRadius: RADIUS,
                  boxShadow: `inset 0 0 26px rgba(29, 79, 122, ${0.14 * slotEdge})`,
                  opacity: slotVis,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: RADIUS,
                    border: `1.5px solid ${beamColor}`,
                    opacity: slotEdge,
                    pointerEvents: 'none',
                  }}
                />
              </div>
            ) : null}

            {/* 悬浮 Hero 卡片 */}
            <div
              style={{
                position: 'absolute',
                left: heroCss.x,
                top: heroCss.y,
                width: heroCss.w,
                height: heroCss.h,
                transform: `translateZ(${z}px) scale(${press})`,
                transformOrigin: 'center center',
                transformStyle: 'preserve-3d',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: RADIUS,
                  overflow: 'hidden',
                  boxShadow: landed ? 'none' : shadow,
                }}
              >
                <Img
                  src={staticFile('textures/library-hero-card.png')}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    display: 'block',
                    opacity: 0.35 + 0.65 * hiresIn,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'linear-gradient(160deg, rgba(255,255,255,0.45), transparent 42%)',
                    opacity: lift,
                    pointerEvents: 'none',
                  }}
                />
              </div>

              {/* 1px 纸张亮边 */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: RADIUS,
                  boxShadow: `inset 0 0 0 1px rgba(255,255,255,${0.7 * lift})`,
                  pointerEvents: 'none',
                }}
              />

              {/* SVG rounded-rect 轮廓光束两圈（裁合卡片圆角轮廓） */}
              {(beam1On || beam2On) && lift > 0.35 ? (
                <svg
                  width={bw}
                  height={bh}
                  viewBox={`0 0 ${bw} ${bh}`}
                  style={{
                    position: 'absolute',
                    left: -3,
                    top: -3,
                    overflow: 'visible',
                    pointerEvents: 'none',
                    opacity: beam1On ? 1 : 0.62,
                    filter: `drop-shadow(0 0 6px ${beamColor}) drop-shadow(0 0 16px rgba(255,246,228,0.6))`,
                  }}
                >
                  <rect
                    x={2}
                    y={2}
                    width={bw - 4}
                    height={bh - 4}
                    rx={RADIUS}
                    fill="none"
                    stroke={beamColor}
                    strokeWidth={beam1On ? 5 : 3.5}
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="0.14 1"
                    strokeDashoffset={-(beam1On ? beam1Prog : beam2Prog)}
                  />
                  <rect
                    x={2}
                    y={2}
                    width={bw - 4}
                    height={bh - 4}
                    rx={RADIUS}
                    fill="none"
                    stroke={BEAM_CORE}
                    strokeWidth={beam1On ? 2.5 : 1.75}
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="0.14 1"
                    strokeDashoffset={-(beam1On ? beam1Prog : beam2Prog)}
                  />
                </svg>
              ) : null}

              {/* 光束残余呼吸环 */}
              {beamTrail > 0.01 ? (
                <div
                  style={{
                    position: 'absolute',
                    inset: -3,
                    borderRadius: RADIUS + 3,
                    border: `1.5px solid ${beamColor}`,
                    opacity: beamTrail,
                    pointerEvents: 'none',
                  }}
                />
              ) : null}
            </div>
          </div>

          {/* 同 3D 空间左侧悬空注记（C3：页面坐标系、同一透视、斜视大字 + 荧光笔 highlight） */}
          {noteVisible ? (
            <div style={{ transformStyle: 'preserve-3d', pointerEvents: 'none' }}>
              <div
                style={{
                  position: 'absolute',
                  left: Math.max(24, heroCss.x - 220),
                  top: heroCss.y + 64,
                  width: 210,
                  height: 70,
                  transform: 'translateZ(2px)',
                  background:
                    'radial-gradient(ellipse at 50% 50%, rgba(31,28,24,0.28), transparent 70%)',
                  filter: 'blur(12px)',
                  opacity: 0.55 * noteVis,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: Math.max(20, heroCss.x - 268),
                  top: heroCss.y + 4,
                  width: 266,
                  padding: '16px 22px',
                  borderRadius: 18,
                  background:
                    'radial-gradient(ellipse at 50% 50%, rgba(248, 245, 238, 0.94) 55%, rgba(248, 245, 238, 0.72) 82%, rgba(248, 245, 238, 0) 100%)',
                  transform: `translateZ(${noteZ}px) translateY(${(1 - noteIn) * 24}px)`,
                  opacity: noteVis,
                  filter: `blur(${(1 - noteIn) * 3}px)`,
                }}
              >
                <div
                  style={{
                    display: 'inline-block',
                    marginBottom: 8,
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: EDITORIAL.accentSoft,
                    border: `1px solid ${cfg.accentColor}`,
                    color: cfg.accentColor,
                    fontFamily: FONTS.mono,
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {cfg.badgeText}
                </div>
                <div
                  style={{
                    fontFamily: FONTS.serif,
                    fontSize: 28,
                    fontWeight: 700,
                    color: EDITORIAL.ink,
                    lineHeight: 1.2,
                  }}
                >
                  {cfg.noteLine1}
                </div>
                <div style={{ position: 'relative', display: 'inline-block', marginTop: 4 }}>
                  <div
                    style={{
                      position: 'absolute',
                      left: -4,
                      top: '14%',
                      bottom: '4%',
                      width: `calc(${noteHl} * (100% + 8px))`,
                      background: cfg.highlightColor,
                      borderRadius: 4,
                    }}
                  />
                  <div
                    style={{
                      position: 'relative',
                      fontFamily: FONTS.serif,
                      fontStyle: 'italic',
                      fontSize: 26,
                      fontWeight: 600,
                      color: EDITORIAL.ink,
                      lineHeight: 1.2,
                    }}
                  >
                    {cfg.noteLine2}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </PageCam>

        {/* 游走 / 锁定聚光灯与暗角 */}
        <AbsoluteFill
          style={{
            background: `radial-gradient(${poolRx}px ${poolRy}px at ${spotX}% ${spotY}%, rgba(255,246,228,0.34), rgba(255,244,220,0.08) 46%, rgba(42,36,28,${vignette * spotOn}) 100%)`,
            pointerEvents: 'none',
            opacity: spotOn,
          }}
        />
      </AbsoluteFill>

      {/* 底部高对比主叙事字幕（Q11：≥56px + scrim） */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 42,
          display: 'flex',
          justifyContent: 'center',
          opacity: capIn * capOut,
          transform: `translateY(${(1 - capIn) * 10}px)`,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 18,
            padding: '14px 34px',
            borderRadius: 999,
            backgroundColor: 'rgba(253, 251, 247, 0.92)',
            border: `1.5px solid ${EDITORIAL.line}`,
            boxShadow: '0 14px 36px rgba(15, 13, 10, 0.14)',
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: 3,
              background: cfg.accentColor,
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontFamily: FONTS.sans,
              fontSize: cfg.captionSize,
              fontWeight: 700,
              color: EDITORIAL.ink,
              letterSpacing: '0.03em',
            }}
          >
            {cfg.captionText}
          </span>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 32,
              fontWeight: 700,
              color: cfg.accentColor,
              paddingLeft: 16,
              borderLeft: `1.5px solid ${EDITORIAL.line}`,
            }}
          >
            {cfg.captionSubtext}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
