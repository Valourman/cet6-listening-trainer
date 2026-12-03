import type {
  CustomWordbookEntryItem,
  CustomWordbookImportCandidate,
  CustomWordbookImportParseResult
} from '../../../shared/types/domain'
import { ipcFail } from '../../utils/errors'
import { lookupWord } from './dict.service'

export type CustomWordbookImportFormat = 'auto' | 'txt' | 'csv' | 'tsv' | 'json'

const MAX_IMPORT_ITEMS = 5000

const POS_PREFIX_RE = /^(vt\.|vi\.|adj\.|adv\.|prep\.|conj\.|phr\.|pron\.|num\.|art\.|int\.|n\.|v\.)(?=\s|$|\/)/i
const PHONETIC_RE = /^(\/[^/\n]+\/|\[[^\]\n]+\])$/
const VALID_WORD_RE = /[a-zA-Z]/

interface RawParsedRow {
  word: string
  phonetic?: string
  pos?: string
  definition?: string
  exampleEn?: string | null
  exampleZh?: string | null
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function extractPosFromDefinition(definition: string): string {
  const m = POS_PREFIX_RE.exec(definition.trim())
  return m ? m[1]!.toLowerCase() : ''
}

function detectFormat(text: string, format: CustomWordbookImportFormat): Exclude<CustomWordbookImportFormat, 'auto'> {
  if (format !== 'auto') return format
  const trimmed = text.trim()
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // 非合法 JSON，回退文本行解析
    }
  }
  const sampleLines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'))
    .slice(0, 10)

  if (sampleLines.some((l) => l.includes('\t'))) return 'tsv'
  if (
    sampleLines.some((l) => /^"[^"]*"\s*,/.test(l) || /^[^,\n]+,[^,\n]+/.test(l))
  ) {
    return 'csv'
  }
  return 'txt'
}

/** RFC-4180 风格 CSV 解析器，支持带引号字段、内部换行与转义双引号 "" */
function parseCsvRecords(text: string): string[][] {
  const records: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      row.push(field.trim())
      field = ''
      if (row.some((c) => c.length > 0)) {
        records.push(row)
      }
      row = []
    } else {
      field += ch
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim())
    if (row.some((c) => c.length > 0)) {
      records.push(row)
    }
  }

  return records
}

type HeaderKey = 'word' | 'phonetic' | 'pos' | 'definition' | 'exampleEn' | 'exampleZh'

function detectHeaderMapping(cols: string[]): Partial<Record<HeaderKey, number>> | null {
  if (cols.length < 2) return null
  const normalized = cols.map((c) => c.trim().toLowerCase().replace(/[\s_-]+/g, ''))
  const map: Partial<Record<HeaderKey, number>> = {}
  for (let i = 0; i < normalized.length; i += 1) {
    const h = normalized[i]!
    if (h === 'word' || h === '单词' || h === '词条' || h === 'term' || h === 'headword') {
      map.word = i
    } else if (h === 'phonetic' || h === 'ipa' || h === '音标') {
      map.phonetic = i
    } else if (h === 'pos' || h === 'partofspeech' || h === '词性') {
      map.pos = i
    } else if (
      h === 'definition' ||
      h === 'meaning' ||
      h === 'trans' ||
      h === 'translation' ||
      h === '释义' ||
      h === '中文释义'
    ) {
      map.definition = i
    } else if (h === 'exampleen' || h === 'example' || h === 'sentence' || h === '例句') {
      map.exampleEn = i
    } else if (h === 'examplezh' || h === 'sentencezh' || h === '例句翻译' || h === '翻译') {
      map.exampleZh = i
    }
  }
  return map.word !== undefined && Object.keys(map).length >= 2 ? map : null
}

function mapColumnsToRow(
  cols: string[],
  headerMap: Partial<Record<HeaderKey, number>> | null
): RawParsedRow {
  if (headerMap) {
    const get = (k: HeaderKey): string => {
      const idx = headerMap[k]
      return idx !== undefined ? (cols[idx] ?? '').trim() : ''
    }
    return {
      word: get('word'),
      phonetic: get('phonetic'),
      pos: get('pos'),
      definition: get('definition'),
      exampleEn: get('exampleEn') || null,
      exampleZh: get('exampleZh') || null
    }
  }

  const c0 = (cols[0] ?? '').trim()
  const c1 = (cols[1] ?? '').trim()
  const c2 = (cols[2] ?? '').trim()
  const c3 = (cols[3] ?? '').trim()
  const c4 = (cols[4] ?? '').trim()
  const c5 = (cols[5] ?? '').trim()

  if (cols.length <= 1) {
    return { word: c0 }
  }
  if (cols.length === 2) {
    if (PHONETIC_RE.test(c1)) {
      return { word: c0, phonetic: c1 }
    }
    return { word: c0, definition: c1 }
  }
  if (cols.length === 3) {
    if (PHONETIC_RE.test(c1)) {
      return { word: c0, phonetic: c1, definition: c2 }
    }
    if (POS_PREFIX_RE.test(c1) && c1.length <= 12) {
      return { word: c0, pos: c1.toLowerCase(), definition: c2 }
    }
    return { word: c0, definition: c1, exampleEn: c2 || null }
  }
  if (cols.length === 4) {
    if (PHONETIC_RE.test(c1)) {
      if (POS_PREFIX_RE.test(c2) && c2.length <= 12) {
        return { word: c0, phonetic: c1, pos: c2.toLowerCase(), definition: c3 }
      }
      return { word: c0, phonetic: c1, definition: c2, exampleEn: c3 || null }
    }
    return {
      word: c0,
      definition: c1,
      exampleEn: c2 || null,
      exampleZh: c3 || null
    }
  }

  // 5+ 列：支持 (word, phonetic, pos, definition, exampleEn, exampleZh)
  return {
    word: c0,
    phonetic: c1,
    pos: c2,
    definition: c3,
    exampleEn: c4 || null,
    exampleZh: c5 || null
  }
}

