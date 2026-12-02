// origin: template/src/aifl/live/PageCam.tsx（适配 Vox & Ink 宣传片）
import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, Easing } from 'remotion';
import { useFrame30 } from '../timeline';

export type CamKey = {
  frame: number;
  cx: number;
  cy: number;
  zoom: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  persp?: number;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 兼容相对 staticFile 路径（如 'textures/foo.png'）与已解析 URL（'/'、'http'、'data:' 等） */
const resolveTextureSrc = (src: string): string => {
  if (/^(https?:|data:|blob:|\/)/.test(src)) {
    return src;
  }
  return staticFile(src.replace(/^\.\//, ''));
};

/**
 * 2.5D 摄像机：基于 2x 高清截图纹理进行亚像素级推拉摇移与 3D 透视倾斜。
 * 3D 模式下使用 CSS `zoom` 扩大布局盒本身（抗模糊机制），避免 Chromium GPU 放大导致文字发糊。
 */
export const PageCam: React.FC<{
  src: string;
  pageW?: number;
  pageH: number;
  keys: CamKey[];
  children?: React.ReactNode;
  blur?: number;
  saturate?: number;
  backgroundColor?: string;
  ease?: (t: number) => number;
  dof?: { focusY: number; strength: number };
  frame?: number;
}> = ({
  src,
  pageW = 1920,
  pageH,
  keys,
  children,
  blur = 0,
  saturate = 1,
  backgroundColor = '#F8F5EE',
  ease = Easing.bezier(0.33, 0, 0.15, 1),
  dof,
  frame: frameProp,
}) => {
  const ownFrame = useFrame30();
  const frame = frameProp ?? ownFrame;

  let a = keys[0];
  let b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (frame >= keys[i].frame && frame <= keys[i + 1].frame) {
      a = keys[i];
      b = keys[i + 1];
      break;
    }
  }
  if (frame < keys[0].frame) {
    a = keys[0];
    b = keys[0];
  } else if (frame > keys[keys.length - 1].frame) {
    a = keys[keys.length - 1];
    b = keys[keys.length - 1];
  }

  const t =
    a.frame === b.frame
      ? 1
      : interpolate(frame, [a.frame, b.frame], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: ease,
        });

  const cx = lerp(a.cx, b.cx, t);
  const cy = lerp(a.cy, b.cy, t);
  const zoom = lerp(a.zoom, b.zoom, t);

  const filters: string[] = [];
  if (blur > 0) filters.push(`blur(${blur}px)`);
  if (saturate !== 1) filters.push(`saturate(${saturate})`);
  const resolvedSrc = resolveTextureSrc(src);

  const has3D = keys.some(
    (k) =>
      k.rotX !== undefined ||
      k.rotY !== undefined ||
      k.rotZ !== undefined ||
      k.persp !== undefined,
  );

  if (!has3D) {
    return (
      <AbsoluteFill style={{ overflow: 'hidden', backgroundColor }}>
        <div
          style={{
            position: 'absolute',
            width: pageW,
            height: pageH,
            transform: `translate(${960 - cx * zoom}px, ${540 - cy * zoom}px) scale(${zoom})`,
            transformOrigin: '0 0',
            filter: filters.length ? filters.join(' ') : undefined,
          }}
        >
          <Img
            src={resolvedSrc}
            style={{ position: 'absolute', width: pageW, height: pageH, display: 'block' }}
          />
          {children}
        </div>
      </AbsoluteFill>
    );
  }

  const rotX = lerp(a.rotX ?? 0, b.rotX ?? 0, t);
  const rotY = lerp(a.rotY ?? 0, b.rotY ?? 0, t);
  const rotZ = lerp(a.rotZ ?? 0, b.rotZ ?? 0, t);
  const persp = lerp(a.persp ?? 1400, b.persp ?? 1400, t);

  return (
    <AbsoluteFill style={{ overflow: 'hidden', backgroundColor }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          perspective: `${persp * zoom}px`,
          perspectiveOrigin: '960px 540px',
        }}
      >
        <div
          style={{
            position: 'absolute',
            width: pageW,
            height: pageH,
            zoom,
            transform: `translate(${960 / zoom - cx}px, ${540 / zoom - cy}px) rotateY(${rotY}deg) rotateX(${rotX}deg) rotateZ(${rotZ}deg)`,
            transformOrigin: `${cx}px ${cy}px`,
            transformStyle: 'preserve-3d',
            filter: filters.length ? filters.join(' ') : undefined,
          }}
        >
          <Img
            src={resolvedSrc}
            style={{ position: 'absolute', width: pageW, height: pageH, display: 'block' }}
          />
          {children}
        </div>
      </div>

      {dof ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: Math.max(0, dof.focusY),
            backdropFilter: `blur(${dof.strength}px)`,
            WebkitBackdropFilter: `blur(${dof.strength}px)`,
            maskImage:
              'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 45%, rgba(0,0,0,0) 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 45%, rgba(0,0,0,0) 100%)',
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
