import { SHOT_BY_ID } from '../timeline';

/**
 * SFX 资源名类型（对应 public/audio/sfx/<name>）
 */
export type SfxAssetName =
  | 'whoosh-fast.mp3'
  | 'whoosh-big.mp3'
  | 'impact-deep.mp3'
  | 'riser-cine.mp3'
  | 'switch-studio.mp3'
  | 'page-flip.mp3'
  | 'shutter-click.mp3'
  | 'key-tap-a.mp3'
  | 'key-tap-b.mp3'
  | 'sparkle-shimmer.mp3'
  | 'counter-tick.mp3';

export interface SfxEvent {
  /** 唯一标识，便于调试与审计 */
  id: string;
  /** 补偿音源峰值滞后与 Remotion AAC priming 延迟后的 Sequence 起始帧 */
  from: number;
  /** 期望音频攻击峰落在画面上的目标帧（审计源） */
  targetFrame: number;
  /** Sequence 持续帧数（精确控制防拖音） */
  durationInFrames: number;
  /** public/audio/sfx/ 下的文件名 */
  src: SfxAssetName;
  /** 乘法音量增益（BGM 铺底为 0.34，SFX 常规 0.22–0.60） */
  volume: number;
  /** 对应的镜头动作说明 */
  note: string;
}

/** BGM 文件名（位于 public/audio/） */
export const BGM_ASSET = 'audio/bgm-vox-ink.mp3';

/**
 * Remotion 输出 AAC 编码 priming 延迟补偿（~1.3f @ 30fps，取整步前补偿 1f）
 */
export const AUDIO_PRIMING_COMPENSATION_F = 1;

/**
 * 经 ffmpeg 解码后 5ms RMS 包络实测得到的各 SFX 攻击峰偏移（单位：frames @ 30fps）
 * 来源：promo-video/public/audio/audio-metrics.json
 */
export const SFX_PEAK_OFFSET_FRAMES: Record<SfxAssetName, number> = {
  'whoosh-fast.mp3': 10.28,
  'whoosh-big.mp3': 23.72,
  'impact-deep.mp3': 3.91,
  'riser-cine.mp3': 58.3,
  'switch-studio.mp3': 0.61,
  'page-flip.mp3': 3.51,
  'shutter-click.mp3': 0.44,
  'key-tap-a.mp3': 0.44,
  'key-tap-b.mp3': 0.44,
  'sparkle-shimmer.mp3': 12.12,
  'counter-tick.mp3': 0.32,
};

/**
 * 各 SFX 素材的建议 Sequence 截断帧数（略大于文件实际时长防尾部被硬切）
 */
export const SFX_DURATION_FRAMES: Record<SfxAssetName, number> = {
  'whoosh-fast.mp3': 26, // 0.80s = 24f
  'whoosh-big.mp3': 50, // 1.60s = 48f
  'impact-deep.mp3': 68, // 2.20s = 66f
  'riser-cine.mp3': 62, // 2.00s = 60f
  'switch-studio.mp3': 10, // 0.25s = 7.5f
  'page-flip.mp3': 12, // 0.35s = 10.5f
  'shutter-click.mp3': 10, // 0.25s = 7.5f
  'key-tap-a.mp3': 6, // 0.12s = 3.6f
  'key-tap-b.mp3': 6, // 0.12s = 3.6f
  'sparkle-shimmer.mp3': 56, // 1.80s = 54f
  'counter-tick.mp3': 5, // 0.10s = 3.0f
};

/**
 * 按公式 `from = targetFrame - peakOffsetFrames - 1` 计算严格音画对齐的 Sequence 起点
 */
export const calcAlignedFrom = (targetFrame: number, src: SfxAssetName): number =>
  Math.max(
    0,
    Math.round(targetFrame - SFX_PEAK_OFFSET_FRAMES[src] - AUDIO_PRIMING_COMPENSATION_F),
  );

const makeEvent = (
  id: string,
  targetFrame: number,
  src: SfxAssetName,
  volume: number,
  note: string,
): SfxEvent => ({
  id,
  from: calcAlignedFrom(targetFrame, src),
  targetFrame,
  durationInFrames: SFX_DURATION_FRAMES[src],
  src,
  volume,
  note,
});

