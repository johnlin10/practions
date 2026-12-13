import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { Report } from '@/data/feedback'
import Admin from './Admin'

const auth = vi.hoisted(() => ({
  status: 'signed-in' as 'signed-in' | 'guest',
  uid: 'TyiEnka3nzYShreb93mlfWBmGUG2',
}))
vi.mock('@/data/authStore', () => ({ useAuth: () => auth }))

const cloud = vi.hoisted(() => ({
  watchAllReports: vi.fn(),
  getNicknames: vi.fn(),
  updateReport: vi.fn(),
  deleteReport: vi.fn(),
}))
vi.mock('@/data/cloud', () => cloud)

// jsdom 沒有 <dialog> 的 showModal
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  this.open = true
}

const report = (id: string, extra: Partial<Report>): Report => ({
  id,
  uid: 'alice',
  category: 'question',
  issue: '',
  message: `內容 ${id}`,
  page: '/bank/ail',
  subjectId: '',
  questionId: '',
  version: '3.22.0',
  device: 'iPhone · Safari · 瀏覽器',
  answer: '',
  expected: '',
  status: 'new',
  reply: '',
  createdAt: new Date('2026-12-13T10:00:00'),
  updatedAt: new Date('2026-12-13T10:00:00'),
  ...extra,
})

function renderAdmin() {
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <Routes>
        <Route path="/admin" element={<Admin />} />
        <Route path="/" element={<p>首頁</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  auth.status = 'signed-in'
  auth.uid = 'TyiEnka3nzYShreb93mlfWBmGUG2'
  cloud.watchAllReports.mockImplementation((onChange) => {
    onChange([
      report('a', {
        status: 'new',
        message: '第 3 題答案錯了',
        issue: 'answer',
        answer: 'B',
        expected: 'A',
      }),
      report('b', { status: 'done', uid: 'bob', reply: '已修正' }),
    ])
    return () => {}
  })
  cloud.getNicknames.mockResolvedValue(new Map([['alice', '小愛']]))
  cloud.updateReport.mockResolvedValue(undefined)
})

it('不是管理員就導回首頁', () => {
  auth.uid = 'someone'
  renderAdmin()
  expect(screen.getByText('首頁')).toBeTruthy()
  expect(cloud.watchAllReports).not.toHaveBeenCalled()
})

it('依階段篩選，預設只看新案件', async () => {
  renderAdmin()
  expect(await screen.findByText('第 3 題答案錯了')).toBeTruthy()
  expect(screen.queryByText('內容 b')).toBeNull()
  expect(screen.getByRole('button', { name: '新案件 1' })).toBeTruthy()
  expect(await screen.findByText(/小愛/)).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '全部 2' }))
  expect(screen.getByText('內容 b')).toBeTruthy()
  // 沒設定暱稱的顯示 uid 前幾碼
  expect(screen.getByText(/未設定暱稱 · bob/)).toBeTruthy()
})

it('改階段、寫回覆後儲存', async () => {
  renderAdmin()
  fireEvent.click(await screen.findByText('第 3 題答案錯了'))
  expect(screen.getByText('iPhone · Safari · 瀏覽器')).toBeTruthy()
  // 問題種類與同學作答
  expect(screen.getAllByText('題目有誤 · 答案有誤').length).toBeGreaterThan(0)
  expect(screen.getByText('同學作答').nextSibling?.textContent).toBe('B')
  expect(screen.getByText('題庫答案').nextSibling?.textContent).toBe('A')

  const save = screen.getByRole('button', { name: '儲存' })
  expect((save as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: '已完成' }))
  fireEvent.change(screen.getByLabelText('回覆'), {
    target: { value: '  已修正，謝謝！ ' },
  })
  expect((save as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(save)
  // 雲端模組是動態載入的，等它跑完
  await waitFor(() =>
    expect(cloud.updateReport).toHaveBeenCalledWith('a', {
      status: 'done',
      reply: '已修正，謝謝！',
    }),
  )
})
