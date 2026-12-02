import { FPS_SCALE, SHOT_BY_ID, beatF, f30 } from '../timeline';

/**
 * SFX 资源名类型（对应 public/audio/sfx/<name>）
 * 全部为电影级 Foley/拟音，严守 S1 准则（无 8-bit / 游戏合成音色）。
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
  /** 补偿音源峰值滞后与 Remotion AAC priming 延迟后的 Sequence 起始帧（60fps） */
  from: number;
  /** 期望音频攻击峰落在画面上的目标帧（60fps 审计源） */
  targetFrame: number;
  /** Sequence 持续帧数（60fps，精确控制防拖音） */
  durationInFrames: number;
  /** public/audio/sfx/ 下的文件名 */
  src: SfxAssetName;
  /** 乘法音量增益（BGM 铺底为 0.34，SFX 常规 0.22–0.58） */
  volume: number;
  /** 对应的镜头动作说明 */
  note: string;
}

/** BGM 文件名（位于 public/audio/） */
export const BGM_ASSET = 'audio/bgm-vox-ink.mp3';

/**
 * Remotion 输出 AAC 编码 priming 延迟补偿（~1.3f @ 30fps -> 3f @ 60fps）
 */
export const AUDIO_PRIMING_COMPENSATION_F = Math.round(1.3 * FPS_SCALE);

/**
 * 经 ffmpeg 解码后 5ms RMS 包络实测得到的各 SFX 攻击峰偏移（已按 FPS_SCALE 换算为 60fps 帧数）
 * 来源：promo-video/public/audio/audio-metrics.json
 */
export const SFX_PEAK_OFFSET_FRAMES: Record<SfxAssetName, number> = {
  'whoosh-fast.mp3': 10.28 * FPS_SCALE,
  'whoosh-big.mp3': 23.72 * FPS_SCALE,
  'impact-deep.mp3': 3.91 * FPS_SCALE,
  'riser-cine.mp3': 58.3 * FPS_SCALE,
  'switch-studio.mp3': 0.61 * FPS_SCALE,
  'page-flip.mp3': 3.51 * FPS_SCALE,
  'shutter-click.mp3': 0.44 * FPS_SCALE,
  'key-tap-a.mp3': 0.44 * FPS_SCALE,
  'key-tap-b.mp3': 0.44 * FPS_SCALE,
  'sparkle-shimmer.mp3': 12.12 * FPS_SCALE,
  'counter-tick.mp3': 0.32 * FPS_SCALE,
};

/**
 * 各 SFX 素材的建议 Sequence 截断帧数（60fps，略大于文件实际时长防尾部被硬切）
 */
export const SFX_DURATION_FRAMES: Record<SfxAssetName, number> = {
  'whoosh-fast.mp3': f30(26), // 0.80s = 48f @ 60fps
  'whoosh-big.mp3': f30(50), // 1.60s = 96f @ 60fps
  'impact-deep.mp3': f30(68), // 2.20s = 132f @ 60fps
  'riser-cine.mp3': f30(62), // 2.00s = 120f @ 60fps
  'switch-studio.mp3': f30(10), // 0.25s = 15f @ 60fps
  'page-flip.mp3': f30(12), // 0.35s = 21f @ 60fps
  'shutter-click.mp3': f30(10), // 0.25s = 15f @ 60fps
  'key-tap-a.mp3': f30(6), // 0.12s = 7.2f @ 60fps
  'key-tap-b.mp3': f30(6), // 0.12s = 7.2f @ 60fps
  'sparkle-shimmer.mp3': f30(56), // 1.80s = 108f @ 60fps
  'counter-tick.mp3': f30(5), // 0.10s = 6f @ 60fps
};

