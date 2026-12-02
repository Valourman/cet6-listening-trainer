import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { CaptionMode } from './lib/Caption';
import type { FlashTint } from './lib/FlashCut';
import type { ThemeMode } from './theme';

export const FPS = 60;
export const BASE_FPS = 30;
export const FPS_SCALE = FPS / BASE_FPS; // 2
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const BPM = 120;
export const FRAMES_PER_BEAT = 30; // 120.00 BPM @ 60fps = 0.5s/beat = 30 frames/beat
export const TOTAL_FRAMES = 2400; // 40.0s = 80 beats

/** 将拍号（beat）换算为绝对帧数（@ 60fps） */
export const beatF = (beat: number): number => Math.round(beat * FRAMES_PER_BEAT);

/** 将 30fps 基准帧数换算为当前工程帧率（60fps）帧数 */
export const f30 = (framesAt30: number): number => Math.round(framesAt30 * FPS_SCALE);

/**
 * 连续浮点 30fps 逻辑帧 Hook：
 * 在 60fps 合成下每帧步进 0.5，实现真 60fps 丝滑插值同时保持所有 30fps 镜头常量节奏不变。
 */
export const useFrame30 = (): number => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (frame * BASE_FPS) / fps;
};

export type ShotId =
  | 'S1_PainHook'
  | 'S2_LibraryHero'
  | 'S3_StudioDrop1'
  | 'S4_ReadingSplit'
  | 'S5_WritingAI'
  | 'S6_VocabFlip'
  | 'S7_Mock710Drop2'
  | 'S8_CommandBrush'
  | 'S9_KeynoteFinale';

export interface ShotSpec {
  id: ShotId;
  shortId: 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7' | 'S8' | 'S9';
  title: string;
  from: number;
  to: number;
  duration: number;
  startBeat: number;
  endBeat: number;
  theme: ThemeMode;
  owner: 'scenes-a' | 'scenes-b';
  qaFrames: readonly [number, number];
  impactFrame?: number;
  impactLabel?: string;
}

/**
 * 全片 9 镜唯一时间轴事实源（0–1200f，120.00 BPM 严格卡拍）
 * 严格对齐 promo-video/docs/design-spec.md 与 @audio beat_data.json
 */
export const SHOTS: readonly ShotSpec[] = [
  {
    id: 'S1_PainHook',
    shortId: 'S1',
    title: '黄金3秒痛点钩子 · 撕裂反转',
    from: beatF(0),
    to: beatF(8),
    duration: beatF(8) - beatF(0),
    startBeat: 0,
    endBeat: 8,
    theme: 'darkInk',
    owner: 'scenes-a',
    qaFrames: [f30(22), f30(105)],
  },
  {
    id: 'S2_LibraryHero',
    shortId: 'S2',
    title: '86套历年真题库 · 纸墨单卡聚光',
    from: beatF(8),
    to: beatF(16),
    duration: beatF(16) - beatF(8),
    startBeat: 8,
    endBeat: 16,
    theme: 'editorial',
    owner: 'scenes-a',
    qaFrames: [f30(175), f30(228)],
  },
  {
    id: 'S3_StudioDrop1',
    shortId: 'S3',
    title: 'Drop #1 进卷关灯 · 琥珀暗室声波',
    from: beatF(16),
    to: beatF(28),
    duration: beatF(28) - beatF(16),
    startBeat: 16,
    endBeat: 28,
    theme: 'studio',
    owner: 'scenes-a',
    qaFrames: [f30(302), f30(365)],
    impactFrame: beatF(20),
    impactLabel: 'Slam #1：进卷关灯 Drop #1 (B20/f600)',
  },
  {
    id: 'S4_ReadingSplit',
    shortId: 'S4',
    title: '79套双栏精读 · 左文右题证据发牌',
    from: beatF(28),
    to: beatF(37),
    duration: beatF(37) - beatF(28),
    startBeat: 28,
    endBeat: 37,
    theme: 'editorial',
    owner: 'scenes-a',
    qaFrames: [f30(495), f30(540)],
  },
  {
    id: 'S5_WritingAI',
    shortId: 'S5',
    title: '140套写译 · 扫码传图与AI流式批改',
    from: beatF(37),
    to: beatF(46),
    duration: beatF(46) - beatF(37),
    startBeat: 37,
    endBeat: 46,
    theme: 'editorial',
    owner: 'scenes-b',
    qaFrames: [f30(610), f30(675)],
  },
  {
    id: 'S6_VocabFlip',
    shortId: 'S6',
    title: '3.79万离线词典 · SM-2 3D翻卡',
    from: beatF(46),
    to: beatF(54),
    duration: beatF(54) - beatF(46),
    startBeat: 46,
    endBeat: 54,
    theme: 'editorial',
    owner: 'scenes-b',
    qaFrames: [f30(728), f30(790)],
  },
  {
    id: 'S7_Mock710Drop2',
    shortId: 'S7',
    title: 'Drop #2 710分全真模考与四维雷达',
    from: beatF(54),
    to: beatF(61),
    duration: beatF(61) - beatF(54),
    startBeat: 54,
    endBeat: 61,
    theme: 'studio',
    owner: 'scenes-b',
    qaFrames: [f30(848), f30(895)],
    impactFrame: beatF(54),
    impactLabel: 'Slam #2：710分全真模考 Drop #2 (B54/f1620)',
  },
  {
    id: 'S8_CommandBrush',
    shortId: 'S8',
    title: '全局效率 · Ctrl+K 面板与 Alt+P 画笔',
    from: beatF(61),
    to: beatF(68),
    duration: beatF(68) - beatF(61),
    startBeat: 61,
    endBeat: 68,
    theme: 'darkInk',
    owner: 'scenes-b',
    qaFrames: [f30(950), f30(1000)],
  },
  {
    id: 'S9_KeynoteFinale',
    shortId: 'S9',
    title: '发布会合影 & ≥1.5s 品牌呼吸定格',
    from: beatF(68),
    to: beatF(80),
    duration: beatF(80) - beatF(68),
    startBeat: 68,
    endBeat: 80,
    theme: 'editorial',
    owner: 'scenes-b',
    qaFrames: [f30(1072), f30(1150)],
    impactFrame: beatF(72),
    impactLabel: 'Slam #3：终极品牌定格 Finale (B72/f2160)',
  },
] as const;

