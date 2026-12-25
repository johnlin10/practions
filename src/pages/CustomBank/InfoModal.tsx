import React, { useState } from 'react'
import Modal from '@/components/Modal/Modal'
import { CUSTOM_BANK_LIMITS, type CustomBank } from '@/schemas/custom-bank'
import Field from './Field'
import OfflineNote from './OfflineNote'
import { saveBank, useUnsavedGuard } from './utils'

/**
 * [component] InfoModal
 * 修改題庫的名稱或說明；每次開啟由外層換 key，內容從目前的值開始。
 */
function InfoModal({
  bank,
  field,
  open,
  offline,
  onClose,
}: {
  bank: CustomBank
  field: 'name' | 'description'
  open: boolean
  // 已同步的題庫目前離線，不能儲存
  offline: boolean
  onClose: () => void
}): React.ReactElement {
  const [value, setValue] = useState(bank[field])
  const [saving, setSaving] = useState(false)
  const label = field === 'name' ? '名稱' : '說明'
  const limit = CUSTOM_BANK_LIMITS[field]
  const confirmLeave = useUnsavedGuard(open && !saving && value !== bank[field])

  const close = async (): Promise<void> => {
    if (await confirmLeave()) onClose()
  }

  const save = async (): Promise<void> => {
    if (saving || offline) return
    setSaving(true)
    const saved = await saveBank(bank.id, () => ({ [field]: value }))
    setSaving(false)
    if (saved) onClose()
  }

  return (
    <Modal
      open={open}
      onClose={() => void close()}
      title={`修改${label}`}
      actions={
        <>
          <button
            type="submit"
            form="custom-bank-info"
            className="custom-bank-primary"
            disabled={saving || offline || (field === 'name' && !value.trim())}
          >
            {saving ? '儲存中' : '儲存'}
          </button>
          <button type="button" onClick={() => void close()}>
            取消
          </button>
        </>
      }
    >
      <form
        id="custom-bank-info"
        className="custom-bank-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label={label} note={`${value.length}/${limit}`}>
          {field === 'name' ? (
            <input
              type="text"
              className="custom-bank-input"
              aria-label={label}
              maxLength={limit}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          ) : (
            <textarea
              className="custom-bank-textarea"
              aria-label={label}
              rows={3}
              maxLength={limit}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
        {offline && <OfflineNote />}
      </form>
    </Modal>
  )
}

export default InfoModal
