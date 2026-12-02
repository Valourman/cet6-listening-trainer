import { create } from 'zustand'

export type AnnotationTool = 'cursor' | 'pen' | 'highlighter' | 'line' | 'eraser'
export type AnnotationDrawTool = 'pen' | 'highlighter' | 'line'
export type AnnotationColorId = 'vermilion' | 'prussian' | 'amber' | 'jade' | 'violet'
export type AnnotationSizeId = 'sm' | 'md' | 'lg'

export interface AnnotationPoint {
  x: number
  y: number
  pressure?: number
}

export interface AnnotationStroke {
  id: string
  tool: AnnotationDrawTool
  colorId: AnnotationColorId
  sizeId: AnnotationSizeId
  points: AnnotationPoint[]
  anchorEl?: WeakRef<HTMLElement>
}

export interface AnnotationColorPreset {
  id: AnnotationColorId
  label: string
  lightHex: string
  darkHex: string
}

export interface AnnotationSizePreset {
  id: AnnotationSizeId
  label: string
  penWidth: number
  highlighterWidth: number
}

export const ANNOTATION_COLORS: readonly AnnotationColorPreset[] = [
  { id: 'vermilion', label: '朱批红', lightHex: '#D9383A', darkHex: '#F87171' },
  { id: 'prussian', label: '普鲁士蓝', lightHex: '#1D4F7A', darkHex: '#60A5FA' },
  { id: 'amber', label: '琥珀金', lightHex: '#D97706', darkHex: '#FBBF24' },
  { id: 'jade', label: '翠墨绿', lightHex: '#059669', darkHex: '#34D399' },
  { id: 'violet', label: '紫靛', lightHex: '#7C3AED', darkHex: '#C084FC' }
]

export const ANNOTATION_SIZES: readonly AnnotationSizePreset[] = [
  { id: 'sm', label: '细', penWidth: 2, highlighterWidth: 12 },
  { id: 'md', label: '中', penWidth: 3.2, highlighterWidth: 18 },
  { id: 'lg', label: '粗', penWidth: 5.2, highlighterWidth: 26 }
]

const MAX_HISTORY_STEPS = 80
const DEFAULT_CONTEXT_KEY = 'global'

interface ContextRegistryEntry {
  token: string
  key: string
  priority: number
  order: number
}

let contextOrderSeq = 0
const contextRegistry: ContextRegistryEntry[] = []

function resolveActiveContextKey(): string {
  if (contextRegistry.length === 0) return DEFAULT_CONTEXT_KEY
  let winner = contextRegistry[0]
  for (let i = 1; i < contextRegistry.length; i++) {
    const candidate = contextRegistry[i]
    if (
      candidate.priority > winner.priority ||
      (candidate.priority === winner.priority && candidate.order > winner.order)
    ) {
      winner = candidate
    }
  }
  return winner.key
}

function isDrawTool(tool: AnnotationTool): tool is AnnotationDrawTool {
  return tool === 'pen' || tool === 'highlighter' || tool === 'line'
}

function appendHistorySnapshot(
  stack: AnnotationStroke[][] | undefined,
  snapshot: AnnotationStroke[]
): AnnotationStroke[][] {
  const next = stack ? [...stack, snapshot] : [snapshot]
  return next.length > MAX_HISTORY_STEPS ? next.slice(-MAX_HISTORY_STEPS) : next
}

export interface AnnotationState {
  panelOpen: boolean
  tool: AnnotationTool
  lastDrawTool: AnnotationDrawTool
  colorId: AnnotationColorId
  sizeId: AnnotationSizeId
  visible: boolean
  activeContextKey: string
  strokesByContext: Record<string, AnnotationStroke[]>
  undoStackByContext: Record<string, AnnotationStroke[][]>
  redoStackByContext: Record<string, AnnotationStroke[][]>

  openPanel: (tool?: AnnotationTool) => void
  closePanel: () => void
  togglePanel: () => void
  setTool: (tool: AnnotationTool) => void
  setColorId: (colorId: AnnotationColorId) => void
  setSizeId: (sizeId: AnnotationSizeId) => void
  toggleVisible: () => void
  addStroke: (contextKey: string, stroke: AnnotationStroke) => void
  eraseStrokes: (contextKey: string, strokeIds: string[]) => void
  clearContext: (contextKey: string) => void
  undo: (contextKey?: string) => void
  redo: (contextKey?: string) => void
  registerContext: (token: string, key: string, priority: number) => void
  unregisterContext: (token: string) => void
}

