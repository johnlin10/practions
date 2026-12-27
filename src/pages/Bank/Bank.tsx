import React from 'react'
import { Navigate, useMatch, useOutlet } from 'react-router-dom'
import './Bank.scss'

import SingleBank from './ui/SingleBank'
import { findSubject } from '../../data/subjects'
import {
  useActiveSubject,
  useEnrollment,
  useEnrollmentReady,
} from '@/data/enrollmentStore'
import { isCustomBankId } from '@/schemas/custom-bank'
import { usePreview } from '@/data/customBankStore'
import { usePageMeta } from '@/hooks/usePageMeta'
import {
  BANK_TITLE,
  BANK_DESCRIPTION,
  bankTitle,
  bankDescription,
} from './meta'

/**
 * [page] Bank page
 * 題庫頁面：
 * - 直連 /bank/:subjectId 時，直接呈現該題庫（SEO／分享／管理員連結不攔截）
 * - 透過底部導覽 /bank 進入時，直接顯示當前題庫的題目瀏覽畫面
 */
function Bank(): React.ReactElement {
  const outlet = useOutlet()
  const enrollmentReady = useEnrollmentReady()
  const enrollment = useEnrollment()
  const activeSubject = useActiveSubject()

  const openedId = useMatch('/bank/:subjectId')?.params.subjectId
  // 打開分享連結時，讀到題庫後要更新標題
  usePreview()
  const opened = findSubject(openedId ?? '')
  usePageMeta(
    opened
      ? bankTitle(opened)
      : openedId
        ? isCustomBankId(openedId)
          ? '分享的題庫｜Practions'
          : '找不到題庫｜Practions'
        : activeSubject
          ? bankTitle(activeSubject)
          : BANK_TITLE,
    opened
      ? bankDescription(opened)
      : activeSubject && !openedId
        ? bankDescription(activeSubject)
        : BANK_DESCRIPTION,
  )

  // 直連 /bank/:subjectId：直接放行，不被 Onboarding 攔截
  if (outlet) return outlet

  if (!enrollmentReady) {
    return (
      <div className="page">
        <div className="page-container">
          <h1>題庫</h1>
        </div>
      </div>
    )
  }

  if (!activeSubject) {
    return (
      <Navigate
        to={
          enrollment.onboardingCompleted
            ? '/onboarding?mode=pick'
            : '/onboarding'
        }
        replace
      />
    )
  }

  return (
    <SingleBank key={activeSubject.id} embeddedSubjectId={activeSubject.id} />
  )
}

export default Bank
