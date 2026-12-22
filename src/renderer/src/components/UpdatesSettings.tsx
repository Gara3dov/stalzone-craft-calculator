import { useEffect, useState } from 'react'
import {
  UPDATES_ENABLED,
  type UpdateCheckResult,
  type UpdateState,
} from '../../../shared/update'
import { useI18n } from '../i18n'
import {
  dismissUpdatePrompt,
  loadUpdateAutoCheck,
  loadUpdateLastCheck,
  onUpdatePromptDismiss,
  saveUpdateAutoCheck,
  saveUpdateLastCheck,
} from '../updateClient'

function formatTimestamp(at: number, language: string): string {
  try {
    return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(at))
  } catch {
    return new Date(at).toLocaleString()
  }
}

export function UpdatesSettings(): React.JSX.Element {
  const i18n = useI18n()
  const { t } = i18n
  const [version, setVersion] = useState('')
  const [autoCheck, setAutoCheck] = useState<boolean>(() => loadUpdateAutoCheck())
  const [lastCheck, setLastCheck] = useState<number | null>(() => loadUpdateLastCheck())
  const [checking, setChecking] = useState(false)
  const [startingDownload, setStartingDownload] = useState(false)
  const [result, setResult] = useState<UpdateCheckResult | null>(null)
  const [updateState, setUpdateState] = useState<UpdateState>({ status: 'idle' })

  useEffect(() => {
    let active = true
    const api = window.api
    if (api?.getAppVersion) {
      void api
        .getAppVersion()
        .then((value) => {
          if (active && typeof value === 'string' && value) setVersion(value)
        })
        .catch(() => undefined)
    }
    if (api?.getUpdateState && api?.onUpdateState) {
      const apply = (state: UpdateState): void => {
        if (active) setUpdateState(state)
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
    }
    return () => {
      active = false
    }
  }, [])

  useEffect(
    () =>
      onUpdatePromptDismiss((dismissed) => {
        setResult((current) =>
          current?.status === 'available' && current.version === dismissed ? null : current
        )
      }),
    []
  )

  const handleCheck = async (): Promise<void> => {
    if (checking) return
    setResult(null)
    if (!UPDATES_ENABLED) {
      setResult({ status: 'disabled' })
      return
    }
    setChecking(true)
    try {
      const api = window.api
      if (!api?.checkForUpdates) {
        setResult({ status: 'error', error: 'unknown' })
        setLastCheck(saveUpdateLastCheck())
        return
      }
      const next = await api.checkForUpdates()
      setResult(next)
      if (next.status === 'up-to-date' || next.status === 'available' || next.status === 'error') {
        setLastCheck(saveUpdateLastCheck())
      }
    } catch {
      setResult({ status: 'error', error: 'unknown' })
      setLastCheck(saveUpdateLastCheck())
    } finally {
      setChecking(false)
    }
  }

  const handleDownload = async (): Promise<void> => {
    if (startingDownload) return
    setStartingDownload(true)
    try {
      const next = await window.api.downloadUpdate()
      setUpdateState(next)
    } catch {
      // Ошибку загрузки показывает существующее уведомление об обновлении.
    } finally {
      setStartingDownload(false)
    }
  }

  const handleDismiss = (availableVersion: string): void => {
    setResult(null)
    dismissUpdatePrompt(availableVersion)
  }

  const handleAutoCheckChange = (checked: boolean): void => {
    setAutoCheck(checked)
    saveUpdateAutoCheck(checked)
    void window.api?.setUpdateAutoCheck?.({ enabled: checked, startup: false }).catch(() => undefined)
  }

  const busy =
    checking || updateState.status === 'downloading' || updateState.status === 'installing'

  let status: React.JSX.Element | null = null
  if (checking) {
    status = (
      <p className="update-status" role="status">
        <span className="update-spinner" aria-hidden="true" />
        <span>{t.updateChecking}</span>
      </p>
    )
  } else if (result) {
    switch (result.status) {
      case 'disabled':
        status = <p className="update-status">{t.updateDisabledMessage}</p>
        break
      case 'dev':
        status = <p className="update-status">{t.updateDevMessage}</p>
        break
      case 'up-to-date':
        status = (
          <p className="update-status update-status-ok" role="status">
            {i18n.format(t.updateUpToDate, { version: result.version || version || '—' })}
          </p>
        )
        break
      case 'available':
        if (updateState.status === 'downloading') {
          const percent =
            typeof updateState.percent === 'number'
              ? Math.max(0, Math.min(100, Math.round(updateState.percent)))
              : undefined
          status = (
            <p className="update-status" role="status">
              {percent === undefined
                ? t.updateDownloading
                : i18n.format(t.updateDownloadingPercent, { percent })}
            </p>
          )
        } else if (updateState.status === 'installing') {
          status = (
            <p className="update-status" role="status">
              {t.updateInstalling}
            </p>
          )
        } else if (updateState.status === 'error' && updateState.error === 'download') {
          status = (
            <p className="update-status update-status-error" role="alert">
              {t.updateDownloadError}
            </p>
          )
        } else {
          status = (
            <div className="update-prompt" role="status">
              <span>{i18n.format(t.updateAvailable, { version: result.version })}</span>
              <div className="update-notice-actions">
                <button
                  type="button"
                  className="update-notice-primary"
                  disabled={startingDownload}
                  onClick={() => void handleDownload()}
                >
                  {t.updateNow}
                </button>
                <button
                  type="button"
                  className="update-notice-secondary"
                  onClick={() => handleDismiss(result.version)}
                >
                  {t.updateLater}
                </button>
              </div>
            </div>
          )
        }
        break
      case 'error':
        status = (
          <p className="update-status update-status-error" role="alert">
            {result.error === 'offline' ? t.updateCheckErrorOffline : t.updateCheckErrorUnknown}
          </p>
        )
        break
    }
  }

  return (
    <article className="card settings-card">
      <div className="settings-header">
        <h3>{t.updateSectionTitle}</h3>
      </div>
      <div className="update-meta">
        <span>{i18n.format(t.updateCurrentVersion, { version: version || '—' })}</span>
        {lastCheck && (
          <span>
            {i18n.format(t.updateLastChecked, {
              time: formatTimestamp(lastCheck, i18n.language),
            })}
          </span>
        )}
      </div>
      <div className="settings-actions">
        <button
          type="button"
          className="settings-save update-check-button"
          disabled={busy}
          onClick={() => void handleCheck()}
        >
          {checking && <span className="update-spinner" aria-hidden="true" />}
          <span>{t.updateCheckButton}</span>
        </button>
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={autoCheck}
            onChange={(event) => handleAutoCheckChange(event.target.checked)}
          />
          <span>{t.updateAutoCheck}</span>
        </label>
      </div>
      {status}
    </article>
  )
}