function parseTxtLine(line: string): RawParsedRow {
  if (line.includes('\t')) {
    return mapColumnsToRow(
      line.split('\t').map((s) => s.trim()),
      null
    )
  }

  // 1. 常见分隔符：` — ` / ` – ` / ` - `（保留连字符单词如 well-known）
  const dashMatch = /^(.+?)\s+[—–-]\s+(.+)$/.exec(line) || /^(.+?)\s*—\s*(.+)$/.exec(line)
  if (dashMatch) {
    return { word: dashMatch[1]!.trim(), definition: dashMatch[2]!.trim() }
  }

  // 2. 冒号分隔：`word: def` / `word：def`
  const colonMatch = /^([a-zA-Z][a-zA-Z0-9\s'.-]{0,80}?)\s*[:：]\s*(.+)$/.exec(line)
  if (colonMatch) {
    return { word: colonMatch[1]!.trim(), definition: colonMatch[2]!.trim() }
  }

  // 3. 竖线分隔：`word | def` 或多列
  if (line.includes('|')) {
    return mapColumnsToRow(
      line.split('|').map((s) => s.trim()),
      null
    )
  }

  // 4. 多空格分隔（2 个以上连续空格）
  if (/\s{2,}/.test(line)) {
    return mapColumnsToRow(
      line.split(/\s{2,}/).map((s) => s.trim()),
      null
    )
  }

  // 5. 单空格附带音标：`word /ipa/ definition`
  const phoneticInline = /^([a-zA-Z][a-zA-Z\s'.-]*?)\s+(\/[^/\n]+\/|\[[^\]\n]+\])\s*(.*)$/.exec(line)
  if (phoneticInline) {
    return {
      word: phoneticInline[1]!.trim(),
      phonetic: phoneticInline[2]!.trim(),
      definition: phoneticInline[3]!.trim()
    }
  }

  // 6. 单词/短语后直接跟词性前缀或中文释义：`enhance vt. 提高` / `enhance 提高`
  const posOrZhInline =
    /^([a-zA-Z][a-zA-Z\s'.-]*?)\s+((?:vt\.|vi\.|adj\.|adv\.|prep\.|conj\.|phr\.|pron\.|n\.|v\.)\s+.*|[^\u0020-\u007e].*)$/i.exec(
      line
    )
  if (posOrZhInline) {
    return {
      word: posOrZhInline[1]!.trim(),
      definition: posOrZhInline[2]!.trim()
    }
  }

  return { word: line.trim() }
}

function parseJsonInput(text: string): RawParsedRow[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    ipcFail('VALIDATION', 'JSON 格式无效，请检查括号与引号配对')
  }

  let arr: unknown[] | null = null
  if (Array.isArray(parsed)) {
    arr = parsed
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>
    if (Array.isArray(obj.entries)) arr = obj.entries
    else if (Array.isArray(obj.words)) arr = obj.words
    else if (Array.isArray(obj.items)) arr = obj.items
  }

  if (!arr) {
    ipcFail('VALIDATION', 'JSON 需为词条数组或包含 entries / words 数组的对象')
  }

  const pickStr = (obj: Record<string, unknown>, keys: string[]): string => {
    for (const k of keys) {
      const val = obj[k]
      if (typeof val === 'string' && val.trim()) return val.trim()
    }
    return ''
  }

  return arr.map((item): RawParsedRow => {
    if (typeof item === 'string') {
      return { word: item.trim() }
    }
    if (!item || typeof item !== 'object') {
      return { word: '' }
    }
    const obj = item as Record<string, unknown>
    return {
      word: pickStr(obj, ['word', 'headword', 'term']),
      phonetic: pickStr(obj, ['phonetic', 'ipa', 'usphone', 'ukphone']),
      pos: pickStr(obj, ['pos', 'partOfSpeech']),
      definition: pickStr(obj, ['definition', 'meaning', 'trans', 'translation', 'zh', 'cn']),
      exampleEn: pickStr(obj, ['exampleEn', 'example_en', 'example', 'sentence']) || null,
      exampleZh: pickStr(obj, ['exampleZh', 'example_zh', 'sentenceZh']) || null
    }
  })
}

export function parseCustomWordbookText(
  rawText: string,
  format: CustomWordbookImportFormat = 'auto'
): CustomWordbookImportParseResult {
  const cleanedText = stripBom(rawText ?? '')
  if (!cleanedText.trim()) {
    return {
      items: [],
      totalLines: 0,
      dictMatchedCount: 0,
      missingDefinitionCount: 0,
      duplicateCount: 0,
      skippedCount: 0
    }
  }

  const resolvedFormat = detectFormat(cleanedText, format)
  let rawRows: RawParsedRow[] = []

  if (resolvedFormat === 'json') {
    rawRows = parseJsonInput(cleanedText)
  } else if (resolvedFormat === 'csv') {
    const records = parseCsvRecords(cleanedText)
    if (records.length > 0) {
      const headerMap = detectHeaderMapping(records[0]!)
      const startIdx = headerMap ? 1 : 0
      rawRows = records.slice(startIdx).map((cols) => mapColumnsToRow(cols, headerMap))
    }
  } else if (resolvedFormat === 'tsv') {
    const lines = cleanedText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
    if (lines.length > 0) {
      const firstCols = lines[0]!.split('\t').map((c) => c.trim())
      const headerMap = detectHeaderMapping(firstCols)
      const startIdx = headerMap ? 1 : 0
      rawRows = lines
        .slice(startIdx)
        .map((line) => mapColumnsToRow(line.split('\t').map((c) => c.trim()), headerMap))
    }
  } else {
    const lines = cleanedText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'))
    rawRows = lines.map(parseTxtLine)
  }

  const items: CustomWordbookImportCandidate[] = []
  const seen = new Set<string>()
  let dictMatchedCount = 0
  let missingDefinitionCount = 0
  let duplicateCount = 0
  let skippedCount = 0

  for (const row of rawRows) {
    if (items.length >= MAX_IMPORT_ITEMS) {
      skippedCount += 1
      continue
    }

    const word = row.word.trim().replace(/\s+/g, ' ').slice(0, 100)
    if (!word || !VALID_WORD_RE.test(word)) {
      skippedCount += 1
      continue
    }

    const key = word.toLowerCase()
    if (seen.has(key)) {
      duplicateCount += 1
      continue
    }
    seen.add(key)

    let phonetic = (row.phonetic ?? '').trim()
    let definition = (row.definition ?? '').trim()
    let pos = (row.pos ?? '').trim()
    let dictMatched = false

    if (!phonetic || !definition) {
      const dictHit = lookupWord(word)
      if (dictHit.found) {
        dictMatched = true
        if (!phonetic && dictHit.phonetic) {
          phonetic = dictHit.phonetic
        }
        if (!definition && dictHit.definition) {
          definition = dictHit.definition
        }
      }
    }

    if (!pos && definition) {
      pos = extractPosFromDefinition(definition)
    }

    const missingDefinition = definition.length === 0
    if (dictMatched) dictMatchedCount += 1
    if (missingDefinition) missingDefinitionCount += 1

    items.push({
      word,
      phonetic,
      pos,
      definition,
      exampleEn: row.exampleEn?.trim() || null,
      exampleZh: row.exampleZh?.trim() || null,
      dictMatched,
      missingDefinition
    })
  }

  return {
    items,
    totalLines: rawRows.length,
    dictMatchedCount,
    missingDefinitionCount,
    duplicateCount,
    skippedCount
  }
}

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value)
  const flattened = raw.replace(/\r?\n/g, ' ')
  // 防电子表格公式注入（前缀 =, +, -, @, \t, \r 加单引号转义）
  const neutralized =
    /^[=+\-@\t\r]/.test(flattened) || /^ +[=+\-@]/.test(flattened) ? `'${flattened}` : flattened
  const escaped = neutralized.replace(/"/g, '""')
  return `"${escaped}"`
}

export function serializeWordbookEntries(
  entries: CustomWordbookEntryItem[],
  format: 'json' | 'csv'
): string {
  if (format === 'json') {
    return JSON.stringify(
      entries.map((e) => ({
        word: e.word,
        phonetic: e.phonetic,
        pos: e.pos,
        definition: e.definition,
        examFreq: e.examFreq,
        exampleEn: e.exampleEn,
        exampleZh: e.exampleZh
      })),
      null,
      2
    )
  }

  const header = ['Word', 'Phonetic', 'Pos', 'Definition', 'ExampleEn', 'ExampleZh']
  const lines = [
    header.map(csvCell).join(','),
    ...entries.map((e) =>
      [e.word, e.phonetic, e.pos, e.definition, e.exampleEn ?? '', e.exampleZh ?? '']
        .map(csvCell)
        .join(',')
    )
  ]
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}