export const SHOT_BY_ID: Record<ShotId, ShotSpec> = SHOTS.reduce(
  (acc, shot) => {
    acc[shot.id] = shot;
    return acc;
  },
  {} as Record<ShotId, ShotSpec>,
);

export const getShotById = (id: ShotId): ShotSpec => SHOT_BY_ID[id];

export const getShotAtFrame = (frame: number): ShotSpec => {
  const found = SHOTS.find((s) => frame >= s.from && frame < s.to);
  return found ?? SHOTS[SHOTS.length - 1];
};

export const toLocalFrame = (id: ShotId, absFrame: number): number =>
  absFrame - SHOT_BY_ID[id].from;

export interface CaptionSpec {
  id: string;
  shotId: ShotId;
  from: number;
  duration: number;
  text: string;
  subtext?: string;
  mode: CaptionMode;
}

/** 底部叙事字幕表（从 SHOTS 派生，S9 尾声定格留白） */
export const CAPTIONS: readonly CaptionSpec[] = [
  {
    id: 'cap-s1',
    shotId: 'S1_PainHook',
    from: beatF(0) + f30(75),
    duration: f30(42),
    text: '纯本地 · 零广告 · 全开源',
    subtext: 'VOX & INK v0.2.0',
    mode: 'light',
  },
  {
    id: 'cap-s2',
    shotId: 'S2_LibraryHero',
    from: beatF(8) + f30(12),
    duration: f30(96),
    text: '86 套四六级真题 · 纸墨版式一触即达',
    subtext: 'EXAM LIBRARY',
    mode: 'light',
  },
  {
    id: 'cap-s3',
    shotId: 'S3_StudioDrop1',
    from: beatF(16) + f30(66),
    duration: f30(102),
    text: '进卷即关灯 · 实时声纹与逐句盲听复盘',
    subtext: 'STUDIO DROP #1',
    mode: 'studio',
  },
  {
    id: 'cap-s4',
    shotId: 'S4_ReadingSplit',
    from: beatF(28) + f30(12),
    duration: f30(110),
    text: '79 套双栏精读 · 原文证据一键高亮联动',
    subtext: 'SPLIT READING',
    mode: 'light',
  },
  {
    id: 'cap-s5',
    shotId: 'S5_WritingAI',
    from: beatF(37) + f30(12),
    duration: f30(110),
    text: '140 套写译 · 手机扫码传图 AI 逐句批改',
    subtext: 'AI CRITIQUE',
    mode: 'light',
  },
  {
    id: 'cap-s6',
    shotId: 'S6_VocabFlip',
    from: beatF(46) + f30(10),
    duration: f30(98),
    text: '3.79 万离线词典 · SM-2 间隔重复记忆流',
    subtext: 'OFFLINE SM-2',
    mode: 'light',
  },
  {
    id: 'cap-s7',
    shotId: 'S7_Mock710Drop2',
    from: beatF(54) + f30(10),
    duration: f30(85),
    text: '710 分全真模考 · 听读写译四维能力雷达',
    subtext: '710 MOCK EXAM',
    mode: 'studio',
  },
  {
    id: 'cap-s8',
    shotId: 'S8_CommandBrush',
    from: beatF(61) + f30(10),
    duration: f30(85),
    text: 'Ctrl+K 全局指令面板 · Alt+P 真题荧光画笔',
    subtext: 'COMMAND & BRUSH',
    mode: 'dark',
  },
];

export interface FlashCutSpec {
  from: number;
  duration: number;
  tint: FlashTint;
}

/** 关键转场闪烁点（前置 cut - f30(5)；S1 撕裂切入 S2 用暖纸闪切，S3 原生斜扫关灯不叠加） */
export const FLASH_CUTS: readonly FlashCutSpec[] = [
  { from: beatF(8) - f30(5), duration: f30(10), tint: 'warm' },
  { from: beatF(28) - f30(5), duration: f30(10), tint: 'warm' },
  { from: beatF(37) - f30(5), duration: f30(10), tint: 'warm' },
  { from: beatF(46) - f30(5), duration: f30(10), tint: 'warm' },
  { from: beatF(54) - f30(5), duration: f30(12), tint: 'amber' },
  { from: beatF(61) - f30(5), duration: f30(10), tint: 'cobalt' },
  { from: beatF(68) - f30(5), duration: f30(12), tint: 'warm' },
];
