import type { SectionGroup } from '@shared/types/domain'

/**
 * 题目只读列表。M2 阶段不做作答交互（答题卡、选项选中、判分都在 M3），
 * 这里只是让用户对着音频看选项。
 */
export default function QuestionList({ sections }: { sections: SectionGroup[] }): React.JSX.Element {
  const total = sections.reduce((sum, section) => sum + section.questions.length, 0)

  if (total === 0) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-sm text-slate-500">这套试卷还没有题目数据</p>
      </section>
    )
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-baseline justify-between border-b border-slate-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-800">题目</h2>
        <span className="text-xs text-slate-400">共 {total} 题 · 本阶段仅展示，作答在 M3</span>
      </div>

      <div className="divide-y divide-slate-100">
        {sections
          .filter((section) => section.questions.length > 0)
          .map((section) => (
            <div key={section.code} className="px-5 py-4">
              <div className="mb-3 flex items-center gap-2">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  {section.code}
                </span>
                <h3 className="text-xs font-semibold tracking-wide text-slate-500">
                  {section.title}
                </h3>
                <span className="text-[11px] text-slate-300">
                  {section.questions[0]?.qNo}–{section.questions[section.questions.length - 1]?.qNo}
                </span>
              </div>

              <ol className="grid gap-x-8 gap-y-4 md:grid-cols-2">
                {section.questions.map((question) => (
                  <li key={question.id}>
                    <div className="flex gap-2">
                      <span className="mt-px w-6 shrink-0 text-right font-mono text-xs font-semibold text-slate-400">
                        {question.qNo}
                      </span>
                      <div className="min-w-0">
                        {question.stem ? (
                          <p className="selectable text-sm leading-relaxed text-slate-800">
                            {question.stem}
                          </p>
                        ) : (
                          <p className="text-xs italic text-slate-300">
                            题干在音频中朗读，试卷不印出
                          </p>
                        )}

                        <ul className="mt-1.5 space-y-1">
                          {question.options.map((option) => (
                            <li
                              key={option.label}
                              className="selectable flex gap-1.5 text-[13px] leading-relaxed text-slate-600"
                            >
                              <span className="shrink-0 font-mono text-slate-400">
                                {option.label}.
                              </span>
                              <span>{option.content}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
      </div>
    </section>
  )
}
