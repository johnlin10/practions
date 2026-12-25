import React, { useState } from 'react'
import Modal from '@/components/Modal/Modal'
import { resolveConflict, type CloudBank } from '@/data/customBankSync'
import type { CustomBank } from '@/schemas/custom-bank'
import { showAlert } from '@/utils/dialog'

interface ConflictModalProps {
  bank: CustomBank
  // 帳號裡的那一份
  cloud: CloudBank
  open: boolean
  onClose: () => void
}

const formatTime = (time: number): string =>
  new Date(time).toLocaleString('zh-TW', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

/**
 * [component] ConflictModal
 * 這台裝置與其他裝置都改過同一個題庫，選擇要保留哪一份
 */
function ConflictModal({
  bank,
  cloud,
  open,
  onClose,
}: ConflictModalProps): React.ReactElement {
  const [keep, setKeep] = useState<'local' | 'cloud'>('local')
  const [saving, setSaving] = useState(false)
  const unit = bank.kind === 'vocabulary' ? '個單字' : '題'
  const choices = [
    {
      value: 'local',
      title: '這台裝置',
      at: bank.updatedAt,
      count: bank.questions.length,
    },
    {
      value: 'cloud',
      title: '其他裝置',
      at: cloud.updatedAt,
      count: cloud.count,
    },
  ] as const

  const apply = async (): Promise<void> => {
    setSaving(true)
    try {
      await resolveConflict(bank.id, keep)
      onClose()
    } catch (error) {
      console.error('[ConflictModal] 選擇版本失敗：', error)
      void showAlert('兩個版本都沒有變動，請確認網路後再試一次。', {
        title: '無法套用選擇',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="這個題庫已在其他裝置修改"
      actions={
        <>
          <button
            type="button"
            className="custom-bank-primary"
            disabled={saving}
            onClick={() => void apply()}
          >
            保留選擇的版本
          </button>
          <button type="button" disabled={saving} onClick={onClose}>
            稍後決定
          </button>
        </>
      }
    >
      <div className="custom-bank-form">
        <p>請選擇要保留的版本。未保留的修改將無法復原。</p>
        <div
          className="custom-bank-group"
          role="radiogroup"
          aria-label="要保留的版本"
        >
          {choices.map(({ value, title, at, count }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={keep === value}
              className="custom-bank-row"
              onClick={() => setKeep(value)}
            >
              <span
                className={`material-symbols-rounded custom-bank-icon${keep === value ? ' on' : ''}`}
                aria-hidden="true"
              >
                {keep === value
                  ? 'radio_button_checked'
                  : 'radio_button_unchecked'}
              </span>
              <span className="custom-bank-row-main">
                <strong>{title}</strong>
                <span className="custom-bank-meta">
                  {formatTime(at)} · {count} {unit}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

export default ConflictModal
