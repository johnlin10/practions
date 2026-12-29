import React from 'react'
import { CUSTOM_BANK_LIMITS } from '@/schemas/custom-bank'
import Field from './Field'

interface CategoryFieldProps {
  value: string
  // 題庫裡已經用過的分類
  categories: string[]
  error?: string
  onChange: (value: string) => void
}

/**
 * [component] CategoryField
 * 題目或單字的分類：輸入新的名稱，或點選題庫裡已經用過的分類（再點一次取消）
 */
function CategoryField({
  value,
  categories,
  error,
  onChange,
}: CategoryFieldProps): React.ReactElement {
  return (
    <Field label="分類" note="選填" error={error}>
      <input
        type="text"
        className="custom-bank-input"
        aria-label="分類"
        placeholder={categories.length > 0 ? '輸入或選擇分類' : '例如：概念'}
        autoComplete="off"
        maxLength={CUSTOM_BANK_LIMITS.category}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {categories.length > 0 && (
        <div
          className="custom-bank-categories"
          role="group"
          aria-label="已使用的分類"
        >
          {categories.map((name) => {
            const on = name === value.trim()
            return (
              <button
                key={name}
                type="button"
                className={on ? 'on' : undefined}
                aria-pressed={on}
                onClick={() => onChange(on ? '' : name)}
              >
                {name}
              </button>
            )
          })}
        </div>
      )}
    </Field>
  )
}

export default CategoryField
