import React, { useEffect, useRef } from 'react'

interface FieldProps {
  label: string
  // 右側的小字：字數或補充說明
  note?: string
  error?: string
  children: React.ReactNode
}

/**
 * [component] Field
 * 自訂題庫表單的一個欄位：標籤、右側小字、內容與錯誤訊息
 */
function Field({
  label,
  note,
  error,
  children,
}: FieldProps): React.ReactElement {
  const errorRef = useRef<HTMLParagraphElement>(null)
  // 按鈕固定在畫面底部，有問題的欄位可能不在畫面上
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center' })
  }, [error])

  return (
    <div className="custom-bank-field">
      <div className="custom-bank-label">
        {label}
        {note && <span>{note}</span>}
      </div>
      {children}
      {error && (
        <p ref={errorRef} className="custom-bank-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default Field
