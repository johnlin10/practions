/**
 * 從 src/data/subjects.ts 匯出各標準題庫的 v2 分段朗讀腳本（JSON）：
 * - letters：共用選項開頭（選項 A、選項 B…）
 * - questions：每題拆成題幹（stem）與各文字選項（options，鍵為原索引字串），
 *   圖片選項（optionImages）與空白選項略過；播放端可依 optionOrder 動態重組。
 */
import { createServer } from 'vite'

const END_PUNCT = /[。？！?!；;：:]$/

// 純符號選項無法由語音引擎單獨唸出，轉為對應的中文讀法
const SPOKEN_SYMBOL_MAP = {
  '=': '等於',
  '＝': '等於',
  '<>': '不等於',
  '<=': '小於等於',
  '＜＝': '小於等於',
  '>=': '大於等於',
  '＞＝': '大於等於',
  '「####」': '四個井字號',
  '「****」': '四個星號',
  '「!!!!」': '四個驚嘆號',
  '「////」': '四個斜線',
}

function normalizeOptionSpeech(raw) {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return SPOKEN_SYMBOL_MAP[trimmed] ?? trimmed
}

function joinLines(text) {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (END_PUNCT.test(s) ? s : `${s}。`))
    .join('\n')
}

async function main() {
  const server = await createServer({
    logLevel: 'silent',
    server: { middlewareMode: true },
    appType: 'custom',
  })

  try {
    const { subjects } = await server.ssrLoadModule('/src/data/subjects.ts')

    const result = {}
    for (const subject of Object.values(subjects)) {
      if (subject.baseQuestionType === 'vocabulary') continue

      let maxOptions = 0
      const questions = []

      for (const question of subject.questions) {
        if (question.type === 'vocabulary') continue
        const stem = joinLines(question.question)
        if (!stem) continue

        const options = {}
        if (
          question.type === 'single_choice' ||
          question.type === 'multiple_choice'
        ) {
          maxOptions = Math.max(maxOptions, question.options.length)
          question.options.forEach((opt, idx) => {
            if (question.optionImages?.[idx]) return
            const spoken = normalizeOptionSpeech(opt)
            if (!spoken) return
            options[String(idx)] = spoken
          })
        }

        questions.push({
          id: String(question.id),
          stem,
          options,
        })
      }

      if (questions.length > 0) {
        const letters = Array.from(
          { length: maxOptions },
          (_, i) => `${String.fromCharCode(65 + i)}。`,
        )
        result[subject.id] = { letters, questions }
      }
    }

    await new Promise((resolve, reject) => {
      process.stdout.write(JSON.stringify(result), (err) =>
        err ? reject(err) : resolve(),
      )
    })
  } finally {
    await server.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
