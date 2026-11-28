import { continueRender, delayRender, staticFile } from 'remotion';

type FontSpec = {
  family: string;
  file: string;
  weight: string;
  style: 'normal' | 'italic';
};

const FONT_SPECS: readonly FontSpec[] = [
  {
    family: 'Instrument Serif',
    file: 'fonts/instrument-serif-latin-400-normal.woff2',
    weight: '400',
    style: 'normal',
  },
  {
    family: 'Instrument Serif',
    file: 'fonts/instrument-serif-latin-400-italic.woff2',
    weight: '400',
    style: 'italic',
  },
  {
    family: 'Newsreader',
    file: 'fonts/newsreader-latin-400-normal.woff2',
    weight: '400',
    style: 'normal',
  },
  {
    family: 'Newsreader',
    file: 'fonts/newsreader-latin-400-italic.woff2',
    weight: '400',
    style: 'italic',
  },
  {
    family: 'Newsreader',
    file: 'fonts/newsreader-latin-600-normal.woff2',
    weight: '600',
    style: 'normal',
  },
  {
    family: 'Plus Jakarta Sans',
    file: 'fonts/plus-jakarta-sans-latin-wght-normal.woff2',
    weight: '200 800',
    style: 'normal',
  },
  {
    family: 'Plus Jakarta Sans',
    file: 'fonts/plus-jakarta-sans-latin-wght-italic.woff2',
    weight: '200 800',
    style: 'italic',
  },
  {
    family: 'JetBrains Mono',
    file: 'fonts/jetbrains-mono-latin-wght-normal.woff2',
    weight: '100 800',
    style: 'normal',
  },
];

let fontsLoadedPromise: Promise<void> | null = null;

/**
 * 通过 FontFace API + staticFile('fonts/...') 在 delayRender 门控内加载全部 8 个离线 woff2 字体。
 * 单例化 Promise 确保只执行一次，并等待 document.fonts.ready。
 */
export const ensureFontsLoaded = (): Promise<void> => {
  if (fontsLoadedPromise) {
    return fontsLoadedPromise;
  }

  if (typeof window === 'undefined' || typeof FontFace === 'undefined' || typeof document === 'undefined') {
    fontsLoadedPromise = Promise.resolve();
    return fontsLoadedPromise;
  }

  const handle = delayRender('Loading Vox & Ink local woff2 fonts');

  fontsLoadedPromise = (async () => {
    try {
      await Promise.all(
        FONT_SPECS.map(async (spec) => {
          const url = staticFile(spec.file);
          const face = new FontFace(spec.family, `url(${url}) format('woff2')`, {
            weight: spec.weight,
            style: spec.style,
            display: 'swap',
          });
          const loaded = await face.load();
          document.fonts.add(loaded);
        }),
      );
      await document.fonts.ready;
    } catch (err) {
      // 字体文件缺失时回退至系统字体栈，不阻塞预览/构建
      console.warn('[loadFonts] Font loading warning:', err);
    } finally {
      continueRender(handle);
    }
  })();

  return fontsLoadedPromise;
};
