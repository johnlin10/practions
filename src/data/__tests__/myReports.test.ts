import { hasNewUpdate } from '../myReports'
import type { Report } from '../feedback'

const at = (time: string) => new Date(`2026-12-13T${time}`)
const report = (created: string, updated: string) =>
  ({ createdAt: at(created), updatedAt: at(updated) }) as Report

describe('hasNewUpdate', () => {
  it('剛送出、還沒被處理的不算', () => {
    expect(hasNewUpdate(report('10:00:00', '10:00:00'), 0)).toBe(false)
  })

  it('處理過、還沒看過的算', () => {
    expect(hasNewUpdate(report('10:00:00', '12:00:00'), 0)).toBe(true)
  })

  it('上次看過之後才處理的算，之前處理的不算', () => {
    const seenAt = at('11:00:00').getTime()
    expect(hasNewUpdate(report('10:00:00', '12:00:00'), seenAt)).toBe(true)
    expect(hasNewUpdate(report('09:00:00', '10:30:00'), seenAt)).toBe(false)
  })
})
