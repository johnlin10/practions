import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { configDefaults, defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'
import {
  GUIDE_PATH,
  GUIDE_TITLE,
  GUIDE_DESCRIPTION,
  SHARE_GUIDE_PATH,
  SHARE_GUIDE_TITLE,
  SHARE_GUIDE_DESCRIPTION,
} from './src/pages/Guide/meta'
import {
  INSTALL_PATH,
  INSTALL_LEGACY_PATH,
  INSTALL_TITLE,
  INSTALL_DESCRIPTION,
} from './src/pages/Install/meta'
import {
  TRANSFER_PATH,
  TRANSFER_LEGACY_PATH,
  TRANSFER_TITLE,
  TRANSFER_DESCRIPTION,
  MOVE_PATH,
  MOVE_TITLE,
  MOVE_DESCRIPTION,
} from './src/pages/Transfer/meta'
import {
  LEARNING_PATH,
  LEARNING_LEGACY_PATH,
  LEARNING_TITLE,
  LEARNING_DESCRIPTION,
} from './src/pages/Learning/meta'
import {
  PRIVACY_PATH,
  PRIVACY_TITLE,
  PRIVACY_DESCRIPTION,
  TERMS_PATH,
  TERMS_TITLE,
  TERMS_DESCRIPTION,
} from './src/pages/Legal/meta'
import {
  BANK_PATH,
  BANK_TITLE,
  BANK_DESCRIPTION,
  bankTitle,
  bankDescription,
} from './src/pages/Bank/meta'
import { subjects } from './src/data/subjects'
import type { Question } from './src/types/questions'

const SITE = 'https://practions.app'
// 分享圖的網址：Beta 建置時設成 Beta 自己（見 package.json 的 deploy-beta），正式站還沒有的新圖在 Beta 也看得到
const OG_ORIGIN = process.env.OG_ORIGIN ?? SITE
const VIRTUAL_DEBUG_ID = 'virtual:debug-ui'
const RESOLVED_VIRTUAL_DEBUG_ID = `\0${VIRTUAL_DEBUG_ID}`
const DEBUG_ENTRY = path.resolve(__dirname, 'src/debug/index.tsx')

/**
 * 僅在本機開發（vite serve）或 Beta 建置（OG_ORIGIN=https://beta.practions.app）
 * 且本機存在 src/debug/index.tsx 時載入調試介面；正式站與測試環境一律回傳空實作，零程式碼進正式包。
 */
function debugUiPlugin(command: 'serve' | 'build'): Plugin {
  const isBeta = OG_ORIGIN === 'https://beta.practions.app'
  const enabled =
    (command === 'serve' || isBeta) &&
    !process.env.VITEST &&
    fs.existsSync(DEBUG_ENTRY)

  return {
    name: 'debug-ui',
    resolveId(id) {
      if (id === VIRTUAL_DEBUG_ID) return RESOLVED_VIRTUAL_DEBUG_ID
      return null
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_DEBUG_ID) return null
      if (!enabled) {
        return 'export const debugRoutes = []; export const DebugSettingsSection = null;'
      }
      return `export { debugRoutes, DebugSettingsSection } from ${JSON.stringify(DEBUG_ENTRY)};`
    },
  }
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  )

const breadcrumb = (...links: [string, string][]) =>
  `<nav>${links.map(([href, name]) => `<a href="${href}">${name}</a>`).join(' › ')}</nav>`

/** 題庫總覽的靜態內容：各題庫的連結 */
function bankListBody(): string {
  const items = Object.values(subjects)
    .map(
      (s) =>
        `<li><a href="${BANK_PATH}/${s.id}">${escapeHtml(s.name)}</a>（${s.questions.length} 題）</li>`,
    )
    .join('')
  return `<main class="prerender">${breadcrumb(['/', 'Practions'])}<h1>${BANK_TITLE}</h1><p>${escapeHtml(BANK_DESCRIPTION)}</p><ul>${items}</ul></main>`
}

const letter = (i: number) => String.fromCharCode(65 + i)