// ---------------------------------------------------------------------------
// S6 词卡发牌加速序列（f645–f705 共 6 张，间隔 16→14→12→10→8f，音量阶梯递减）
// ---------------------------------------------------------------------------
const S6_DEAL_OFFSETS = [
  { offset: 15, volume: 0.42, card: 1 }, // f645
  { offset: 31, volume: 0.38, card: 2 }, // f661 (+16f)
  { offset: 45, volume: 0.34, card: 3 }, // f675 (+14f)
  { offset: 57, volume: 0.30, card: 4 }, // f687 (+12f)
  { offset: 67, volume: 0.26, card: 5 }, // f697 (+10f)
  { offset: 75, volume: 0.22, card: 6 }, // f705 (+8f)
] as const;

// ---------------------------------------------------------------------------
// S7 数字滚动机械计数器序列（f770–f805，接近 710 时频率加快、音量略微推高）
// ---------------------------------------------------------------------------
const S7_COUNTER_TICKS = [
  { offset: 20, volume: 0.22 }, // f770
  { offset: 26, volume: 0.24 }, // f776 (+6f)
  { offset: 32, volume: 0.26 }, // f782 (+6f)
  { offset: 37, volume: 0.28 }, // f787 (+5f)
  { offset: 42, volume: 0.30 }, // f792 (+5f)
  { offset: 47, volume: 0.33 }, // f797 (+5f)
  { offset: 51, volume: 0.35 }, // f801 (+4f)
  { offset: 55, volume: 0.38 }, // f805 (+4f)
] as const;

// ---------------------------------------------------------------------------
// S8 Ctrl+K 真人节奏键盘打字序列（f930–f975，a/b 双样本交替 + 柔和起伏音量）
// ---------------------------------------------------------------------------
const S8_TYPING_KEYS: readonly { offset: number; volume: number; sample: 'key-tap-a.mp3' | 'key-tap-b.mp3' }[] = [
  { offset: 30, volume: 0.34, sample: 'key-tap-a.mp3' }, // f930: '2'
  { offset: 34, volume: 0.38, sample: 'key-tap-b.mp3' }, // f934: '0'
  { offset: 39, volume: 0.33, sample: 'key-tap-a.mp3' }, // f939: '2'
  { offset: 43, volume: 0.37, sample: 'key-tap-b.mp3' }, // f943: '5'
  { offset: 49, volume: 0.31, sample: 'key-tap-a.mp3' }, // f949: ' ' (微停顿)
  { offset: 54, volume: 0.39, sample: 'key-tap-b.mp3' }, // f954: 'c'
  { offset: 58, volume: 0.35, sample: 'key-tap-a.mp3' }, // f958: 'e'
  { offset: 63, volume: 0.40, sample: 'key-tap-b.mp3' }, // f963: 't'
  { offset: 69, volume: 0.34, sample: 'key-tap-a.mp3' }, // f969: '6'
  { offset: 74, volume: 0.37, sample: 'key-tap-b.mp3' }, // f974: 词条筛选就位
];

/**
 * 全片声效时间轴唯一事实源（全部基于 SHOT_BY_ID 相对偏移钉帧）
 */
