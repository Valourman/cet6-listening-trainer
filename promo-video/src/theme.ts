/**
 * 「声墨四六级 · Vox & Ink」设计系统 Token
 * 严格对齐主应用 src/renderer/src/styles/index.css 语义色板与字体栈
 */

export const EDITORIAL = {
  canvas: '#F8F5EE',
  surface: '#FDFBF7',
  sunken: '#EFEAE0',
  line: '#DFD9CC',
  ink: '#1F1C18',
  ink2: '#4A463F',
  accent: '#1D4F7A',
  accentSoft: '#E8F0F8',
} as const;

export const DARK_INK = {
  canvas: '#13110E',
  surface: '#1D1A16',
  sunken: '#0E0C0A',
  line: '#36312A',
  ink: '#EFEBE2',
  ink2: '#A8A092',
  accent: '#6BA6E8',
  accentSoft: 'rgba(107, 166, 232, 0.14)',
} as const;

export const STUDIO = {
  canvas: '#0B111C',
  surface: '#151D2B',
  sunken: '#070C14',
  line: '#263144',
  ink: '#F3EFE6',
  ink2: '#9AA8BF',
  accent: '#F59E0B',
  accentLight: '#FBBF24',
  accentGlow: '#FFE59E',
  accentSoft: 'rgba(245, 158, 11, 0.16)',
} as const;

export const FONTS = {
  display: "'Instrument Serif', 'Newsreader', Georgia, serif",
  serif: "'Newsreader', Georgia, serif",
  sans: "'Plus Jakarta Sans', 'Microsoft YaHei UI', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, Consolas, monospace",
} as const;

export const SEMANTIC = {
  success: '#1E6F4E',
  successSoft: '#E6F4ED',
  danger: '#B33B2E',
  dangerSoft: '#FCECE9',
  amberInk: '#B45309',
} as const;

export const THEME = {
  editorial: EDITORIAL,
  darkInk: DARK_INK,
  studio: STUDIO,
  fonts: FONTS,
  semantic: SEMANTIC,
} as const;

/**
 * 动效性格 Tokens（对齐 src/renderer/src/styles/index.css --ease-*）
 */
export const MOTION_TOKENS = {
  easeStandard: [0.22, 0.61, 0.36, 1] as const,
  easeSnappy: [0.23, 1, 0.32, 1] as const,
  easeEmphasized: [0.16, 1, 0.3, 1] as const,
  easeOvershoot: [0.34, 1.4, 0.44, 1] as const,
  easeExit: [0.4, 0, 1, 1] as const,
  subtitleSizeMain: 58,
  subtitleSizeAux: 34,
} as const;

export type ThemeMode = 'editorial' | 'darkInk' | 'studio';

export const getThemePalette = (mode: ThemeMode) => {
  switch (mode) {
    case 'darkInk':
      return DARK_INK;
    case 'studio':
      return STUDIO;
    case 'editorial':
    default:
      return EDITORIAL;
  }
};
