import './fonts.css';
import React, { useEffect } from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { z } from 'zod';
import { AudioTrack } from './audio/AudioTrack';
import { FlashCut } from './lib/FlashCut';
import { ensureFontsLoaded } from './lib/loadFonts';
import { S1_BrandIntro } from './scenes/S1_BrandIntro';
import { S2_LibraryHero } from './scenes/S2_LibraryHero';
import { S3_StudioLightsOff } from './scenes/S3_StudioLightsOff';
import { S4_ReadingSplit } from './scenes/S4_ReadingSplit';
import { S5_WritingAI } from './scenes/S5_WritingAI';
import { S6_VocabDeck } from './scenes/S6_VocabDeck';
import { S7_Mock710Orbit } from './scenes/S7_Mock710Orbit';
import { S8_CommandFlow } from './scenes/S8_CommandFlow';
import { S9_KeynoteFinale } from './scenes/S9_KeynoteFinale';
import { EDITORIAL } from './theme';
import { FLASH_CUTS, SHOTS, type ShotId } from './timeline';

export const VoxInkPromoSchema = z.object({
  bgm: z.boolean().default(true),
});

export type VoxInkPromoProps = z.infer<typeof VoxInkPromoSchema>;

const SCENE_COMPONENTS: Record<ShotId, React.FC> = {
  S1_BrandIntro,
  S2_LibraryHero,
  S3_StudioLightsOff,
  S4_ReadingSplit,
  S5_WritingAI,
  S6_VocabDeck,
  S7_Mock710Orbit,
  S8_CommandFlow,
  S9_KeynoteFinale,
};

// f295 处于 S3 内部开关拨动与虹膜关灯前夕，保留场景原生虹膜转场而不叠加 FlashCut
const CUT_FLASHES = FLASH_CUTS.filter((fc) => fc.from !== 295);

/**
 * 「声墨四六级 · Vox & Ink」40 秒全片总装主合成（1200f @ 30fps）
 */
export const VoxInkPromo: React.FC<VoxInkPromoProps> = ({ bgm = true }) => {
  useEffect(() => {
    void ensureFontsLoaded();
  }, []);

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL.canvas }}>
      {/* 1. 九镜主画面序列（各场景已自带高对比字幕与 scrim，此处不重复叠加 CAPTIONS） */}
      {SHOTS.map((shot) => {
        const SceneComponent = SCENE_COMPONENTS[shot.id];
        return (
          <Sequence
            key={shot.id}
            from={shot.from}
            durationInFrames={shot.duration}
            name={shot.id}
          >
            <SceneComponent />
          </Sequence>
        );
      })}

      {/* 2. 克制的跨镜头瞬态光晕（避开场景原生冲击点，不遮挡阅读） */}
      {CUT_FLASHES.map((fc) => (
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
