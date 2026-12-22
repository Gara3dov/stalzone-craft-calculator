import { useEffect, useRef, useState } from 'react'
import type { UpdateState, UpdateStatus } from '../../../shared/update'
import { useI18n } from '../i18n'
import { dismissUpdatePrompt, onUpdatePromptDismiss, saveUpdateLastCheck } from '../updateClient'

export function UpdateNotice(): React.JSX.Element | null {
  const { t, format } = useI18n()
  const [update, setUpdate] = useState<UpdateState>({ status: 'idle' })
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null)
  const [dismissedError, setDismissedError] = useState(false)
  const [busy, setBusy] = useState(false)
  const prevStatus = useRef<UpdateStatus | null>(null)

  useEffect(() => {
    let active = true
    const api = window.api
    if (!api?.getUpdateState || !api?.onUpdateState) return
    const apply = (state: UpdateState): void => {
      if (!active) return
      const previous = prevStatus.current
      prevStatus.current = state.status
      if (
        previous === 'checking' &&
        (state.status === 'idle' ||
          state.status === 'available' ||
          (state.status === 'error' && state.error === 'check'))
      ) {
        saveUpdateLastCheck()
      }
      setUpdate(state)
      if (state.status === 'downloading' || state.status === 'installing') {
        setDismissedError(false)
      }
    }
    const unsubscribe = api.onUpdateState(apply)
    void api
      .getUpdateState()
      .then(apply)
      .catch(() => undefined)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => onUpdatePromptDismiss((version) => setDismissedVersion(version)), [])

  const version = update.version || ''

  const canDismissAvailable =
    update.status === 'available' && Boolean(version) && dismissedVersion !== version
  const canDismissError =
    update.status === 'error' && update.error === 'download' && !dismissedError

  useEffect(() => {
    if (!canDismissAvailable && !canDismissError) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (canDismissAvailable) {
        setDismissedVersion(version)
        dismissUpdatePrompt(version)
      } else if (canDismissError) {
        setDismissedError(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [canDismissAvailable, canDismissError, version])

  const startDownload = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const next = await window.api.downloadUpdate()
      setUpdate(next)
    } catch {
      setUpdate({ status: 'error', error: 'download', version })
    } finally {
      setBusy(false)
    }
  }

  if (update.status === 'available' && version && dismissedVersion !== version) {
    return (
      <aside className="update-notice" role="status" aria-live="polite">
        <span className="update-notice-text">
          {format(t.updateAvailable, { version })}
        </span>
        <div className="update-notice-actions">
          <button
            type="button"
            className="update-notice-primary"
            disabled={busy}
            onClick={() => void startDownload()}
          >
            {t.updateNow}
          </button>
          <button
            type="button"
            className="update-notice-secondary"
            onClick={() => {
              setDismissedVersion(version)
              dismissUpdatePrompt(version)
            }}
          >
            {t.updateLater}
          </button>
        </div>
      </aside>
    )
  }

  if (update.status === 'downloading') {
    const percent =
      typeof update.percent === 'number'
        ? Math.max(0, Math.min(100, Math.round(update.percent)))
        : undefined
    return (
      <aside className="update-notice update-notice-info" role="status" aria-live="polite">
        <span className="update-notice-text">
          {percent === undefined
            ? t.updateDownloading
            : format(t.updateDownloadingPercent, { percent })}
        </span>
      </aside>
    )
  }

  if (update.status === 'installing') {
    return (
      <aside className="update-notice update-notice-info" role="status" aria-live="polite">
        <span className="update-notice-text">{t.updateInstalling}</span>
      </aside>
    )
  }

  if (update.status === 'error' && update.error === 'download' && !dismissedError) {
    return (
      <aside className="update-notice update-notice-error" role="alert">
        <span className="update-notice-text">{t.updateDownloadError}</span>
        <div className="update-notice-actions">
          <button
            type="button"
            className="update-notice-primary"
            disabled={busy}
            onClick={() => void startDownload()}
          >
            {t.updateRetry}
          </button>
          <button
            type="button"
            className="update-notice-secondary"
            onClick={() => setDismissedError(true)}
          >
            {t.updateClose}
          </button>
        </div>
      </aside>
    )
  }

  return null
}
