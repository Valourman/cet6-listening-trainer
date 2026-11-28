import './fonts.css';
import React, { useEffect } from 'react';
import { Composition } from 'remotion';
import { ensureFontsLoaded } from './lib/loadFonts';
import { FPS, HEIGHT, TOTAL_FRAMES, WIDTH } from './timeline';
import { VoxInkPromo, VoxInkPromoSchema } from './VoxInkPromo';

export const Root: React.FC = () => {
  useEffect(() => {
    void ensureFontsLoaded();
  }, []);

  return (
    <Composition
      id="VoxInkPromo"
      component={VoxInkPromo}
      schema={VoxInkPromoSchema}
      defaultProps={{
        bgm: true,
      }}
      durationInFrames={TOTAL_FRAMES}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
    />
  );
};