export const SFX_EVENTS: readonly SfxEvent[] = [
  // === S1 (0–120f): 开场品牌构造 ===
  makeEvent(
    's1-brand-whoosh',
    SHOT_BY_ID.S1_BrandIntro.from + 18,
    'whoosh-fast.mp3',
    0.32,
    'S1 开场品牌字标「声墨四六级」丝滑浮现扫风',
  ),
  makeEvent(
    's1-brand-shimmer',
    SHOT_BY_ID.S1_BrandIntro.from + 60,
    'sparkle-shimmer.mp3',
    0.26,
    'S1 品牌印章落定后星芒微光扫过',
  ),
  makeEvent(
    's1-to-s2-whoosh',
    SHOT_BY_ID.S1_BrandIntro.from + 114,
    'whoosh-fast.mp3',
    0.38,
    'S1→S2 转场推镜进入 Editorial 真题库',
  ),

  // === S2 (120–240f): Editorial 真题库 ===
  makeEvent(
    's2-library-flip',
    SHOT_BY_ID.S2_LibraryHero.from + 10,
    'page-flip.mp3',
    0.38,
    'S2 真题库纸墨版式展开翻页拟音',
  ),
  makeEvent(
    's2-hero-lift',
    SHOT_BY_ID.S2_LibraryHero.from + 30,
    'whoosh-big.mp3',
    0.46,
    'S2 f150 Hero 真题主卡从列表升起悬浮',
  ),
  makeEvent(
    's2-hero-glint',
    SHOT_BY_ID.S2_LibraryHero.from + 50,
    'sparkle-shimmer.mp3',
    0.3,
    'S2 Hero 卡片高光光束横扫',
  ),
  makeEvent(
    's2-hero-reseat',
    SHOT_BY_ID.S2_LibraryHero.from + 90,
    'page-flip.mp3',
    0.42,
    'S2 f210 Hero 真题卡片轻柔落回槽位',
  ),

  // === S3 (240–390f): 冲击#1「进卷关灯」===
  makeEvent(
    's3-enter-whoosh',
    SHOT_BY_ID.S3_StudioLightsOff.from + 5,
    'whoosh-fast.mp3',
    0.4,
    'S2→S3 镜头推入选中听力真题',
  ),
  makeEvent(
    's3-lights-off-switch',
    SHOT_BY_ID.S3_StudioLightsOff.from + 56,
    'switch-studio.mp3',
    0.58,
    'S3「进卷关灯」前一瞬真实物理录音棚拨动开关咔哒声',
  ),
  makeEvent(
    's3-impact-lights-off',
    SHOT_BY_ID.S3_StudioLightsOff.from + 60,
    'impact-deep.mp3',
    0.56,
    'S3 f300 冲击#1「进卷关灯」虹膜切暗场 + Drop 亚低音重击',
  ),
  makeEvent(
    's3-waveform-shimmer',
    SHOT_BY_ID.S3_StudioLightsOff.from + 78,
    'sparkle-shimmer.mp3',
    0.28,
    'S3 Studio 暗场声波律动与琥珀波形点亮',
  ),

  // === S4 (390–510f): 双栏阅读对开 ===
  makeEvent(
    's4-reading-flip',
    SHOT_BY_ID.S4_ReadingSplit.from + 4,
    'page-flip.mp3',
    0.4,
    'S4 双栏真题阅读界面对开翻页',
  ),
  makeEvent(
    's4-dict-popup-click',
    SHOT_BY_ID.S4_ReadingSplit.from + 45,
    'shutter-click.mp3',
    0.48,
    'S4 f435 查词浮窗弹出与原文证据锚点点选',
  ),
  makeEvent(
    's4-to-s5-whoosh',
    SHOT_BY_ID.S4_ReadingSplit.from + 114,
    'whoosh-fast.mp3',
    0.38,
    'S4→S5 镜头横扫进入写作翻译桌面',
  ),

  // === S5 (510–630f): 写译桌面俯扫 + AI 批改卡片 ===
  makeEvent(
    's5-desk-sweep',
    SHOT_BY_ID.S5_WritingAI.from + 8,
    'whoosh-big.mp3',
    0.42,
    'S5 写译桌面俯角宏观横扫运镜',
  ),
  makeEvent(
    's5-ai-card-flyin',
    SHOT_BY_ID.S5_WritingAI.from + 45,
    'whoosh-fast.mp3',
    0.44,
    'S5 f555 扫码 AI 批改诊断卡片飞入',
  ),
  makeEvent(
    's5-ai-score-stamp',
    SHOT_BY_ID.S5_WritingAI.from + 62,
    'shutter-click.mp3',
    0.45,
    'S5 AI 批改墨迹批注与评分定章确认',
  ),

  // === S6 (630–750f): 词卡发牌硬加速 (f645–f705) ===
  ...S6_DEAL_OFFSETS.map((item) =>
    makeEvent(
      `s6-vocab-card-${item.card}`,
      SHOT_BY_ID.S6_VocabDeck.from + item.offset,
      'page-flip.mp3',
      item.volume,
      `S6 词卡发牌第 ${item.card}/6 张加速飞入落定（音量阶梯 ${item.volume}）`,
    ),
  ),
  makeEvent(
    's6-to-s7-whoosh',
    SHOT_BY_ID.S6_VocabDeck.from + 90,
    'whoosh-fast.mp3',
    0.4,
    'S6→S7 词卡收拢飞走切入全真模考暗场',
  ),

  // === S7 (750–900f): 710 分全真模考 · 冲击#2 ===
  makeEvent(
    's7-orbit-sweep',
    SHOT_BY_ID.S7_Mock710Orbit.from + 12,
    'whoosh-big.mp3',
    0.44,
    'S7 暗金属四维得分环绕推镜',
  ),
  ...S7_COUNTER_TICKS.map((tick, idx) =>
    makeEvent(
      `s7-counter-tick-${idx + 1}`,
      SHOT_BY_ID.S7_Mock710Orbit.from + tick.offset,
      'counter-tick.mp3',
      tick.volume,
      `S7 710 分疾速滚动精密机械计数器第 ${idx + 1} 响`,
    ),
  ),
  makeEvent(
    's7-impact-710',
    SHOT_BY_ID.S7_Mock710Orbit.from + 60,
    'impact-deep.mp3',
    0.58,
    'S7 f810 冲击#2「710 分冲击」定格重击',
  ),
  makeEvent(
    's7-lock-710-click',
    SHOT_BY_ID.S7_Mock710Orbit.from + 61,
    'shutter-click.mp3',
    0.46,
    'S7 f810 710 分数卡定格瞬态金属锁止咬合',
  ),

  // === S8 (900–1020f): Ctrl+K 命令面板真人节奏打字 ===
  makeEvent(
    's8-enter-whoosh',
    SHOT_BY_ID.S8_CommandFlow.from + 6,
    'whoosh-fast.mp3',
    0.38,
    'S7→S8 切入 Dark Ink 全局指令流',
  ),
  makeEvent(
    's8-cmdk-open',
    SHOT_BY_ID.S8_CommandFlow.from + 16,
    'switch-studio.mp3',
    0.38,
    'S8 按下 Ctrl+K / Cmd+K 唤出全局命令面板',
  ),
  ...S8_TYPING_KEYS.map((k, idx) =>
    makeEvent(
      `s8-typing-${idx + 1}`,
      SHOT_BY_ID.S8_CommandFlow.from + k.offset,
      k.sample,
      k.volume,
      `S8 命令面板真人节奏键盘第 ${idx + 1} 次敲击（双样本防机枪感）`,
    ),
  ),
  makeEvent(
    's8-cmdk-confirm',
    SHOT_BY_ID.S8_CommandFlow.from + 86,
    'shutter-click.mp3',
    0.52,
    'S8 命令面板回车选定直达确认',
  ),

  // === S9 (1020–1200f): 冲击#3「发布会合影定格」===
  makeEvent(
    's9-riser-buildup',
    SHOT_BY_ID.S9_KeynoteFinale.from + 58,
    'riser-cine.mp3',
    0.48,
    'S9 f1020→f1080 指数上升铺垫，蓄力推向发布会合影定格',
  ),
  makeEvent(
    's9-impact-finale',
    SHOT_BY_ID.S9_KeynoteFinale.from + 60,
    'impact-deep.mp3',
    0.6,
    'S9 f1080 冲击#3「发布会合影定格」全片最高声压峰值重击',
  ),
  makeEvent(
    's9-amber-sparkle',
    SHOT_BY_ID.S9_KeynoteFinale.from + 76,
    'sparkle-shimmer.mp3',
    0.36,
    'S9 定格后琥珀星芒高频和声点亮，随后柔和收尾至 f1200',
  ),
] as const;
