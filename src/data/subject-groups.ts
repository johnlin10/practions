import type { SubjectConfig } from '../types/quiz-flows'

// 題組：將同系列的題庫歸在一起（如同一張證照的各模組、PVQC 的各科別）
// 題庫以 group 欄位指向這裡的 key，題組的資料只在這裡定義一次
export interface SubjectGroup {
  title: string // 題組名稱，題庫管理與新手引導的分區標題
}

export const subjectGroups = {
  erp: {
    title: 'ERP 軟體應用師',
  },
  pvqc: {
    title: 'PVQC 專業英文詞彙',
  },
} satisfies Record<string, SubjectGroup>

export type SubjectGroupId = keyof typeof subjectGroups

export interface SubjectSection {
  key: string
  title: string
  subjects: SubjectConfig[]
}

/**
 * [function] sectionSubjects
 * 依題組分區：題組照 subjectGroups 的順序，沒有題組的題庫放在最後的「其他題庫」；沒有題庫的區不列出
 */
export function sectionSubjects(list: SubjectConfig[]): SubjectSection[] {
  const keys: (SubjectGroupId | undefined)[] = [
    ...(Object.keys(subjectGroups) as SubjectGroupId[]),
    undefined,
  ]
  return keys
    .map((key) => ({
      key: key ?? 'other',
      title: key ? subjectGroups[key].title : '其他題庫',
      subjects: list.filter((subject) => subject.group === key),
    }))
    .filter((section) => section.subjects.length > 0)
}
