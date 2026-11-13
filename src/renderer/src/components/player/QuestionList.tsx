import type { SectionGroup } from '@shared/types/domain'
import { useSettingsStore } from '../../stores/settings.store'
import { Badge, Card } from '../ui'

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
      <Card>
        <p className="text-[13px] text-ink-2">这套试卷还没有题目数据</p>
      </Card>
    )
  }

  return (
    <Card flush>
      <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
        <h2 className="text-[13px] font-medium text-ink">题目</h2>
        <span className="tnum text-[11px] text-ink-3">共 {total} 题</span>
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
                  <Badge tone={sectionTone}>{section.code}</Badge>
                  <h3 className="text-[13px] font-medium text-ink-2">{section.title}</h3>
                  <span className="ml-auto tnum text-[11px] text-ink-3">
                    {section.questions[0]?.qNo}–
                    {section.questions[section.questions.length - 1]?.qNo}
                  </span>
                </div>

                {/* 每节说一次就够，不必在 25 道题下重复同一句话 */}
                <p className="mt-1.5 text-[11px] text-ink-4">题干在音频中朗读，试卷不印出</p>

                <ol className="mt-3 space-y-4">
                  {section.questions.map((question) => (
                    <li key={question.id} className="flex gap-3">
                      <span className="w-5 shrink-0 pt-0.5 font-mono text-[11px] tnum text-ink-3">
                        {question.qNo}
                      </span>
                      <div className="min-w-0 flex-1">
                        {!hideStem && question.stem && (
                          <p className="selectable mb-1 text-[13px] leading-[1.6] text-ink">
                            {question.stem}
                          </p>
                        )}
                        <ul className="space-y-0.5">
                          {question.options.map((option) => (
                            <li
                              key={option.label}
                              className="selectable flex gap-2 text-[12px] leading-[1.7] text-ink-2"
                            >
                              <span className="shrink-0 font-mono text-ink-4">{option.label}</span>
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
    </Card>
  )
}
