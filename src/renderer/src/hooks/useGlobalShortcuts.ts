import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { hasOpenModal, hasOtherOpenModal, isImeComposing, isTextInputTarget } from '../lib/shortcuts'
import { TABS, type Tab } from '../navigation/tabs'

interface UseGlobalShortcutsOptions {
  devGalleryOpen: boolean
  setDevGalleryOpen: Dispatch<SetStateAction<boolean>>
  isCommandOpen: boolean
  setIsCommandOpen: Dispatch<SetStateAction<boolean>>
  isShortcutsOpen: boolean
  setIsShortcutsOpen: Dispatch<SetStateAction<boolean>>
  commandDialogRef: RefObject<HTMLDialogElement | null>
  mockLocked: boolean
  onNavigateTab: (tab: Tab) => void
}

export function useGlobalShortcuts({
  devGalleryOpen,
  setDevGalleryOpen,
  isCommandOpen,
  setIsCommandOpen,
  isShortcutsOpen,
  setIsShortcutsOpen,
  commandDialogRef,
  mockLocked,
  onNavigateTab
}: UseGlobalShortcutsOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isImeComposing(e)) return

      if (
        import.meta.env.DEV &&
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'g'
      ) {
        if (mockLocked) return
        if (!hasOpenModal()) {
          e.preventDefault()
          setDevGalleryOpen((v) => !v)
        }
        return
      }

      if (devGalleryOpen) return

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        if (hasOtherOpenModal(commandDialogRef.current)) return
        if (!isCommandOpen && isTextInputTarget(e.target)) return
        e.preventDefault()
        setIsCommandOpen((prev) => !prev)
        return
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.length === 1 &&
        e.key >= '1' &&
        e.key <= String(TABS.length)
      ) {
        if (mockLocked) return
        if (isTextInputTarget(e.target) || hasOpenModal()) return
        const targetTab = TABS[Number(e.key) - 1]
        if (!targetTab) return
        e.preventDefault()
        onNavigateTab(targetTab.id)
        return
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '?' || e.key === '？')) {
        if (isTextInputTarget(e.target)) return
        if (!isShortcutsOpen && hasOpenModal()) return
        e.preventDefault()
        setIsShortcutsOpen((prev) => !prev)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    devGalleryOpen,
    setDevGalleryOpen,
    isCommandOpen,
    setIsCommandOpen,
    isShortcutsOpen,
    setIsShortcutsOpen,
    commandDialogRef,
    mockLocked,
    onNavigateTab
  ])
}
