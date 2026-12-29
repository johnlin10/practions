// 題型 ID
export type QuestionTypeId =
  | 'single_choice' // 單選題
  | 'multiple_choice' // 多選題
  | 'true_false' // 是非題
  | 'vocabulary' // 單字題

// 題型名稱（混合題型的測驗、題庫篩選、紀錄分組顯示用）
export const QUESTION_TYPE_LABELS: Record<QuestionTypeId, string> = {
  single_choice: '單選題',
  multiple_choice: '多選題',
  true_false: '是非題',
  vocabulary: '單字題',
}

// 單選題
export interface SingleChoiceQuestion {
  type: 'single_choice'
  id: string
  category?: string // 題目分類（如「概念」），自由命名；沒有設定時為「未分類」
  question: string
  options: string[]
  images?: string[] // 題目附圖的檔名（src/data/images/）
  optionImages?: string[] // 各選項圖示的檔名，順序同 options
  correctIndex: number
  keepOptionOrder?: boolean // 選項順序具固定語意（如「是／否／不一定」），不隨機洗牌
}

// 多選題
export interface MultipleChoiceQuestion {
  type: 'multiple_choice'
  id: string
  category?: string // 題目分類（如「概念」），自由命名；沒有設定時為「未分類」
  question: string
  options: string[]
  images?: string[] // 題目附圖的檔名（src/data/images/）
  optionImages?: string[] // 各選項圖示的檔名，順序同 options
  correctIndexes: number[]
  keepOptionOrder?: boolean // 選項順序具固定語意，不隨機洗牌
}

// 是非題
export interface TrueFalseQuestion {
  type: 'true_false'
  id: string
  category?: string // 題目分類（如「概念」），自由命名；沒有設定時為「未分類」
  question: string
  correctAnswer: boolean
}

// 單字題（基礎資料）
export interface VocabularyQuestion {
  type: 'vocabulary'
  id: string
  category?: string // 題目分類（如「概念」），自由命名；沒有設定時為「未分類」
  english: string
  chinese: string
  // 題庫裡中文一樣的其他英文（例如 AI 和 artificial intelligence），載入題庫時算好
  sameMeaning?: string[]
}

// 聯合型別
export type Question =
  | SingleChoiceQuestion
  | MultipleChoiceQuestion
  | TrueFalseQuestion
  | VocabularyQuestion
