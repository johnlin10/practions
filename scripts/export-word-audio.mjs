/** 匯出要產生語音的單字（JSON：檔案路徑 → 單字）：官方單字題庫與 common-words.txt。 */
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const server = await createServer({
  logLevel: 'silent',
  server: { middlewareMode: true },
  appType: 'custom',
})
try {
  const { subjects } = await server.ssrLoadModule('/src/data/subjects.ts')
  const { wordAudioPath } = await server.ssrLoadModule(
    '/src/utils/word-audio-path.ts',
  )
  const official = Object.values(subjects).flatMap((subject) =>
    subject.questions.flatMap((q) =>
      q.type === 'vocabulary' ? [q.english] : [],
    ),
  )
  const common = readFileSync(
    new URL('common-words.txt', import.meta.url),
    'utf8',
  )
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
  const result = {}
  for (const word of [...official, ...common]) {
    const path = wordAudioPath(word)
    if (path) result[path] ??= word
  }
  await new Promise((resolve) =>
    process.stdout.write(JSON.stringify(result), resolve),
  )
} finally {
  await server.close()
}
