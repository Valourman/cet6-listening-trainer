import React from 'react';
import { Audio, Sequence, interpolate, staticFile } from 'remotion';
import { FPS, TOTAL_FRAMES } from '../timeline';
import { BGM_ASSET, SFX_EVENTS } from './sfxTimeline';

export interface AudioTrackProps {
  /**
   * 是否挂载 BGM（默认 true）。
   * 当 `bgm === false` 时仅输出全片 SFX（用于交付无 BGM 纯净拟音版）。
   */
  bgm?: boolean;
}

/**
 * 全片音频总轨组件（支持 60fps）：
 * - BGM：120 BPM Tech-House / Cinematic Pulse，音量包络 [0, FPS, TOTAL_FRAMES - 2*FPS, TOTAL_FRAMES] -> [0, 0.34, 0.34, 0]（1s 淡入，2s 淡出）
 * - SFX：始终挂载，基于 sfxTimeline.ts 声明式事件表与精确 durationInFrames 防拖音
 */
export const AudioTrack: React.FC<AudioTrackProps> = ({ bgm = true }) => {
  return (
    <>
      {bgm !== false && (
        <Sequence from={0} durationInFrames={TOTAL_FRAMES}>
          <Audio
            src={staticFile(BGM_ASSET)}
            volume={(f) =>
              interpolate(
                f,
                [0, FPS, TOTAL_FRAMES - 2 * FPS, TOTAL_FRAMES],
                [0, 0.34, 0.34, 0],
                {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                },
              )
            }
          />
        </Sequence>
      )}

      {SFX_EVENTS.map((ev) => (
        <Sequence
          key={ev.id}
          from={ev.from}
          durationInFrames={ev.durationInFrames}
          name={`SFX:${ev.id}`}
        >
          <Audio src={staticFile(`audio/sfx/${ev.src}`)} volume={ev.volume} />
        </Sequence>
      ))}
    </>
  );
};
