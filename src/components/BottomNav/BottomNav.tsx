import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useLocation, Link } from 'react-router-dom'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useEnrollment, useEnrollmentReady } from '@/data/enrollmentStore'
import { useAuth } from '@/data/authStore'
import ChristmasSnow from '@/components/ChristmasSnow/ChristmasSnow'
import './BottomNav.scss'

interface NavigationLink {
  path: string
  label: string
  icon: string
  active: boolean
  index: number
}

/**
 * [component] BottomNav component
 * 底部導航欄：三群組浮島（[首頁] [測驗｜練習｜題庫 或 開始練習] [個人]）
 */
function BottomNav(): React.ReactElement {
  const pathname = useLocation().pathname
  const [showNavigate, setShowNavigate] = useState<boolean>(false)
  const enrollment = useEnrollment()
  const ready = useEnrollmentReady()
  const hasEnrolled = enrollment.enrolled.length > 0
  const auth = useAuth()
  // 頭像載入失敗時退回原本的圖示（換頭像網址時重試）
  const [failedAvatar, setFailedAvatar] = useState<string>()
  const avatar =
    auth.status === 'signed-in' && auth.photoURL !== failedAvatar
      ? auth.photoURL
      : undefined

  const links = useMemo(
    () => ({
      home: {
        path: '/',
        label: '首頁',
        icon: 'home',
        active: pathname === '/',
        index: 0,
      },
      workspace: [
        {
          path: '/quiz',
          label: '測驗',
          icon: 'assignment_turned_in',
          active:
            pathname.includes('/quiz') ||
            pathname.startsWith('/history') ||
            pathname.startsWith('/pvqc'),
          index: 1,
        },
        {
          path: '/practice',
          label: '練習',
          icon: 'exercise',
          active: pathname.startsWith('/practice'),
          index: 2,
        },
        {
          path: '/bank',
          label: '題庫',
          icon: 'library_books',
          active: pathname.includes('/bank'),
          index: 3,
        },
      ],
      me: {
        path: '/me',
        label: '個人',
        icon: 'person',
        active:
          pathname.startsWith('/me') ||
          pathname.startsWith('/settings') ||
          pathname.startsWith('/admin'),
        index: 4,
      },
    }),
    [pathname],
  )

  const allLinks: NavigationLink[] = [links.home, ...links.workspace, links.me]
  const activeIndex = allLinks.find((link) => link.active)?.index ?? -1

  const slideTo = useSlideNavigate()

  const switchTab = (
    event: React.MouseEvent,
    path: string,
    index: number,
  ): void => {
    if (index === activeIndex) return
    event.preventDefault()
    slideTo(path, index > activeIndex ? 'tab-forward' : 'tab-back')
  }

  useEffect(() => {
    const hideNavigatePaths = [
      '/quiz/',
      '/history/',
      '/practice/history/',
      '/bank/',
      '/guide/',
      '/onboarding',
      '/subjects',
    ]
    if (hideNavigatePaths.some((path) => pathname.startsWith(path))) {
      setShowNavigate(false)
    } else {
      setShowNavigate(true)
    }
  }, [pathname])

  // 題庫是往下滑的長清單：往下捲時收起導覽列讓出空間，往上捲就回來
  const [scrollHidden, setScrollHidden] = useState<boolean>(false)
  useEffect(() => {
    setScrollHidden(false)
    if (pathname !== '/bank') return
    let last = window.scrollY
    const onScroll = (): void => {
      const y = window.scrollY
      const delta = y - last
      // 忽略細小抖動（含 iOS 回彈）
      if (Math.abs(delta) < 8) return
      last = y
      setScrollHidden(delta > 0 && y > 120)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [pathname])
  const visible = showNavigate && !scrollHidden

  const startTarget = enrollment.onboardingCompleted
    ? '/onboarding?mode=pick'
    : '/onboarding'
  const navRef = useRef<HTMLElement>(null)
  const linksRef = useRef<HTMLDivElement>(null)
  const snowLayoutKey = `${ready ? 1 : 0}-${hasEnrolled ? 1 : 0}-${activeIndex}`

  return (
    <nav
      ref={navRef}
      className={`navigate${visible ? ' show' : ''}`}
      aria-label="主要導覽"
      aria-hidden={!visible}
      // @ts-expect-error React 18 型別尚未內建 inert 屬性
      inert={!visible ? '' : undefined}
    >
      <div className="navigate-edge" aria-hidden="true" />
      <div ref={linksRef} className="navigate-links">
        {/* 左群組：首頁 */}
        <div className="nav-group single">
          <Link
            className="no-style"
            data-active={links.home.active}
            aria-current={links.home.active ? 'page' : undefined}
            to={links.home.path}
            onClick={(event) =>
              switchTab(event, links.home.path, links.home.index)
            }
          >
            <span className="material-symbols-rounded fill" aria-hidden="true">
              {links.home.icon}
            </span>
            <span className="navigate-label">{links.home.label}</span>
          </Link>
        </div>

        {/* 中群組：尚未加入題庫時為「開始練習」大按鈕；已加入時為「測驗｜練習｜題庫」 */}
        <div className="nav-group workspace">
          {!ready ? (
            <div className="nav-loading" aria-busy="true" aria-label="載入中">
              <span className="nav-loading-dot" />
            </div>
          ) : hasEnrolled ? (
            links.workspace.map((link) => (
              <Link
                key={link.path}
                className="no-style"
                data-active={link.active}
                aria-current={link.active ? 'page' : undefined}
                to={link.path}
                onClick={(event) => switchTab(event, link.path, link.index)}
              >
                <span
                  className="material-symbols-rounded fill"
                  aria-hidden="true"
                >
                  {link.icon}
                </span>
                <span className="navigate-label">{link.label}</span>
              </Link>
            ))
          ) : (
            <Link
              className="no-style nav-start-btn"
              to={startTarget}
              onClick={(event) => {
                event.preventDefault()
                slideTo(startTarget, 'jump')
              }}
            >
              <span
                className="material-symbols-rounded fill"
                aria-hidden="true"
              >
                play_arrow
              </span>
              <span className="nav-start-label">開始練習</span>
            </Link>
          )}
        </div>

        {/* 右群組：個人 */}
        <div className="nav-group single">
          <Link
            className="no-style"
            data-active={links.me.active}
            aria-current={links.me.active ? 'page' : undefined}
            to={links.me.path}
            onClick={(event) => switchTab(event, links.me.path, links.me.index)}
          >
            {avatar ? (
              <img
                className="navigate-avatar"
                src={avatar}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setFailedAvatar(avatar)}
              />
            ) : (
              <span
                className="material-symbols-rounded fill"
                aria-hidden="true"
              >
                {links.me.icon}
              </span>
            )}
            <span className="navigate-label">{links.me.label}</span>
          </Link>
        </div>
      </div>
      <ChristmasSnow
        navRef={navRef}
        linksRef={linksRef}
        showNavigate={showNavigate}
        visible={visible}
        layoutKey={snowLayoutKey}
      />
    </nav>
  )
}

export default BottomNav
