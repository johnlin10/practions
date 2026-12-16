import React, { useEffect, useRef, useState } from 'react'
import Modal from '@/components/Modal/Modal'
import { TermsContent } from './Terms'
import { PrivacyContent } from './Privacy'
import './Legal.scss'

export type LegalDoc = 'terms' | 'privacy'

const TITLES: Record<LegalDoc, string> = {
  terms: '服務條款',
  privacy: '隱私權政策',
}

/**
 * [component] LegalSheet
 * 從底部滑上來的條款／隱私權政策，不離開目前畫面（新手引導的進度不會被打斷）。
 * 服務條款裡的「隱私權政策」連結直接在同一個視窗切換。
 */
function LegalSheet({
  doc,
  onChange,
  onClose,
}: {
  doc: LegalDoc | null
  onChange: (doc: LegalDoc) => void
  onClose: () => void
}): React.ReactElement {
  // 關閉動畫播放時 doc 已經是 null，內容先留著
  const [last, setLast] = useState<LegalDoc>('terms')
  if (doc && doc !== last) setLast(doc)
  const shown = doc ?? last
  const bodyRef = useRef<HTMLDivElement>(null)
  // 換文件時回到最上面
  useEffect(() => {
    bodyRef.current?.scrollTo(0, 0)
  }, [shown])

  return (
    <Modal
      open={doc !== null}
      onClose={onClose}
      title={TITLES[shown]}
      className="legal-sheet"
      actions={
        <button type="button" onClick={onClose}>
          關閉
        </button>
      }
    >
      <div ref={bodyRef} className="page-container legal-sheet-body">
        {shown === 'terms' ? (
          <TermsContent
            privacyLink={
              <a
                href="/settings/privacy"
                onClick={(e) => {
                  e.preventDefault()
                  onChange('privacy')
                }}
              >
                隱私權政策
              </a>
            }
          />
        ) : (
          <PrivacyContent />
        )}
      </div>
    </Modal>
  )
}

export default LegalSheet