function questionHtml(q: Question): string {
  if (q.type === 'vocabulary')
    return `<li><span lang="en">${escapeHtml(q.english)}</span>：${escapeHtml(q.chinese)}</li>`
  if (q.type === 'true_false')
    return `<li><p>${escapeHtml(q.question)}</p><p>答案：${q.correctAnswer ? 'O' : 'X'}</p></li>`
  const answers =
    q.type === 'single_choice' ? [q.correctIndex] : q.correctIndexes
  // 圖片選項沒有文字
  const options = q.options
    .map((o) => `<li>${escapeHtml(o) || '（圖片）'}</li>`)
    .join('')
  return `<li><p>${escapeHtml(q.question)}</p><ol type="A">${options}</ol><p>答案：${answers.map(letter).join('、')}</p></li>`
}

/** 單一題庫的靜態內容：全部題目與答案 */
function bankBody(subject: (typeof subjects)[string]): string {
  return `<main class="prerender">${breadcrumb(['/', 'Practions'], [BANK_PATH, '題庫'])}<h1>${escapeHtml(subject.name)}</h1><p>${escapeHtml(bankDescription(subject))}</p><ol>${subject.questions.map(questionHtml).join('')}</ol></main>`
}

// 需要自己的標題與描述（分享連結預覽）的頁面
// legacyPath：舊網址也產生同一份 HTML（og:url 指向新網址），bot 不必跟著轉址就讀得到預覽；使用者打開後由 router 導向新網址
// body：放進 #root 的靜態內容，給不跑 JS 的搜尋引擎讀；React 載入後會整個換掉
// image：分享預覽圖（public/ 底下的路徑，由 `pnpm og-image` 產生），沒有就用全站的 og-image.png
const PAGES: {
  path: string
  legacyPath?: string
  title: string
  description: string
  body?: string
  image?: string
}[] = [
  { path: GUIDE_PATH, title: GUIDE_TITLE, description: GUIDE_DESCRIPTION },
  {
    path: SHARE_GUIDE_PATH,
    title: SHARE_GUIDE_TITLE,
    description: SHARE_GUIDE_DESCRIPTION,
  },
  {
    path: INSTALL_PATH,
    legacyPath: INSTALL_LEGACY_PATH,
    title: INSTALL_TITLE,
    description: INSTALL_DESCRIPTION,
  },
  {
    path: TRANSFER_PATH,
    legacyPath: TRANSFER_LEGACY_PATH,
    title: TRANSFER_TITLE,
    description: TRANSFER_DESCRIPTION,
  },
  { path: MOVE_PATH, title: MOVE_TITLE, description: MOVE_DESCRIPTION },
  {
    path: LEARNING_PATH,
    legacyPath: LEARNING_LEGACY_PATH,
    title: LEARNING_TITLE,
    description: LEARNING_DESCRIPTION,
  },
  {
    path: PRIVACY_PATH,
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
  },
  { path: TERMS_PATH, title: TERMS_TITLE, description: TERMS_DESCRIPTION },
  {
    path: BANK_PATH,
    title: BANK_TITLE,
    description: BANK_DESCRIPTION,
    body: bankListBody(),
  },
  ...Object.values(subjects).map((subject) => ({
    path: `${BANK_PATH}/${subject.id}`,
    title: bankTitle(subject),
    description: bankDescription(subject),
    body: bankBody(subject),
    image: `/og/${subject.id}.png`,
  })),
]

/**
 * 建置後為 PAGES 各複製一份 index.html（例如 guide/install.html），換上該頁的標題與描述，
 * 讓不跑 JS 的 bot（LINE、Facebook 等連結預覽）也讀得到。Firebase Hosting 需開啟 cleanUrls，
 * /guide/install 才會回傳這個檔案
 */
