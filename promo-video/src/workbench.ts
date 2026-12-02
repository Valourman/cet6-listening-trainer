import { BGM_ASSET, SFX_DURATION_FRAMES, SFX_EVENTS, calcAlignedFrom } from './audio/sfxTimeline';
import { FlashCut } from './lib/FlashCut';
import { S1_DEFAULTS, S1_PainHook } from './scenes/S1_PainHook';
import { S2_DEFAULTS, S2_LibraryHero } from './scenes/S2_LibraryHero';
import { S3_DEFAULTS, S3_StudioDrop1 } from './scenes/S3_StudioDrop1';
import { S4_DEFAULTS, S4_ReadingSplit } from './scenes/S4_ReadingSplit';
import { S5_DEFAULTS, S5_WritingAI } from './scenes/S5_WritingAI';
import { S6_DEFAULTS, S6_VocabFlip } from './scenes/S6_VocabFlip';
import { S7_DEFAULTS, S7_Mock710Drop2 } from './scenes/S7_Mock710Drop2';
import { S8_CommandBrush, S8_DEFAULTS } from './scenes/S8_CommandBrush';
import { S9_DEFAULTS, S9_KeynoteFinale } from './scenes/S9_KeynoteFinale';
import { EDITORIAL } from './theme';
import {
  FLASH_CUTS,
  FPS,
  HEIGHT,
  SHOT_BY_ID,
  TOTAL_FRAMES,
  WIDTH,
} from './timeline';
import { VoxInkPromo } from './VoxInkPromo';

/**
 * 动效工作台接入清单（对齐 video-shotcraft/references/workbench.md §2）
 * 时间线与音频表全部同源 import 自 timeline.ts / sfxTimeline.ts
 */