export const useAnnotationStore = create<AnnotationState>()((set, get) => ({
  panelOpen: false,
  tool: 'pen',
  lastDrawTool: 'pen',
  colorId: 'vermilion',
  sizeId: 'md',
  visible: true,
  activeContextKey: DEFAULT_CONTEXT_KEY,
  strokesByContext: {},
  undoStackByContext: {},
  redoStackByContext: {},

  openPanel: (tool) => {
    const state = get()
    if (tool !== undefined) {
      set({
        panelOpen: true,
        tool,
        lastDrawTool: isDrawTool(tool) ? tool : state.lastDrawTool,
        visible: tool !== 'cursor' ? true : state.visible
      })
      return
    }
    set({
      panelOpen: true,
      tool: state.tool === 'cursor' ? state.lastDrawTool : state.tool,
      visible: true
    })
  },

  closePanel: () => {
    set({ panelOpen: false })
  },

  togglePanel: () => {
    const state = get()
    if (state.panelOpen) {
      state.closePanel()
    } else {
      state.openPanel()
    }
  },

  setTool: (tool) => {
    const state = get()
    set({
      tool,
      lastDrawTool: isDrawTool(tool) ? tool : state.lastDrawTool,
      visible: tool !== 'cursor' ? true : state.visible
    })
  },

  setColorId: (colorId) => {
    set({ colorId })
  },

  setSizeId: (sizeId) => {
    set({ sizeId })
  },

  toggleVisible: () => {
    set((state) => ({ visible: !state.visible }))
  },

  addStroke: (contextKey, stroke) => {
    set((state) => {
      const prevStrokes = state.strokesByContext[contextKey] ?? []
      const nextUndo = appendHistorySnapshot(state.undoStackByContext[contextKey], prevStrokes)
      return {
        strokesByContext: {
          ...state.strokesByContext,
          [contextKey]: [...prevStrokes, stroke]
        },
        undoStackByContext: {
          ...state.undoStackByContext,
          [contextKey]: nextUndo
        },
        redoStackByContext: {
          ...state.redoStackByContext,
          [contextKey]: []
        }
      }
    })
  },

  eraseStrokes: (contextKey, strokeIds) => {
    if (strokeIds.length === 0) return
    set((state) => {
      const prevStrokes = state.strokesByContext[contextKey] ?? []
      if (prevStrokes.length === 0) return state

      const idSet = new Set(strokeIds)
      const nextStrokes = prevStrokes.filter((stroke) => !idSet.has(stroke.id))
      if (nextStrokes.length === prevStrokes.length) return state

      const nextUndo = appendHistorySnapshot(state.undoStackByContext[contextKey], prevStrokes)
      return {
        strokesByContext: {
          ...state.strokesByContext,
          [contextKey]: nextStrokes
        },
        undoStackByContext: {
          ...state.undoStackByContext,
          [contextKey]: nextUndo
        },
        redoStackByContext: {
          ...state.redoStackByContext,
          [contextKey]: []
        }
      }
    })
  },

  clearContext: (contextKey) => {
    set((state) => {
      const prevStrokes = state.strokesByContext[contextKey] ?? []
      if (prevStrokes.length === 0) return state

      const nextUndo = appendHistorySnapshot(state.undoStackByContext[contextKey], prevStrokes)
      return {
        strokesByContext: {
          ...state.strokesByContext,
          [contextKey]: []
        },
        undoStackByContext: {
          ...state.undoStackByContext,
          [contextKey]: nextUndo
        },
        redoStackByContext: {
          ...state.redoStackByContext,
          [contextKey]: []
        }
      }
    })
  },

  undo: (contextKey) => {
    set((state) => {
      const key = contextKey ?? state.activeContextKey
      const undoStack = state.undoStackByContext[key]
      if (!undoStack || undoStack.length === 0) return state

      const currentStrokes = state.strokesByContext[key] ?? []
      const previousStrokes = undoStack[undoStack.length - 1]
      const nextUndo = undoStack.slice(0, -1)
      const nextRedo = appendHistorySnapshot(state.redoStackByContext[key], currentStrokes)

      return {
        strokesByContext: {
          ...state.strokesByContext,
          [key]: previousStrokes
        },
        undoStackByContext: {
          ...state.undoStackByContext,
          [key]: nextUndo
        },
        redoStackByContext: {
          ...state.redoStackByContext,
          [key]: nextRedo
        }
      }
    })
  },

  redo: (contextKey) => {
    set((state) => {
      const key = contextKey ?? state.activeContextKey
      const redoStack = state.redoStackByContext[key]
      if (!redoStack || redoStack.length === 0) return state

      const currentStrokes = state.strokesByContext[key] ?? []
      const restoredStrokes = redoStack[redoStack.length - 1]
      const nextRedo = redoStack.slice(0, -1)
      const nextUndo = appendHistorySnapshot(state.undoStackByContext[key], currentStrokes)

      return {
        strokesByContext: {
          ...state.strokesByContext,
          [key]: restoredStrokes
        },
        undoStackByContext: {
          ...state.undoStackByContext,
          [key]: nextUndo
        },
        redoStackByContext: {
          ...state.redoStackByContext,
          [key]: nextRedo
        }
      }
    })
  },

  registerContext: (token, key, priority) => {
    const existingIdx = contextRegistry.findIndex((entry) => entry.token === token)
    const entry: ContextRegistryEntry = {
      token,
      key,
      priority,
      order: ++contextOrderSeq
    }
    if (existingIdx >= 0) {
      contextRegistry.splice(existingIdx, 1, entry)
    } else {
      contextRegistry.push(entry)
    }

    const nextActive = resolveActiveContextKey()
    if (nextActive !== get().activeContextKey) {
      set({ activeContextKey: nextActive })
    }
  },

  unregisterContext: (token) => {
    const existingIdx = contextRegistry.findIndex((entry) => entry.token === token)
    if (existingIdx < 0) return
    contextRegistry.splice(existingIdx, 1)

    const nextActive = resolveActiveContextKey()
    if (nextActive !== get().activeContextKey) {
      set({ activeContextKey: nextActive })
    }
  }
}))
