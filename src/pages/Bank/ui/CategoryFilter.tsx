import React from 'react'

interface CategoryFilterProps {
  categories: { name: string; count: number }[]
  // 不顯示的分類
  hidden: ReadonlySet<string>
  onChange: (hidden: ReadonlySet<string>) => void
}

/**
 * [component] CategoryFilter
 * 可複選的分類下拉選單，以原生 <details> 實作；題庫的分類不固定，記錄「不顯示」的才會預設全選
 */
function CategoryFilter({
  categories,
  hidden,
  onChange,
}: CategoryFilterProps): React.ReactElement {
  const shown = categories.filter(({ name }) => !hidden.has(name))
  const all = shown.length === categories.length

  const toggle = (name: string): void => {
    const next = new Set(hidden)
    if (!next.delete(name)) next.add(name)
    onChange(next)
  }

  return (
    <details className="category-filter">
      <summary>
        <span>
          {all
            ? '全部分類'
            : shown.map(({ name }) => name).join('、') || '未選擇分類'}
        </span>
        <span className="material-symbols-rounded" aria-hidden="true">
          expand_more
        </span>
      </summary>
      <div className="category-filter-list">
        <Row
          label="全選"
          checked={all}
          mixed={!all && shown.length > 0}
          onChange={() =>
            onChange(new Set(all ? categories.map(({ name }) => name) : []))
          }
        />
        {categories.map(({ name, count }) => (
          <Row
            key={name}
            label={name}
            count={count}
            checked={!hidden.has(name)}
            onChange={() => toggle(name)}
          />
        ))}
      </div>
    </details>
  )
}

function Row({
  label,
  count,
  checked,
  mixed = false,
  onChange,
}: {
  label: string
  count?: number
  checked: boolean
  mixed?: boolean
  onChange: () => void
}): React.ReactElement {
  return (
    <label className={checked || mixed ? 'on' : undefined}>
      <input
        type="checkbox"
        className="visually-hidden"
        checked={checked}
        ref={(el) => {
          if (el) el.indeterminate = mixed
        }}
        onChange={onChange}
      />
      <span className="material-symbols-rounded" aria-hidden="true">
        {checked
          ? 'check_box'
          : mixed
            ? 'indeterminate_check_box'
            : 'check_box_outline_blank'}
      </span>
      <span>{label}</span>
      {count !== undefined && <small>{count}</small>}
    </label>
  )
}

export default CategoryFilter
