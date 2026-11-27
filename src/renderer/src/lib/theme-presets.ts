import type { ThemeContrast, ThemeRecipe, ThemeTint } from './theme-engine'

export interface ThemePreset {
  id: string
  name: string
  shortName: string
  description: string
  /** 是否直接复用 styles/index.css 静态定义（仅 editorial-paper / editorial-ink 为 true） */
  useStaticCssTokens?: boolean
  recipe: ThemeRecipe
}

export interface CustomThemeItem {
  id: string
  name: string
  recipe: ThemeRecipe
  createdAt: string
  updatedAt: string
}

export interface ResolvedThemeEntry {
  id: string
  name: string
  shortName: string
  description: string
  isCustom: boolean
  useStaticCssTokens: boolean
  recipe: ThemeRecipe
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'editorial-paper',
    name: '纸墨编辑部',
    shortName: '纸墨',
    description: '默认暖米纸感与深普鲁士蓝，日常均衡阅读',
    useStaticCssTokens: true,
    recipe: {
      base: 'light',
      tint: 'paper',
      contrast: 'standard',
      accentHue: 248,
      accentChroma: 0.105
    }
  },
  {
    id: 'sage-eye-care',
    name: '护眼豆沙',
    shortName: '豆沙',
    description: '低眩光草本浅绿画布，适合长时间精听与背词',
    recipe: {
      base: 'light',
      tint: 'sage',
      contrast: 'soft',
      accentHue: 150,
      accentChroma: 0.105
    }
  },
  {
    id: 'warm-parchment',
    name: '暖杏羊皮',
    shortName: '羊皮',
    description: '仿纸质真题卷暖调底色搭配勃艮第红',
    recipe: {
      base: 'light',
      tint: 'warm',
      contrast: 'standard',
      accentHue: 18,
      accentChroma: 0.125
    }
  },
  {
    id: 'exam-crisp',
    name: '考场高对比',
    shortName: '考场',
    description: '纯净亮白底与深墨文字，强光环境清晰锐利',
    recipe: {
      base: 'light',
      tint: 'neutral',
      contrast: 'high',
      accentHue: 252,
      accentChroma: 0.125
    }
  },
  {
    id: 'editorial-ink',
    name: '夜墨编辑部',
    shortName: '夜墨',
    description: '默认暖碳暗场与亮天青强调色，夜间均衡护眼',
    useStaticCssTokens: true,
    recipe: {
      base: 'dark',
      tint: 'paper',
      contrast: 'standard',
      accentHue: 245,
      accentChroma: 0.130
    }
  },
  {
    id: 'midnight-indigo',
    name: '午夜靛蓝',
    shortName: '靛蓝',
    description: '冷静深海靛蓝底搭配冰川蓝，专注刷题节奏',
    recipe: {
      base: 'dark',
      tint: 'cool',
      contrast: 'standard',
      accentHue: 235,
      accentChroma: 0.135
    }
  },
  {
    id: 'espresso-amber',
    name: '焦糖咖啡',
    shortName: '咖啡',
    description: '深焙暖棕底搭配琥珀金，深夜低蓝光柔和体验',
    recipe: {
      base: 'dark',
      tint: 'warm',
      contrast: 'soft',
      accentHue: 72,
      accentChroma: 0.140
    }
  },
  {
    id: 'forest-slate',
    name: '松烟护眼',
    shortName: '松烟',
    description: '深石板青绿高对比配色，声波辨识更清晰',
    recipe: {
      base: 'dark',
      tint: 'sage',
      contrast: 'high',
      accentHue: 168,
      accentChroma: 0.135
    }
  }
] as const

export const THEME_TINTS: readonly {
  id: ThemeTint
  label: string
  description: string
  swatchOklch: string
}[] = [
  { id: 'paper', label: '纸感暖调', description: '微暖书纸气息', swatchOklch: 'oklch(0.955 0.014 85)' },
  { id: 'neutral', label: '中性纯净', description: '无偏向纯净灰白', swatchOklch: 'oklch(0.970 0.002 250)' },
  { id: 'sage', label: '护眼豆沙', description: '柔和草本浅绿', swatchOklch: 'oklch(0.925 0.032 142)' },
  { id: 'cool', label: '冷调靛蓝', description: '沉静冷色纸面', swatchOklch: 'oklch(0.935 0.020 245)' },
  { id: 'warm', label: '暖棕羊皮', description: '温润焦糖卷面', swatchOklch: 'oklch(0.935 0.030 72)' }
]

export const THEME_CONTRASTS: readonly {
  id: ThemeContrast
  label: string
  description: string
}[] = [
  { id: 'soft', label: '柔和护眼', description: '降低刺眼反差，适合夜听' },
  { id: 'standard', label: '标准', description: '均衡编辑部日常对比度' },
  { id: 'high', label: '高对比', description: 'AAA 级锐利读题体验' }
]

export const ACCENT_SWATCHES: readonly {
  id: string
  label: string
  hue: number
  chroma: number
}[] = [
  { id: 'prussian', label: '普鲁士蓝', hue: 248, chroma: 0.115 },
  { id: 'teal', label: '松石青', hue: 182, chroma: 0.115 },
  { id: 'forest', label: '森林绿', hue: 150, chroma: 0.110 },
  { id: 'amber', label: '琥珀金', hue: 72, chroma: 0.135 },
  { id: 'coral', label: '珊瑚橙', hue: 35, chroma: 0.145 },
  { id: 'burgundy', label: '勃艮第红', hue: 18, chroma: 0.135 },
  { id: 'violet', label: '紫罗兰', hue: 292, chroma: 0.130 },
  { id: 'slate', label: '石墨灰', hue: 250, chroma: 0.030 }
]

const BUILTIN_ID_SET = new Set(THEME_PRESETS.map((p) => p.id))

export function isBuiltinThemeId(id: string): boolean {
  return BUILTIN_ID_SET.has(id)
}

function toShortName(name: string): string {
  const trimmed = name.trim()
  return trimmed.length <= 4 ? trimmed : `${trimmed.slice(0, 4)}`
}

export function getAllThemes(customThemes: readonly CustomThemeItem[]): ResolvedThemeEntry[] {
  const builtins: ResolvedThemeEntry[] = THEME_PRESETS.map((p) => ({
    id: p.id,
    name: p.name,
    shortName: p.shortName,
    description: p.description,
    isCustom: false,
    useStaticCssTokens: Boolean(p.useStaticCssTokens),
    recipe: p.recipe
  }))
  const customs: ResolvedThemeEntry[] = customThemes.map((c) => ({
    id: c.id,
    name: c.name,
    shortName: toShortName(c.name),
    description: '用户自定义主题方案',
    isCustom: true,
    useStaticCssTokens: false,
    recipe: c.recipe
  }))
  return [...builtins, ...customs]
}

export function findThemeById(
  id: string,
  customThemes: readonly CustomThemeItem[]
): ResolvedThemeEntry | undefined {
  return getAllThemes(customThemes).find((item) => item.id === id)
}
