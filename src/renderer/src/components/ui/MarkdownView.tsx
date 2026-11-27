import { memo, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

function renderInline(str: string): ReactNode[] {
  const tokens = str.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g)
  return tokens.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      )
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic text-ink">
          {part.slice(1, -1)}
        </em>
      )
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded-xs border border-line bg-surface px-1.5 py-0.5 font-mono text-fine text-accent"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    return part
  })
}

function isTableSeparator(line: string): boolean {
  return /^\|\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim())
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

export interface MarkdownViewProps {
  text: string
  className?: string
}

/**
 * 统一无裸色轻量 Markdown 渲染器（不引第三方依赖）。
 * 消费语义 Token，适配 Light / Dark / Studio 三套表面。
 */
export const MarkdownView = memo(function MarkdownView({
  text,
  className
}: MarkdownViewProps): React.JSX.Element {
  const lines = text.split(/\r?\n/)
  const nodes: ReactNode[] = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()

    if (!trimmed) {
      nodes.push(<div key={`sp-${i}`} className="h-1.5" />)
      i++
      continue
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const startIdx = i
      const codeLines: string[] = []
      i++
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '')
        i++
      }
      if (i < lines.length && (lines[i] ?? '').trim().startsWith('```')) {
        i++
      }
      nodes.push(
        <div
          key={`code-${startIdx}`}
          className="my-2 overflow-hidden rounded-ctl border border-line bg-surface-sunken"
        >
          {lang && (
            <div className="border-b border-line px-3 py-1 font-mono text-micro uppercase tracking-wider text-ink-3">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-fine leading-relaxed text-ink">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      )
      continue
    }

    if (trimmed.startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const headers = parseTableRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        rows.push(parseTableRow(lines[i] ?? ''))
        i++
      }
      nodes.push(
        <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded-ctl border border-line">
          <table className="w-full border-collapse text-left text-fine">
            <thead className="bg-surface-sunken text-ink">
              <tr>
                {headers.map((h, idx) => (
                  <th key={idx} className="border-b border-line px-3 py-2 font-semibold">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-surface">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-surface-sunken/60">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 align-top text-ink-2">
                      {renderInline(r[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    if (trimmed.startsWith('#### ')) {
      nodes.push(
        <h5 key={`h4-${i}`} className="mt-3 mb-1 text-body font-semibold text-ink">
          {renderInline(trimmed.slice(5))}
        </h5>
      )
      i++
      continue
    }
    if (trimmed.startsWith('### ')) {
      nodes.push(
        <h4 key={`h3-${i}`} className="mt-3.5 mb-1 text-body font-semibold text-ink">
          {renderInline(trimmed.slice(4))}
        </h4>
      )
      i++
      continue
    }
    if (trimmed.startsWith('## ')) {
      nodes.push(
        <h3 key={`h2-${i}`} className="mt-4 mb-1.5 text-title font-semibold text-ink">
          {renderInline(trimmed.slice(3))}
        </h3>
      )
      i++
      continue
    }
    if (trimmed.startsWith('# ')) {
      nodes.push(
        <h2 key={`h1-${i}`} className="mt-4 mb-1.5 text-title font-semibold text-ink">
          {renderInline(trimmed.slice(2))}
        </h2>
      )
      i++
      continue
    }

    if (trimmed.startsWith('> ')) {
      nodes.push(
        <blockquote
          key={`bq-${i}`}
          className="rounded-r-ctl border-l-2 border-accent bg-accent-soft/45 px-3 py-1.5 text-fine text-ink-2"
        >
          {renderInline(trimmed.slice(2))}
        </blockquote>
      )
      i++
      continue
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      nodes.push(
        <div key={`ul-${i}`} className="flex items-start gap-2 pl-1.5">
          <span aria-hidden="true" className="mt-0.5 shrink-0 font-bold text-accent">
            •
          </span>
          <div className="min-w-0 flex-1">{renderInline(trimmed.slice(2))}</div>
        </div>
      )
      i++
      continue
    }

    const olMatch = trimmed.match(/^(\d+)\.\s+(.*)$/)
    if (olMatch) {
      nodes.push(
        <div key={`ol-${i}`} className="flex items-start gap-2 pl-1">
          <span className="tnum shrink-0 font-mono font-semibold text-accent">{olMatch[1]}.</span>
          <div className="min-w-0 flex-1">{renderInline(olMatch[2] ?? '')}</div>
        </div>
      )
      i++
      continue
    }

    nodes.push(<p key={`p-${i}`}>{renderInline(trimmed)}</p>)
    i++
  }

  return (
    <div
      className={cn(
        'selectable max-w-[68ch] space-y-1.5 text-body leading-[1.68] text-ink-2',
        className
      )}
    >
      {nodes}
    </div>
  )
})

export default MarkdownView
