import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
} from 'remotion';
import { PageCam } from '../lib/PageCam';
import { dampedSettle } from '../lib/helpers/motion';
import { EDITORIAL, FONTS } from '../theme';

// 精确对齐 layout.json 中 elements["library-hero-card"].css
const HERO_SLOT = {
  x: 256,
  y: 314,
  w: 274,
  h: 193,
} as const;

/**
 * S2: 真题题库 · 纸墨版式与一秒检索（local 0–120f）
 * Editorial 亮场，Hero 单卡沿 3D 弧线弹起悬浮 + 裁进圆角的斜向扫光 + 干脆归位，
 * 同 3D 空间叠加纸墨大字注记与荧光笔 highlight。
 */
export const S2_LibraryHero: React.FC = () => {
  const frame = useCurrentFrame();

  // Hero 单卡弹起 (f18–45)、悬浮微呼 (f45–82)、干脆归位 (f82–102)
  const liftUp = interpolate(frame, [18, 45], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const returnBack = interpolate(frame, [82, 102], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.32, 0, 0.15, 1),
  });
  const hoverAmount = liftUp * (1 - returnBack);

  // 归位后微弱阻尼回弹 (f102–114)
  const settleImpact =
    frame >= 102 ? dampedSettle(frame - 102, 0.14, 0.35) * 0.018 : 0;

  // 仅此一张 Hero 卡的斜向扫光（f48–68，裁进圆角内）
  const sheenProgress = interpolate(frame, [48, 68], [-0.45, 1.45], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.25, 0.1, 0.25, 1),
  });
  const sheenVisible = frame >= 48 && frame <= 68;

  // 3D 弧线坐标与姿态
  const arcLiftY = Math.sin(hoverAmount * Math.PI) * -14 + hoverAmount * -22;
  const arcLiftX = hoverAmount * 14;
  const cardScale = 1 + hoverAmount * 0.18 + settleImpact;
  const cardRotY = hoverAmount * 7.5;
  const cardRotX = hoverAmount * -5.2;
  const cardRotZ = hoverAmount * -1.4;
  const shadowAlpha = 0.08 + hoverAmount * 0.26;
  const shadowBlur = 8 + hoverAmount * 34;
  const shadowY = 4 + hoverAmount * 28;

  // 同 3D 空间大字注记（f24–50 展露，f86–104 柔和收束）
  const noteIn = interpolate(frame, [22, 46], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });
  const noteOut = interpolate(frame, [86, 104], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const noteOpacity = noteIn * noteOut;
  const highlightSweep = interpolate(frame, [32, 54], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  // 底部主字幕淡入淡出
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
        src="textures/library-light.png"
        pageW={1440}
        pageH={900}
        backgroundColor={EDITORIAL.canvas}
        keys={[
          { frame: 0, cx: 680, cy: 430, zoom: 1.33, rotX: 2.5, rotY: -3.5, persp: 1650 },
          { frame: 22, cx: 550, cy: 410, zoom: 1.56, rotX: 4.5, rotY: -6.5, persp: 1500 },
          { frame: 78, cx: 565, cy: 412, zoom: 1.52, rotX: 4.0, rotY: -5.5, persp: 1520 },
          { frame: 102, cx: 680, cy: 432, zoom: 1.35, rotX: 0, rotY: 0, persp: 1650 },
          { frame: 120, cx: 680, cy: 432, zoom: 1.35, rotX: 0, rotY: 0, persp: 1650 },
        ]}
      >
        {/* Hero 卡原槽位微凹纸槽底色（弹起时显露立体槽位） */}
        <div
          style={{
            position: 'absolute',
            left: HERO_SLOT.x,
            top: HERO_SLOT.y,
            width: HERO_SLOT.w,
            height: HERO_SLOT.h,
            borderRadius: 12,
            backgroundColor: '#E8E2D5',
            boxShadow: 'inset 0 2px 8px rgba(31, 28, 24, 0.14)',
            opacity: hoverAmount,
          }}
        />

        {/* Hero 单卡：3D 弧线弹起悬浮 + 唯一一次圆角裁切扫光 + 干脆归位 */}
        <div
          style={{
            position: 'absolute',
            left: HERO_SLOT.x,
            top: HERO_SLOT.y,
            width: HERO_SLOT.w,
            height: HERO_SLOT.h,
            borderRadius: 12,
            overflow: 'hidden',
            transform: `translate3d(${arcLiftX}px, ${arcLiftY}px, ${hoverAmount * 52}px) scale(${cardScale}) rotateY(${cardRotY}deg) rotateX(${cardRotX}deg) rotateZ(${cardRotZ}deg)`,
            transformOrigin: 'center center',
            boxShadow: `0 ${shadowY}px ${shadowBlur}px rgba(29, 44, 66, ${shadowAlpha}), 0 0 0 1px rgba(29, 79, 122, ${0.18 * hoverAmount})`,
          }}
        >
          <Img
            src={staticFile('textures/library-hero-card.png')}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
              objectFit: 'cover',
            }}
          />

          {/* 裁进圆角内的斜向扫光（f48–68，仅此一卡） */}
          {sheenVisible ? (
            <div
              style={{
                position: 'absolute',
                inset: -30,
                pointerEvents: 'none',
                transform: `translateX(${(sheenProgress - 0.5) * 340}px) rotate(26deg)`,
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.08) 32%, rgba(255,253,245,0.68) 50%, rgba(255,255,255,0.08) 68%, transparent 100%)',
                width: 110,
              }}
            />
          ) : null}
        </div>

        {/* 活在同一 3D 空间的纸墨大字注记（右上方区域） */}
        <div
          style={{
            position: 'absolute',
            left: 595,
            top: 256,
            padding: '18px 26px',
            borderRadius: 14,
            backgroundColor: 'rgba(253, 251, 247, 0.94)',
            border: `1px solid ${EDITORIAL.line}`,
            boxShadow: '0 18px 42px rgba(31, 28, 24, 0.14)',
            opacity: noteOpacity,
            transform: `translate3d(0, ${(1 - noteIn) * 16}px, 34px)`,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              fontFamily: FONTS.mono,
              fontSize: 12,
              letterSpacing: '0.16em',
              color: EDITORIAL.accent,
              marginBottom: 6,
            }}
          >
            ARCHIVE INDEX · 2016–2026
          </div>
          <div
            style={{
              position: 'relative',
              display: 'inline-block',
              fontFamily: FONTS.serif,
              fontSize: 34,
              fontWeight: 600,
              color: EDITORIAL.ink,
              lineHeight: 1.2,
            }}
          >
            <span
              style={{
                position: 'absolute',
                left: -4,
                bottom: 2,
                height: 12,
                width: `${highlightSweep}%`,
                backgroundColor: 'rgba(245, 158, 11, 0.34)',
                borderRadius: 3,
                zIndex: 0,
              }}
            />
            <span style={{ position: 'relative', zIndex: 1 }}>
              86 套真题 · 2,150 题
            </span>
          </div>
          <div
            style={{
              marginTop: 6,
              fontFamily: FONTS.sans,
              fontSize: 14,
              color: EDITORIAL.ink2,
              letterSpacing: '0.02em',
            }}
          >
            CET-4 / CET-6 逐年编目 · 开卷即练
          </div>
        </div>
      </PageCam>

      {/* 底部高对比渐变 Scrim + 大字主/副字幕 */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 280,
          background:
            'linear-gradient(to top, rgba(248, 245, 238, 0.98) 0%, rgba(248, 245, 238, 0.90) 54%, rgba(248, 245, 238, 0) 100%)',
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
          纸墨版式，86 套真题一眼即达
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
          2,150 道历年真题精校
        </div>
      </div>
    </AbsoluteFill>
  );
};