export const WORKBENCH = {
  name: '声墨四六级 · Vox & Ink v0.2.0 Promo',
  fps: FPS,
  width: WIDTH,
  height: HEIGHT,
  total: TOTAL_FRAMES,
  background: EDITORIAL.canvas,
  shots: [
    {
      id: SHOT_BY_ID.S1_PainHook.id,
      label: SHOT_BY_ID.S1_PainHook.title,
      from: SHOT_BY_ID.S1_PainHook.from,
      duration: SHOT_BY_ID.S1_PainHook.duration,
      component: S1_PainHook,
      props: { ...S1_DEFAULTS, duration: SHOT_BY_ID.S1_PainHook.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'pain1', label: '痛点卡 1', default: S1_DEFAULTS.pain1 },
        { type: 'text', key: 'pain2', label: '痛点卡 2', default: S1_DEFAULTS.pain2 },
        { type: 'text', key: 'pain3', label: '痛点卡 3', default: S1_DEFAULTS.pain3 },
        { type: 'text', key: 'revealTitle', label: '反转主标', default: S1_DEFAULTS.revealTitle },
        { type: 'text', key: 'revealSub', label: '反转副标', default: S1_DEFAULTS.revealSub },
        { type: 'color', key: 'accentColor', label: '强调色', default: S1_DEFAULTS.accentColor },
      ],
    },
    {
      id: SHOT_BY_ID.S2_LibraryHero.id,
      label: SHOT_BY_ID.S2_LibraryHero.title,
      from: SHOT_BY_ID.S2_LibraryHero.from,
      duration: SHOT_BY_ID.S2_LibraryHero.duration,
      component: S2_LibraryHero,
      props: { ...S2_DEFAULTS, duration: SHOT_BY_ID.S2_LibraryHero.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'badgeText', label: '角标文案', default: S2_DEFAULTS.badgeText },
        { type: 'text', key: 'noteLine1', label: '3D注记第1行', default: S2_DEFAULTS.noteLine1 },
        { type: 'text', key: 'noteLine2', label: '3D注记第2行', default: S2_DEFAULTS.noteLine2 },
        { type: 'text', key: 'captionText', label: '底部字幕', default: S2_DEFAULTS.captionText },
        { type: 'color', key: 'accentColor', label: '强调色', default: S2_DEFAULTS.accentColor },
      ],
    },
    {
      id: SHOT_BY_ID.S3_StudioDrop1.id,
      label: SHOT_BY_ID.S3_StudioDrop1.title,
      from: SHOT_BY_ID.S3_StudioDrop1.from,
      duration: SHOT_BY_ID.S3_StudioDrop1.duration,
      component: S3_StudioDrop1,
      props: { ...S3_DEFAULTS, duration: SHOT_BY_ID.S3_StudioDrop1.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'lightLabel', label: '亮场提示', default: S3_DEFAULTS.lightLabel },
        { type: 'text', key: 'studioTitle', label: '暗场标题', default: S3_DEFAULTS.studioTitle },
        { type: 'text', key: 'captionText', label: '底部字幕', default: S3_DEFAULTS.captionText },
        { type: 'color', key: 'amberColor', label: '琥珀强调色', default: S3_DEFAULTS.amberColor },
      ],
    },
    {
      id: SHOT_BY_ID.S4_ReadingSplit.id,
      label: SHOT_BY_ID.S4_ReadingSplit.title,
      from: SHOT_BY_ID.S4_ReadingSplit.from,
      duration: SHOT_BY_ID.S4_ReadingSplit.duration,
      component: S4_ReadingSplit,
      props: { ...S4_DEFAULTS, duration: SHOT_BY_ID.S4_ReadingSplit.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'pill1', label: '药丸 1', default: S4_DEFAULTS.pill1 },
        { type: 'text', key: 'pill2', label: '药丸 2', default: S4_DEFAULTS.pill2 },
        { type: 'text', key: 'pill3', label: '药丸 3', default: S4_DEFAULTS.pill3 },
        { type: 'text', key: 'captionText', label: '底部字幕', default: S4_DEFAULTS.captionText },
        { type: 'color', key: 'accentColor', label: '强调色', default: S4_DEFAULTS.accentColor },
      ],
    },
    {
      id: SHOT_BY_ID.S5_WritingAI.id,
      label: SHOT_BY_ID.S5_WritingAI.title,
      from: SHOT_BY_ID.S5_WritingAI.from,
      duration: SHOT_BY_ID.S5_WritingAI.duration,
      component: S5_WritingAI,
      props: { ...S5_DEFAULTS, duration: SHOT_BY_ID.S5_WritingAI.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'summaryText', label: '总评摘要', default: S5_DEFAULTS.summaryText },
        { type: 'text', key: 'row1', label: '证据行 1', default: S5_DEFAULTS.row1 },
        { type: 'text', key: 'row2', label: '证据行 2', default: S5_DEFAULTS.row2 },
        { type: 'text', key: 'row3', label: '证据行 3', default: S5_DEFAULTS.row3 },
        { type: 'text', key: 'row4', label: '证据行 4', default: S5_DEFAULTS.row4 },
        { type: 'text', key: 'captionText', label: '底部字幕', default: S5_DEFAULTS.captionText },
      ],
    },
    {
      id: SHOT_BY_ID.S6_VocabFlip.id,
      label: SHOT_BY_ID.S6_VocabFlip.title,
      from: SHOT_BY_ID.S6_VocabFlip.from,
      duration: SHOT_BY_ID.S6_VocabFlip.duration,
      component: S6_VocabFlip,
      props: { ...S6_DEFAULTS, duration: SHOT_BY_ID.S6_VocabFlip.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'stat1Value', label: '指标 1 数值', default: S6_DEFAULTS.stat1Value },
        { type: 'text', key: 'stat1Label', label: '指标 1 标签', default: S6_DEFAULTS.stat1Label },
        { type: 'text', key: 'stat2Value', label: '指标 2 数值', default: S6_DEFAULTS.stat2Value },
        { type: 'text', key: 'stat2Label', label: '指标 2 标签', default: S6_DEFAULTS.stat2Label },
        { type: 'text', key: 'stat3Value', label: '指标 3 数值', default: S6_DEFAULTS.stat3Value },
        { type: 'text', key: 'stat3Label', label: '指标 3 标签', default: S6_DEFAULTS.stat3Label },
        { type: 'text', key: 'captionText', label: '底部字幕', default: S6_DEFAULTS.captionText },
      ],
    },
    {
      id: SHOT_BY_ID.S7_Mock710Drop2.id,
      label: SHOT_BY_ID.S7_Mock710Drop2.title,
      from: SHOT_BY_ID.S7_Mock710Drop2.from,
      duration: SHOT_BY_ID.S7_Mock710Drop2.duration,
      component: S7_Mock710Drop2,
      props: { ...S7_DEFAULTS, duration: SHOT_BY_ID.S7_Mock710Drop2.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'scoreValue', label: '模考总分', default: S7_DEFAULTS.scoreValue },
        { type: 'text', key: 'scoreSub', label: '副标题', default: S7_DEFAULTS.scoreSub },
        { type: 'text', key: 'captionText', label: '底部字幕', default: S7_DEFAULTS.captionText },
        { type: 'color', key: 'amberColor', label: '琥珀强调色', default: S7_DEFAULTS.amberColor },
      ],
    },
    {
      id: SHOT_BY_ID.S8_CommandBrush.id,
      label: SHOT_BY_ID.S8_CommandBrush.title,
      from: SHOT_BY_ID.S8_CommandBrush.from,
      duration: SHOT_BY_ID.S8_CommandBrush.duration,
      component: S8_CommandBrush,
      props: { ...S8_DEFAULTS, duration: SHOT_BY_ID.S8_CommandBrush.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'queryText', label: '检索关键词', default: S8_DEFAULTS.queryText },
        { type: 'text', key: 'shortcut1', label: '快捷键 1', default: S8_DEFAULTS.shortcut1 },
        { type: 'text', key: 'shortcut2', label: '快捷键 2', default: S8_DEFAULTS.shortcut2 },
        { type: 'text', key: 'captionText', label: '底部字幕', default: S8_DEFAULTS.captionText },
      ],
    },
    {
      id: SHOT_BY_ID.S9_KeynoteFinale.id,
      label: SHOT_BY_ID.S9_KeynoteFinale.title,
      from: SHOT_BY_ID.S9_KeynoteFinale.from,
      duration: SHOT_BY_ID.S9_KeynoteFinale.duration,
      component: S9_KeynoteFinale,
      props: { ...S9_DEFAULTS, duration: SHOT_BY_ID.S9_KeynoteFinale.duration },
      durationProp: 'duration',
      schema: [
        { type: 'text', key: 'brandTitle', label: '中文主字标', default: S9_DEFAULTS.brandTitle },
        { type: 'text', key: 'brandEn', label: '英文主字标', default: S9_DEFAULTS.brandEn },
        { type: 'text', key: 'tagline', label: '品牌定位语', default: S9_DEFAULTS.tagline },
        { type: 'text', key: 'ctaUrl', label: '开源地址', default: S9_DEFAULTS.ctaUrl },
      ],
    },
  ],
  transitions: FLASH_CUTS.map((fc, idx) => ({
    id: `flash-${idx}-${fc.from}`,
    label: `转场光晕 (${fc.tint})`,
    from: fc.from,
    duration: fc.duration,
    component: FlashCut,
    props: { duration: fc.duration, tint: fc.tint, peakOpacity: 0.38 },
    durationProp: 'duration',
    cardId: 'flash-cut',
    cardName: '瞬态转场光晕',
  })),
  captions: [],
  overlays: [],
  sfx: SFX_EVENTS.map((ev) => ({
    from: Math.max(0, calcAlignedFrom(ev.targetFrame, ev.src)),
    duration: SFX_DURATION_FRAMES[ev.src] ?? 60,
    src: `audio/sfx/${ev.src}`,
    volume: ev.volume,
  })),
  bgm: [{ from: 0, duration: TOTAL_FRAMES, src: BGM_ASSET, volume: 0.36 }],
  order: ['transitions', 'captions', 'overlays'],
  original: VoxInkPromo,
};