/**
 * 按公式 `from = targetFrame - peakOffsetFrames - AUDIO_PRIMING_COMPENSATION_F` 计算严格音画对齐的 Sequence 起点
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

/**
 * 全片 SFX 声明式时间线（全部基于 SHOT_BY_ID.xxx.from + f30(offset) 或 beatF(n) 相对钉帧，适配 60fps）
 * 严格遵循 S1–S4 声音设计规则：
 * - 3 处大 Slam（B20/f600 Drop #1 / B54/f1620 Drop #2 / B72/f2160 Finale）与 BGM 重拍一一对应
 * - 连发段落使用双样本交替（key-tap-a / key-tap-b）或音量阶梯递减防机枪感
 */
export const SFX_EVENTS: readonly SfxEvent[] = [
  // =========================================================================
  // S1_PainHook (B0–B8 / f0–240 @ 60fps)：黄金3秒痛点钩子 → 静默 → 撕裂反转
  // =========================================================================
  makeEvent('s1-pain-1', beatF(0), 'shutter-click.mp3', 0.36, 'S1 痛点卡1切入'),
  makeEvent('s1-pain-2', beatF(1), 'shutter-click.mp3', 0.38, 'S1 痛点卡2速剪'),
  makeEvent('s1-pain-3', beatF(2), 'shutter-click.mp3', 0.4, 'S1 痛点卡3速剪'),
  makeEvent(
    's1-glitch-tear',
    SHOT_BY_ID.S1_PainHook.from + f30(51),
    'whoosh-fast.mp3',
    0.42,
    'S1 静默后噪点撕裂起势',
  ),
  makeEvent(
    's1-reveal-snap',
    SHOT_BY_ID.S1_PainHook.from + f30(75),
    'switch-studio.mp3',
    0.48,
    'S1 撕裂反转切出「纯本地·零广告·全开源」',
  ),
  makeEvent(
    's1-reveal-shimmer',
    SHOT_BY_ID.S1_PainHook.from + f30(78),
    'sparkle-shimmer.mp3',
    0.26,
    'S1 反转暖纸定格余韵光效',
  ),

  // =========================================================================
  // S2_LibraryHero (B8–B16 / f240–480 @ 60fps)：86套历年真题库 · 纸墨单卡聚光
  // =========================================================================
  makeEvent(
    's2-enter-flip',
    SHOT_BY_ID.S2_LibraryHero.from,
    'page-flip.mp3',
    0.38,
    'S2 转场进入 86 套真题库',
  ),
  makeEvent(
    's2-hero-orbit',
    SHOT_BY_ID.S2_LibraryHero.from + f30(40),
    'whoosh-big.mp3',
    0.42,
    'S2 斜侧34度推进 · 真题主卡弹起悬浮',
  ),
  makeEvent(
    's2-outline-beam',
    SHOT_BY_ID.S2_LibraryHero.from + f30(62),
    'sparkle-shimmer.mp3',
    0.26,
    'S2 主卡轮廓光束扫一圈',
  ),

  // =========================================================================
  // S3_StudioDrop1 (B16–B28 / f480–840 @ 60fps)：Drop #1 进卷关灯 · 琥珀暗室声波
  // =========================================================================
  makeEvent(
    's3-pre-sweep',
    SHOT_BY_ID.S3_StudioDrop1.from,
    'whoosh-fast.mp3',
    0.34,
    'S3 暖纸卷面蓄势切入',
  ),
  makeEvent(
    's3-drop1-switch',
    beatF(20),
    'switch-studio.mp3',
    0.58,
    'S3 Slam #1：15度斜扫关灯切换 Studio 暗场',
  ),
  makeEvent(
    's3-drop1-impact',
    beatF(20),
    'impact-deep.mp3',
    0.52,
    'S3 Slam #1：Drop #1 全鼓爆发与64条声纹唤醒',
  ),
  makeEvent(
    's3-amber-glow',
    SHOT_BY_ID.S3_StudioDrop1.from + f30(85),
    'sparkle-shimmer.mp3',
    0.24,
    'S3 琥珀暗室声波律动余韵',
  ),

  // =========================================================================
  // S4_ReadingSplit (B28–B37 / f840–1110 @ 60fps)：79套双栏精读 · 原文常驻与证据发牌
  // =========================================================================
  makeEvent(
    's4-split-dock',
    SHOT_BY_ID.S4_ReadingSplit.from,
    'whoosh-big.mp3',
    0.36,
    'S4 双栏阅读页向左驻留推镜',
  ),
  makeEvent('s4-pill-1', beatF(30), 'page-flip.mp3', 0.38, 'S4 证据药丸 #1 落定'),
  makeEvent('s4-pill-2', beatF(32), 'page-flip.mp3', 0.33, 'S4 证据药丸 #2 落定（音量递减）'),
  makeEvent('s4-pill-3', beatF(34), 'page-flip.mp3', 0.28, 'S4 证据药丸 #3 落定（音量递减）'),

  // =========================================================================
  // S5_WritingAI (B37–B46 / f1110–1380 @ 60fps)：140套写译 · 扫码传图与AI流式批改
  // =========================================================================
  makeEvent(
    's5-enter-whoosh',
    SHOT_BY_ID.S5_WritingAI.from,
    'whoosh-fast.mp3',
    0.36,
    'S5 写译实拍与扫码传图切入',
  ),
  makeEvent(
    's5-qr-scan',
    SHOT_BY_ID.S5_WritingAI.from + f30(20),
    'shutter-click.mp3',
    0.45,
    'S5 扫码传图识别确认',
  ),
  makeEvent('s5-ai-row-1', beatF(40), 'key-tap-a.mp3', 0.28, 'S5 批注证据行1汇入转绿'),
  makeEvent('s5-ai-row-2', beatF(40) + f30(10), 'key-tap-b.mp3', 0.26, 'S5 批注证据行2汇入转绿'),
  makeEvent('s5-ai-row-3', beatF(40) + f30(20), 'key-tap-a.mp3', 0.24, 'S5 批注证据行3汇入转绿'),
  makeEvent('s5-ai-row-4', beatF(40) + f30(30), 'key-tap-b.mp3', 0.22, 'S5 批注证据行4汇入转绿'),
  makeEvent(
    's5-complete-pulse',
    SHOT_BY_ID.S5_WritingAI.from + f30(100),
    'sparkle-shimmer.mp3',
    0.28,
    'S5 AI批改面板完成脉冲',
  ),

  // =========================================================================
  // S6_VocabFlip (B46–B54 / f1380–1620 @ 60fps)：3.79万离线词典 · SM-2 3D翻卡 + Breakdown
  // =========================================================================
  makeEvent(
    's6-enter-whoosh',
    SHOT_BY_ID.S6_VocabFlip.from,
    'whoosh-fast.mp3',
    0.34,
    'S6 离线词典翻卡场景切入',
  ),
  makeEvent(
    's6-flip-1',
    SHOT_BY_ID.S6_VocabFlip.from + f30(18),
    'page-flip.mp3',
    0.42,
    'S6 词卡1（3.79万）3D翻面',
  ),
  makeEvent(
    's6-flip-2',
    SHOT_BY_ID.S6_VocabFlip.from + f30(28),
    'page-flip.mp3',
    0.36,
    'S6 词卡2（SM-2）3D翻面',
  ),
  makeEvent(
    's6-flip-3',
    SHOT_BY_ID.S6_VocabFlip.from + f30(38),
    'page-flip.mp3',
    0.3,
    'S6 词卡3（0ms）3D翻面',
  ),
  makeEvent(
    's6-breakdown-riser',
    beatF(54),
    'riser-cine.mp3',
    0.4,
    'S6 Breakdown 抽空蓄势Riser，峰值直击 Drop #2 (B54/f1620)',
  ),

  // =========================================================================
  // S7_Mock710Drop2 (B54–B61 / f1620–1830 @ 60fps)：Drop #2 710分全真模考与四维雷达
  // =========================================================================
  makeEvent(
    's7-drop2-impact',
    beatF(54),
    'impact-deep.mp3',
    0.54,
    'S7 Slam #2：710分全真模考重鼓回归',
  ),
  makeEvent(
    's7-odo-1',
    SHOT_BY_ID.S7_Mock710Drop2.from + f30(12),
    'counter-tick.mp3',
    0.24,
    'S7 机械滚轮第1位滚动',
  ),
  makeEvent(
    's7-odo-2',
    SHOT_BY_ID.S7_Mock710Drop2.from + f30(22),
    'counter-tick.mp3',
    0.28,
    'S7 机械滚轮第2位滚动',
  ),
  makeEvent(
    's7-odo-3',
    SHOT_BY_ID.S7_Mock710Drop2.from + f30(30),
    'counter-tick.mp3',
    0.34,
    'S7 机械滚轮第3位逼近锁定',
  ),
  makeEvent(
    's7-score-lock',
    SHOT_BY_ID.S7_Mock710Drop2.from + f30(38),
    'shutter-click.mp3',
    0.48,
    'S7 710分机械咔哒锁定',
  ),
  makeEvent(
    's7-radar-expand',
    SHOT_BY_ID.S7_Mock710Drop2.from + f30(60),
    'whoosh-fast.mp3',
    0.34,
    'S7 左移让位展开四维能力雷达',
  ),

  // =========================================================================
  // S8_CommandBrush (B61–B68 / f1830–2040 @ 60fps)：Ctrl+K 面板与 Alt+P 画笔
  // =========================================================================
  makeEvent(
    's8-cmd-pop',
    SHOT_BY_ID.S8_CommandBrush.from,
    'whoosh-fast.mp3',
    0.36,
    'S8 Ctrl+K 命令面板过冲弹落',
  ),
  makeEvent(
    's8-type-m',
    SHOT_BY_ID.S8_CommandBrush.from + f30(17),
    'key-tap-a.mp3',
    0.34,
    'S8 键入 m',
  ),
  makeEvent(
    's8-type-o',
    SHOT_BY_ID.S8_CommandBrush.from + f30(23),
    'key-tap-b.mp3',
    0.32,
    'S8 键入 o',
  ),
  makeEvent(
    's8-type-c',
    SHOT_BY_ID.S8_CommandBrush.from + f30(29),
    'key-tap-a.mp3',
    0.34,
    'S8 键入 c',
  ),
  makeEvent(
    's8-type-k',
    SHOT_BY_ID.S8_CommandBrush.from + f30(35),
    'key-tap-b.mp3',
    0.36,
    'S8 键入 k',
  ),
  makeEvent(
    's8-brush-toggle',
    SHOT_BY_ID.S8_CommandBrush.from + f30(55),
    'switch-studio.mp3',
    0.42,
    'S8 切入 Alt+P 荧光画笔模式',
  ),
  makeEvent(
    's8-brush-stroke',
    SHOT_BY_ID.S8_CommandBrush.from + f30(70),
    'whoosh-fast.mp3',
    0.28,
    'S8 荧光画笔划出高亮批注轨迹',
  ),

  // =========================================================================
  // S9_KeynoteFinale (B68–B80 / f2040–2400 @ 60fps)：发布会合影 & 3.0s 品牌呼吸定格
  // =========================================================================
  makeEvent(
    's9-assemble-whoosh',
    SHOT_BY_ID.S9_KeynoteFinale.from,
    'whoosh-big.mp3',
    0.44,
    'S9 八大功能元素四方飞入围拢',
  ),
  makeEvent(
    's9-finale-riser',
    beatF(72),
    'riser-cine.mp3',
    0.44,
    'S9 Riser 铺垫直击终极品牌定格 (B72/f2160)',
  ),
  makeEvent(
    's9-finale-impact',
    beatF(72),
    'impact-deep.mp3',
    0.58,
    'S9 Slam #3：终极品牌定格（全片SFX峰值）',
  ),
  makeEvent(
    's9-finale-shimmer',
    beatF(72) + f30(18),
    'sparkle-shimmer.mp3',
    0.34,
    'S9 舞台光与确定性金尘余韵',
  ),
];
