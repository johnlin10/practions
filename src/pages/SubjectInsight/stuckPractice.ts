import { useLocation } from 'react-router-dom'
import type { StuckItem } from '@/data/insight'
import { buildReviewFlow, useWrongQuestions } from '@/data/wrongQuestions'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { prepareQuizAudio } from '@/utils/quiz-audio'

export const stuckKey = (item: StuckItem): string =>
  `${item.question.id}/${item.mode}`

/** 分析頁的網址：從練習頁進來的留在 /practice 底下，返回與導覽列才會對應到練習 */
export function useInsightPath(subjectId: string): string {
  const parent = useLocation().pathname.startsWith('/practice')
    ? '/practice'
    : '/me'
  return `${parent}/subject/${subjectId}`
}

/** 用錯題複習練這幾題（還沒記住的題目都還在錯題裡）；count 是錯題裡找得到的題數 */
export function useStuckPractice(
  subjectId: string,
  items: StuckItem[],
): { count: number; practice: () => void } {
  const slideTo = useSlideNavigate()
  const returnTo = useInsightPath(subjectId)
  const group = useWrongQuestions().find((g) => g.subject.id === subjectId)
  const keys = new Set(items.map(stuckKey))
  const picked =
    group?.items.filter((i) => keys.has(`${i.question.id}/${i.mode}`)) ?? []

  const practice = (): void => {
    if (!group || !picked.length) return
    const customFlowConfig = buildReviewFlow(
      { subject: group.subject, items: picked },
      picked.length,
    )
    prepareQuizAudio(group.subject, customFlowConfig)
    slideTo(`/quiz/${subjectId}`, 'jump', {
      state: { customFlowConfig, returnTo },
    })
  }
  return { count: picked.length, practice }
}
