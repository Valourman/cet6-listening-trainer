import './fonts.css';
import React, { useEffect } from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { z } from 'zod';
import { AudioTrack } from './audio/AudioTrack';
import { FlashCut } from './lib/FlashCut';
import { ensureFontsLoaded } from './lib/loadFonts';
import { S1_PainHook } from './scenes/S1_PainHook';
import { S2_LibraryHero } from './scenes/S2_LibraryHero';
import { S3_StudioDrop1 } from './scenes/S3_StudioDrop1';
import { S4_ReadingSplit } from './scenes/S4_ReadingSplit';
import { S5_WritingAI } from './scenes/S5_WritingAI';
import { S6_VocabFlip } from './scenes/S6_VocabFlip';
import { S7_Mock710Drop2 } from './scenes/S7_Mock710Drop2';
import { S8_CommandBrush } from './scenes/S8_CommandBrush';
import { S9_KeynoteFinale } from './scenes/S9_KeynoteFinale';
import { EDITORIAL } from './theme';
import { FLASH_CUTS, SHOTS, type ShotId } from './timeline';

export const VoxInkPromoSchema = z.object({
  bgm: z.boolean().default(true),
});

export type VoxInkPromoProps = z.infer<typeof VoxInkPromoSchema>;

const SCENE_COMPONENTS: Record<ShotId, React.FC<{ duration?: number }>> = {
  S1_PainHook,
  S2_LibraryHero,
  S3_StudioDrop1,
  S4_ReadingSplit,
  S5_WritingAI,
  S6_VocabFlip,
  S7_Mock710Drop2,
  S8_CommandBrush,
  S9_KeynoteFinale,
};

/**
 * 「声墨四六级 · Vox & Ink v0.2.0」40 秒全片总装主合成（1200f @ 30fps）
 */
export const VoxInkPromo: React.FC<VoxInkPromoProps> = ({ bgm = true }) => {
  useEffect(() => {
    void ensureFontsLoaded();
  }, []);

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas }}>
      {/* 1. 九镜主画面序列（时间线唯一事实源 SHOTS） */}
      {SHOTS.map((shot) => {
        const SceneComponent = SCENE_COMPONENTS[shot.id];
        return (
          <Sequence
            key={shot.id}
            from={shot.from}
            durationInFrames={shot.duration}
            name={shot.id}
          >
            <SceneComponent duration={shot.duration} />
          </Sequence>
        );
      })}

      {/* 2. 克制的跨镜头瞬态光晕（严格避开原生斜扫/Drop冲击） */}
      {FLASH_CUTS.map((fc) => (
        <Sequence
          key={`flash-${fc.from}`}
          from={fc.from}
          durationInFrames={fc.duration}
          name={`FlashCut:${fc.from}`}
        >
          <FlashCut duration={fc.duration} tint={fc.tint} peakOpacity={0.38} />
        </Sequence>
      ))}

      {/* 3. 全局极克制电影边缘暗角（<= 0.10，不损伤亮场纸墨对比度） */}
      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          background:
            'radial-gradient(ellipse at 50% 50%, rgba(15,13,10,0) 64%, rgba(15,13,10,0.10) 100%)',
        }}
      />

      {/* 4. 音频总轨：支持有 BGM 主版本与无 BGM 纯净拟音版本 */}
      <AudioTrack bgm={bgm !== false} />
    </AbsoluteFill>
  );
};