function pageHtml(): Plugin {
  return {
    name: 'page-html',
    apply: 'build',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'build')
      const ogImage = /(<meta property="og:image" content=")[^"]*/
      const index = fs
        .readFileSync(path.join(outDir, 'index.html'), 'utf-8')
        .replace(ogImage, `$1${OG_ORIGIN}/og-image.png`)
      fs.writeFileSync(path.join(outDir, 'index.html'), index)
      for (const {
        path: pagePath,
        legacyPath,
        title,
        description,
        body = '',
        image,
      } of PAGES) {
        let html = index
        const replacements: [RegExp, string][] = [
          [/<title>.*?<\/title>/, `<title>${title}</title>`],
          [/(<link rel="canonical" href=")[^"]*/, `$1${SITE}${pagePath}`],
          [/<div id="root"><\/div>/, `<div id="root">${body}</div>`],
          [
            ogImage,
            // 新題庫還沒產生分享圖時先沿用全站的
            image && fs.existsSync(path.join(outDir, image))
              ? `$1${OG_ORIGIN}${image}`
              : '$&',
          ],
          [/(<meta name="description" content=")[^"]*/, `$1${description}`],
          [/(<meta property="og:title" content=")[^"]*/, `$1${title}`],
          [
            /(<meta property="og:description" content=")[^"]*/,
            `$1${description}`,
          ],
          [
            /(<meta property="og:url" content="https:\/\/[^/"]+)\/"/,
            `$1${pagePath}"`,
          ],
        ]
        for (const [pattern, value] of replacements) {
          // index.html 的 meta 改過格式時直接中斷建置，避免默默產生沒換到的頁面
          if (!pattern.test(html))
            throw new Error(`page-html: 找不到 ${pattern}`)
          html = html.replace(pattern, value)
        }
        for (const filePath of [pagePath, legacyPath]) {
          if (!filePath) continue
          const file = path.join(outDir, `${filePath}.html`)
          fs.mkdirSync(path.dirname(file), { recursive: true })
          fs.writeFileSync(file, html)
        }
      }
      // sitemap：首頁加上 PAGES 的新網址，讓搜尋引擎找得到各題庫
      const urls = ['/', ...PAGES.map((p) => p.path)]
        .map((p) => `<url><loc>${SITE}${p}</loc></url>`)
        .join('')
      fs.writeFileSync(
        path.join(outDir, 'sitemap.xml'),
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`,
      )
    },
  }
}

// Service Worker 預先快取的檔案：assets/ 全部（程式、樣式、字型），加上這些根目錄檔案
// index.html 在快取清單裡寫成 /（Firebase Hosting 的 cleanUrls 會把 /index.html 導向 /）
const PRECACHE_ROOT_FILES = [
  'index.html',
  'theme.css',
  'splash.png',
  'manifest.json',
]

/**
 * 建置後把預先快取清單與版本寫進 build/sw.js（原始檔在 public/sw.js）
 * 版本是清單內所有檔案內容的 hash：任何檔案有變，sw.js 就跟著變，瀏覽器才會發現新版
 */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'build')
      const files = [
        ...PRECACHE_ROOT_FILES,
        ...fs
          .readdirSync(path.join(outDir, 'assets'))
          .map((f) => `assets/${f}`),
      ].sort()
      const hash = createHash('sha256')
      for (const file of files)
        hash.update(fs.readFileSync(path.join(outDir, file)))
      const version = hash.digest('hex').slice(0, 12)
      const appVersion = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'),
      ).version

      const swFile = path.join(outDir, 'sw.js')
      let sw = fs.readFileSync(swFile, 'utf-8')
      const replacements: [RegExp, string][] = [
        [/const VERSION = 'dev'/, `const VERSION = '${version}'`],
        [
          /const APP_VERSION = 'dev'/,
          `const APP_VERSION = ${JSON.stringify(appVersion)}`,
        ],
        [
          /const PRECACHE = \[\]/,
          `const PRECACHE = ${JSON.stringify(
            files.map((f) => (f === 'index.html' ? '/' : `/${f}`)),
          )}`,
        ],
      ]
      for (const [pattern, value] of replacements) {
        // sw.js 的寫法改過時直接中斷建置，避免部署出沒有清單的 Service Worker
        if (!pattern.test(sw))
          throw new Error(`service-worker: 找不到 ${pattern}`)
        sw = sw.replace(pattern, value)
      }
      fs.writeFileSync(swFile, sw)
    },
  }
}

/**
 * 讀取 git 中標題以 v*.*.* 開頭的提交，作為設定頁的更新紀錄（新到舊）
 * 在 dev 啟動與 build 時執行一次；需在 git repo 中建置
 */
function readChangelog(): ChangelogEntry[] {
  // 以 \x1f 分隔欄位、\x1e 分隔提交，避免與提交內容衝突
  const log = execSync(
    'git log --format=%h%x1f%ad%x1f%s%x1f%b%x1e --date=short',
    {
      encoding: 'utf-8',
    },
  )
  const entries: ChangelogEntry[] = []
  for (const record of log.split('\x1e')) {
    const [hash, date, subject, body = ''] = record.trim().split('\x1f')
    const match = subject?.match(
      /^(v\d+\.\d+\.\d+(?: (?:Alpha|Beta)(?: \d+)?)?)[\s：:]*(.*)$/,
    )
    if (!match) continue
    entries.push({
      hash,
      date,
      version: match[1],
      title: match[2],
      // 移除 Co-Authored-By 等署名行
      body: body
        .replace(/^(Co-Authored-By|Claude-Session|🤖 Generated with).*$/gim, '')
        .trim(),
    })
  }
  // 最新一則是 Beta（Beta 站）時列出全部；正式站只列出正式版
  const isBeta = ({ version }: ChangelogEntry): boolean =>
    /Alpha|Beta/.test(version)
  return entries.length > 0 && isBeta(entries[0])
    ? entries
    : entries.filter((entry) => !isBeta(entry))
}

// PostCSS 節點只用到這幾個欄位（postcss 是 Vite 的相依套件，專案沒有直接安裝，不引用它的型別）
interface CssNode {
  type: string
  name?: string
  params?: string
  parent?: CssNode
}
interface CssRule extends CssNode {
  selectors: string[]
  before(node: CssAtRule): void
  clone(overrides: { selectors: string[] }): CssRule
}
interface CssAtRule extends CssNode {
  name: string
  params: string
  append(node: CssRule): void
}

/**
 * 所有 :hover 樣式包進 @media (hover: hover)，只在有滑鼠的裝置生效。
 * 手機點一下後 :hover 會留在點的位置，換題後新的按鈕剛好在同一處就會呈現 hover 樣式。
 * 包在原位置，規則的先後順序與權重都不變；已經寫在 (hover: hover) 裡的不重複包
 */
const hoverOnlyWithPointer = {
  postcssPlugin: 'hover-only-with-pointer',
  Rule(
    rule: CssRule,
    {
      AtRule,
    }: { AtRule: new (opts: { name: string; params: string }) => CssAtRule },
  ) {
    const hover = rule.selectors.filter((s) => s.includes(':hover'))
    if (hover.length === 0) return
    for (let p = rule.parent; p; p = p.parent)
      if (p.name === 'media' && /hover:\s*hover/.test(p.params ?? '')) return
    const media = new AtRule({ name: 'media', params: '(hover: hover)' })
    rule.before(media)
    const rest = rule.selectors.filter((s) => !s.includes(':hover'))
    if (rest.length === 0) {
      media.append(rule)
    } else {
      media.append(rule.clone({ selectors: hover }))
      rule.selectors = rest
    }
  },
}

export default defineConfig(({ command }) => ({
  plugins: [react(), debugUiPlugin(command), pageHtml(), serviceWorker()],
  css: {
    postcss: { plugins: [hoverOnlyWithPointer] },
  },
  define: {
    __CHANGELOG__: JSON.stringify(readChangelog()),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'build', // 沿用 build/，firebase.json 不需要改
  },
  server: {
    port: 3000,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    // tests/ 是 Firestore 規則測試，只在模擬器裡跑（pnpm test:rules）
    exclude: process.env.FIRESTORE_EMULATOR_HOST
      ? configDefaults.exclude
      : [...configDefaults.exclude, 'tests/**'],
  },
}))
