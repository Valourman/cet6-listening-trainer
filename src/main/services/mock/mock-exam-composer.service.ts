import type { MockOfficialPaperCard, WtSetSummary } from '../../../shared/types/domain'

export interface ListeningPaperMeta {
  id: number
  level: 'CET4' | 'CET6'
  year: number
  month: number
  setNo: number
  title: string
}

export interface ReadingPaperMeta {
  id: number
  level: 'CET4' | 'CET6'
  year: number
  month: number
  setNo: number
  title: string
}

export interface MockCompositionInput {
  listeningPapers: ListeningPaperMeta[]
  readingPapers: ReadingPaperMeta[]
  wtSets: WtSetSummary[]
  statsByPaperKey?: Map<string, { completedCount: number; bestTotalScore: number | null }>
}

export interface ComposedMockSelection {
  level: 'CET4' | 'CET6'
  year: number
  month: number
  setNo: number
  title: string
  listeningPaperId: number
  readingPaperId: number
  wtSetKey: string
  sharedListeningAudio: boolean
}

function normalizeWtLevel(s: WtSetSummary): 'CET4' | 'CET6' {
  if (s.level === 'CET4' || s.id.startsWith('cet4-')) return 'CET4'
  return 'CET6'
}

export function buildOfficialMockPapers(input: MockCompositionInput): MockOfficialPaperCard[] {
  const listenExact = new Map<string, ListeningPaperMeta>()
  const listenFallbackByPeriod = new Map<string, ListeningPaperMeta>()

  for (const lp of input.listeningPapers) {
    const exactKey = `${lp.level}-${lp.year}-${lp.month}-${lp.setNo}`
    listenExact.set(exactKey, lp)
    const periodKey = `${lp.level}-${lp.year}-${lp.month}`
    const prev = listenFallbackByPeriod.get(periodKey)
    if (!prev || lp.setNo < prev.setNo) {
      listenFallbackByPeriod.set(periodKey, lp)
    }
  }

  const wtExact = new Map<string, WtSetSummary>()
  const wtFallbackByPeriod = new Map<string, WtSetSummary>()
  for (const ws of input.wtSets) {
    const lv = normalizeWtLevel(ws)
    const exactKey = `${lv}-${ws.year}-${ws.month}-${ws.setNo}`
    wtExact.set(exactKey, ws)
    const periodKey = `${lv}-${ws.year}-${ws.month}`
    if (!wtFallbackByPeriod.has(periodKey)) {
      wtFallbackByPeriod.set(periodKey, ws)
    }
  }

  const cards: MockOfficialPaperCard[] = []
  for (const rp of input.readingPapers) {
    const exactKey = `${rp.level}-${rp.year}-${rp.month}-${rp.setNo}`
    const periodKey = `${rp.level}-${rp.year}-${rp.month}`

    const exactListen = listenExact.get(exactKey)
    const fallbackListen = listenFallbackByPeriod.get(periodKey)
    const chosenListen = exactListen ?? fallbackListen
    if (!chosenListen) continue

    const chosenWt = wtExact.get(exactKey) ?? wtFallbackByPeriod.get(periodKey)
    if (!chosenWt) continue

    const sharedListeningAudio = !exactListen
    const mm = String(rp.month).padStart(2, '0')
    const stat = input.statsByPaperKey?.get(exactKey)

    cards.push({
      level: rp.level,
      year: rp.year,
      month: rp.month,
      setNo: rp.setNo,
      title: `${rp.year}年${mm}月 ${rp.level === 'CET4' ? 'CET-4' : 'CET-6'} 第${rp.setNo}套全真模拟卷`,
      listeningPaperId: chosenListen.id,
      readingPaperId: rp.id,
      wtSetKey: chosenWt.id,
      sharedListeningAudio,
      completedCount: stat?.completedCount ?? 0,
      bestTotalScore: stat?.bestTotalScore ?? null
    })
  }

  return cards.sort((a, b) => {
    if (a.level !== b.level) return a.level.localeCompare(b.level)
    if (b.year !== a.year) return b.year - a.year
    if (b.month !== a.month) return b.month - a.month
    return a.setNo - b.setNo
  })
}

export function composeSmartMockPaper(params: {
  level: 'CET4' | 'CET6'
  listeningPapers: ListeningPaperMeta[]
  readingPapers: ReadingPaperMeta[]
  wtSets: WtSetSummary[]
  attemptedListeningIds: Set<number>
  attemptedReadingIds: Set<number>
  attemptedWtKeys: Set<string>
}): ComposedMockSelection | null {
  const { level } = params
  const lPool = params.listeningPapers.filter((p) => p.level === level)
  const rPool = params.readingPapers.filter((p) => p.level === level)
  const wPool = params.wtSets.filter((s) => normalizeWtLevel(s) === level)

  if (lPool.length === 0 || rPool.length === 0 || wPool.length === 0) return null

  const pickRandom = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]!

  const unattemptedL = lPool.filter((p) => !params.attemptedListeningIds.has(p.id))
  const unattemptedR = rPool.filter((p) => !params.attemptedReadingIds.has(p.id))
  const unattemptedW = wPool.filter((s) => !params.attemptedWtKeys.has(s.id))

  const chosenL = pickRandom(unattemptedL.length > 0 ? unattemptedL : lPool)
  const chosenR = pickRandom(unattemptedR.length > 0 ? unattemptedR : rPool)
  const chosenW = pickRandom(unattemptedW.length > 0 ? unattemptedW : wPool)

  return {
    level,
    year: chosenR.year,
    month: chosenR.month,
    setNo: chosenR.setNo,
    title: `${level === 'CET4' ? 'CET-4' : 'CET-6'} 智能防刷熟拼装整卷（听${chosenL.year}.${String(chosenL.month).padStart(2, '0')} · 读${chosenR.year}.${String(chosenR.month).padStart(2, '0')}）`,
    listeningPaperId: chosenL.id,
    readingPaperId: chosenR.id,
    wtSetKey: chosenW.id,
    sharedListeningAudio: false
  }
}
