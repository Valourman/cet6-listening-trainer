// origin: disney-animation-rule-skill implementation-patterns

/**
 * 基于无状态纯轨迹函数的速度采样器：在 frame±dt 处做中心差分，
 * 返回 vx, vy, speed 与 direction，用于驱动拉伸、残影或微震幅度。
 */
export const velocityAt = (
  posAt: (f: number) => { x: number; y: number },
  frame: number,
  dt = 0.5,
): { vx: number; vy: number; speed: number; direction: number } => {
  const before = posAt(frame - dt);
  const after = posAt(frame + dt);
  const vx = (after.x - before.x) / (2 * dt);
  const vy = (after.y - before.y) / (2 * dt);
  return { vx, vy, speed: Math.hypot(vx, vy), direction: Math.atan2(vy, vx) };
};

/**
 * 纯函数跟驰延迟：把同一状态函数采样在 frame - delayFrames，用于构建影子/层叠拖尾。
 */
export const lagged = <T>(
  stateAt: (f: number) => T,
  frame: number,
  delayFrames: number,
): T => stateAt(frame - delayFrames);

/**
 * 闭式欠阻尼振荡，用于撞击回弹/停靠余震（t 为撞击后帧数）。
 */
export const dampedSettle = (t: number, freq: number, damping: number): number =>
  t <= 0 ? 0 : Math.exp(-damping * t) * Math.sin(2 * Math.PI * freq * t);
