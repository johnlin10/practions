// 產生社群分享封面圖：全站的 public/og-image.png，以及各題庫的 public/og/<id>.png
// 用 Chrome 無頭模式截 scripts/og-image.html；題庫清單直接讀 src/data/subjects.ts
// build-deploy 與 deploy-beta 部署前都會先跑一次，新增題庫或題數變了不會漏；字型用本機檔案，內容沒變時圖檔也完全一樣
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { runnerImport } from 'vite'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const root = path.resolve(import.meta.dirname, '..')
const template = `file://${root}/scripts/og-image.html`

function shoot(out, query = '') {
  execFileSync(CHROME, [
    '--headless',
    // 用 CPU 繪製、固定色彩設定：GPU 畫漸層每次會有細微雜訊，圖檔就會每次都不一樣
    '--disable-gpu',
    '--force-color-profile=srgb',
    '--hide-scrollbars',
    '--allow-file-access-from-files',
    '--virtual-time-budget=5000',
    '--window-size=1200,630',
    `--screenshot=${path.join(root, out)}`,
    template + query,
  ])
  console.log(out)
}

const { module } = await runnerImport(path.join(root, 'src/data/subjects.ts'))

const fontsDir = path.join(root, 'src/assets/fonts')
fs.copyFileSync(
  path.join(fontsDir, 'fonts.scss'),
  path.join(fontsDir, 'og-fonts.css'),
)
try {
  shoot('public/og-image.png')
  fs.mkdirSync(path.join(root, 'public/og'), { recursive: true })
  for (const subject of Object.values(module.subjects)) {
    const count = subject.questions.length
    const detail =
      subject.baseQuestionType === 'vocabulary'
        ? `${count} 個單字・英中對照`
        : `${count} 題・每題附答案`
    shoot(
      `public/og/${subject.id}.png`,
      `?${new URLSearchParams({ name: subject.name, detail })}`,
    )
  }
} finally {
  fs.rmSync(path.join(fontsDir, 'og-fonts.css'))
}
