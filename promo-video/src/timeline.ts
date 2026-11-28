import type { CaptionMode } from './lib/Caption';
import type { FlashTint } from './lib/FlashCut';
import type { ThemeMode } from './theme';

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const BPM = 120;
export const FRAMES_PER_BEAT = 15; // 120 BPM @ 30fps = 0.5s/beat = 15 frames/beat
export const TOTAL_FRAMES = 1200; // 40.0s = 80 beats

/** 将拍号（beat）换算为绝对帧数 */
export const beatF = (beat: number): number => Math.round(beat * FRAMES_PER_BEAT);

export type ShotId =
  | 'S1_BrandIntro'
  | 'S2_LibraryHero'
  | 'S3_StudioLightsOff'
  | 'S4_ReadingSplit'
  | 'S5_WritingAI'
  | 'S6_VocabDeck'
  | 'S7_Mock710Orbit'
  | 'S8_CommandFlow'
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
  impactFrame?: number;
  impactLabel?: string;
}

/**
 * 全片 9 镜唯一时间轴事实源（0–1200f，120 BPM 严格卡拍）
 */
export const SHOTS: readonly ShotSpec[] = [
  {
    id: 'S1_BrandIntro',
    shortId: 'S1',
    title: '品牌序幕 · Vox & Ink 声墨启封',
    from: 0,
    to: 120,
    duration: 120,
    startBeat: 0,
    endBeat: 8,
    theme: 'editorial',
  },
  {
    id: 'S2_LibraryHero',
    shortId: 'S2',
    title: '真题题库 · 纸墨版式与一秒检索',
    from: 120,
    to: 240,
    duration: 120,
    startBeat: 8,
    endBeat: 16,
    theme: 'editorial',
  },
  {
    id: 'S3_StudioLightsOff',
    shortId: 'S3',
    title: '精听暗室 · 进卷关灯沉浸听写',
    from: 240,
    to: 390,
    duration: 150,
    startBeat: 16,
    endBeat: 26,
    theme: 'studio',
    impactFrame: 300,
    impactLabel: '冲击#1：进卷关灯',
  },
  {
    id: 'S4_ReadingSplit',
    shortId: 'S4',
    title: '双栏精读 · 段落证据即时高亮',
    from: 390,
    to: 510,
    duration: 120,
    startBeat: 26,
    endBeat: 34,
    theme: 'editorial',
  },
  {
    id: 'S5_WritingAI',
    shortId: 'S5',
    title: '作文批改 · 逐句墨迹审阅与润色',
    from: 510,
    to: 630,
    duration: 120,
    startBeat: 34,
    endBeat: 42,
    theme: 'editorial',
  },
  {
    id: 'S6_VocabDeck',
    shortId: 'S6',
    title: '生词记忆 · SM-2 词卡流与音标卡',
    from: 630,
    to: 750,
    duration: 120,
    startBeat: 42,
    endBeat: 50,
    theme: 'editorial',
  },
  {
    id: 'S7_Mock710Orbit',
    shortId: 'S7',
    title: '710 分全真模考 · 四维得分环绕',
    from: 750,
    to: 900,
    duration: 150,
    startBeat: 50,
    endBeat: 60,
    theme: 'studio',
    impactFrame: 810,
    impactLabel: '冲击#2：710分冲击',
  },
  {
    id: 'S8_CommandFlow',
    shortId: 'S8',
    title: '全局指令 · Cmd+K 跨题型一键直达',
    from: 900,
    to: 1020,
    duration: 120,
    startBeat: 60,
    endBeat: 68,
    theme: 'darkInk',
  },
  {
    id: 'S9_KeynoteFinale',
    shortId: 'S9',
    title: '发布会合影 · 六维能力全卷收束',
    from: 1020,
    to: 1200,
    duration: 180,
    startBeat: 68,
    endBeat: 80,
    theme: 'editorial',
    impactFrame: 1080,
    impactLabel: '冲击#3：发布会合影定格',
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

/** 底部叙事字幕（绝对帧号，与 9 镜节拍同步；S9 尾声定格前留白） */
export const CAPTIONS: readonly CaptionSpec[] = [
  {
    id: 'cap-s1',
    shotId: 'S1_BrandIntro',
    from: 24,
    duration: 84,
    text: '为四六级而生的纸墨桌面训练场',
    subtext: 'VOX & INK',
    mode: 'light',
  },
  {
    id: 'cap-s2',
    shotId: 'S2_LibraryHero',
    from: 132,
    duration: 96,
    text: '历年真题库 · 书页级阅读质感，毫秒级筛选定位',
    subtext: 'EXAM LIBRARY',
    mode: 'light',
  },
  {
    id: 'cap-s3',
    shotId: 'S3_StudioLightsOff',
    from: 252,
    duration: 126,
    text: '进卷即关灯 · 原声波形、逐句听写与盲听复盘',
    subtext: 'STUDIO MODE',
    mode: 'studio',
  },
  {
    id: 'cap-s4',
    shotId: 'S4_ReadingSplit',
    from: 402,
    duration: 96,
    text: '双栏真题精读 · 原文证据一键定位联动',
    subtext: 'SPLIT READING',
    mode: 'light',
  },
  {
    id: 'cap-s5',
    shotId: 'S5_WritingAI',
    from: 522,
    duration: 96,
    text: '写作与翻译审阅 · AI 逐句批改与墨迹批注',
    subtext: 'AI CRITIQUE',
    mode: 'light',
  },
  {
    id: 'cap-s6',
    shotId: 'S6_VocabDeck',
    from: 642,
    duration: 96,
    text: '真题上下文生词 · SM-2 间隔重复记忆流',
    subtext: 'SM-2 DECK',
    mode: 'light',
  },
  {
    id: 'cap-s7',
    shotId: 'S7_Mock710Orbit',
    from: 765,
    duration: 120,
    text: '710 分全真模考 · 听力 · 阅读 · 翻译 · 写作实时核算',
    subtext: '710 SCORE',
    mode: 'studio',
  },
  {
    id: 'cap-s8',
    shotId: 'S8_CommandFlow',
    from: 912,
    duration: 96,
    text: 'Cmd + K 全局指令面板 · 任意模块一触直达',
    subtext: 'COMMAND FLOW',
    mode: 'dark',
  },
];

export interface FlashCutSpec {
  from: number;
  duration: number;
  tint: FlashTint;
}

/** 关键转场闪烁点（前置 cut - 5f） */
export const FLASH_CUTS: readonly FlashCutSpec[] = [
  { from: 115, duration: 10, tint: 'warm' },
  { from: 295, duration: 12, tint: 'amber' },
  { from: 385, duration: 10, tint: 'warm' },
  { from: 505, duration: 10, tint: 'warm' },
  { from: 625, duration: 10, tint: 'warm' },
  { from: 745, duration: 12, tint: 'ink' },
  { from: 895, duration: 10, tint: 'cobalt' },
  { from: 1015, duration: 12, tint: 'warm' },
];
