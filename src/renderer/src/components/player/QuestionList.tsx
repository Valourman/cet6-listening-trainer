import type { SectionCode, SectionGroup } from '@shared/types/domain'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Surface } from '../ui'

const SECTION_INDEX: Record<SectionCode, string> = {
  A: '01',
  B: '02',
  C: '03'
}

/**
 * 题目只读列表。让用户对着音频看选项。
 */
export default function QuestionList({
  sections
}: {
  sections: SectionGroup[]
}): React.JSX.Element {
  const hideStem = useSettingsStore((state) => state.hideStem)
  const total = sections.reduce((sum, section) => sum + section.questions.length, 0)

  if (total === 0) {
    return (
      <Surface elevation="raised" padding="md">
        <p className="text-body text-ink-2">这套试卷还没有题目数据</p>
      </Surface>
    )
  }

  return (
    <Surface elevation="raised" padding="none">
      <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
        <h2 className="text-body font-semibold text-ink">题目预览</h2>
        <span className="font-mono text-caption text-ink-3 tnum">共 {total} 题</span>
      </div>

      <div>
        {sections
          .filter((section) => section.questions.length > 0)
          .map((section) => {
            const sectionTone =
              section.code === 'A' ? 'sectionA' : section.code === 'B' ? 'sectionB' : 'sectionC'
            return (
              <div key={section.code} className="border-b border-line px-5 py-4 last:border-0">
                <div className="flex items-center gap-2">
                  <Badge tone={sectionTone} className="font-mono">
                    {SECTION_INDEX[section.code]} · SECTION {section.code}
                  </Badge>
                  <h3 className="text-body font-medium text-ink">{section.title}</h3>
                  <span className="ml-auto font-mono text-caption text-ink-3 tnum">
                    {section.questions[0]?.qNo}–
                    {section.questions[section.questions.length - 1]?.qNo}
                  </span>
                </div>

                <p className="mt-1.5 text-caption text-ink-3">题干在音频中朗读，试卷不印出</p>

                <ol className="mt-3 space-y-4">
                  {section.questions.map((question) => (
                    <li key={question.id} className="flex gap-3">
                      <span className="w-6 shrink-0 pt-1 font-mono text-caption font-semibold text-ink-3 tnum">
                        {String(question.qNo).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1 max-w-[68ch]">
                        {!hideStem && question.stem && (
                          <p
                            lang="en"
                            className="selectable mb-1.5 text-reading leading-[1.68] text-ink"
                          >
                            {question.stem}
                          </p>
                        )}
                        <ul className="space-y-1">
                          {question.options.map((option) => (
                            <li
                              key={option.label}
                              lang="en"
                              className="selectable flex gap-2 text-reading leading-[1.68] text-ink-2"
                            >
                              <span className="shrink-0 font-mono text-fine text-ink-3">
                                {option.label}.
                              </span>
                              <span>{option.content}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )
          })}
      </div>
    </Surface>
  )
}
