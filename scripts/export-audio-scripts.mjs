/**
 * 從 src/data/subjects.ts 與 src/utils/tts.ts 匯出各標準題庫的朗讀文字清單（JSON），
 * 確保產製的語音包與前端 buildQuestionSpeechSegments 規則完全同步。
 */
import { createServer } from 'vite'

const END_PUNCT = /[。？！?!；;：:]$/

function joinSegments(segments) {
  return segments
    .map((s) => {
      const trimmed = s.trim()
      if (!trimmed) return ''
      return END_PUNCT.test(trimmed) ? trimmed : `${trimmed}。`
    })
    .filter(Boolean)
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
    const { buildQuestionSpeechSegments } =
      await server.ssrLoadModule('/src/utils/tts.ts')

    const result = {}
    for (const subject of Object.values(subjects)) {
      if (subject.baseQuestionType === 'vocabulary') continue
      const items = []
      for (const question of subject.questions) {
        const segments = buildQuestionSpeechSegments(question)
        const text = joinSegments(segments)
        if (!text) continue
        items.push({ id: String(question.id), text })
      }
      if (items.length > 0) {
        result[subject.id] = items
      }
    }

    process.stdout.write(JSON.stringify(result))
  } finally {
    await server.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
