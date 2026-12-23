import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  AUCTION_REGIONS,
  AUCTION_REGISTRATION_URL,
  DEFAULT_AUCTION_REGION,
  PRICE_SERVER_URL,
  type AuctionPriceSourceMode,
  type AuctionRegion,
  type AuctionSettingsView,
} from '../../../shared/auction'
import {
  UI_SCALE_VALUES,
  type UiDensity,
  type UiScale,
} from '../../../shared/uiPreferences'
import { describeAuctionError } from '../auction'
import { useI18n } from '../i18n'
import { UpdatesSettings } from './UpdatesSettings'

interface SettingsViewProps {
  uiScale: UiScale
  uiDensity: UiDensity
  onChangeUiScale: (scale: UiScale) => void
  onChangeUiDensity: (density: UiDensity) => void
  onSaved?: () => void
  onOpenHelp?: () => void
}

export function SettingsView({
  uiScale,
  uiDensity,
  onChangeUiScale,
  onChangeUiDensity,
  onSaved,
  onOpenHelp,
}: SettingsViewProps): React.JSX.Element {
  const i18n = useI18n()
  const { t } = i18n
  const [settings, setSettings] = useState<AuctionSettingsView | null>(null)
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [region, setRegion] = useState<AuctionRegion>(DEFAULT_AUCTION_REGION)
  const [demoMode, setDemoMode] = useState(false)
  const [priceSource, setPriceSource] = useState<AuctionPriceSourceMode>('server')
  const [serverUrl, setServerUrl] = useState(PRICE_SERVER_URL)
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [saved, setSaved] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const applyView = (view: AuctionSettingsView): void => {
    setSettings(view)
    setClientId(view.clientId)
    setRegion(view.region)
    setDemoMode(view.demoMode)
    setPriceSource(view.priceSource)
    setServerUrl(view.serverUrl || PRICE_SERVER_URL)
  }

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        if (!window.api?.getAuctionSettings) throw new Error('unavailable')
        const view = await window.api.getAuctionSettings()
        if (cancelled) return
        applyView(view)
      } catch {
        if (!cancelled) setLoadError(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
      if (savedTimer.current) clearTimeout(savedTimer.current)
    }
  }, [])

  const showSaved = (): void => {
    setSaved(true)
    if (savedTimer.current) clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setSaved(false), 1600)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (saving || loading) return
    setSaving(true)
    setSaveError(false)
    setSaved(false)
    try {
      const next = await window.api.saveAuctionSettings({
        clientId: clientId.trim(),
        clientSecret: clientSecret === '' ? undefined : clientSecret,
        region,
        demoMode,
        priceSource,
        serverUrl: serverUrl.trim(),
      })
      applyView(next)
      setClientSecret('')
      showSaved()
      onSaved?.()
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }

  const handleClearKeys = async (): Promise<void> => {
    if (saving || loading) return
    setSaving(true)
    setSaveError(false)
    setSaved(false)
    try {
      const next = await window.api.saveAuctionSettings({
        region,
        demoMode,
        priceSource,
        serverUrl: serverUrl.trim(),
        clearKeys: true,
      })
      applyView(next)
      setClientSecret('')
      showSaved()
      onSaved?.()
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }

  const handleCheckConnection = async (): Promise<void> => {
    if (checking || loading) return
    setChecking(true)
    setCheckResult(null)
    try {
      if (!window.api?.checkPriceServer) throw new Error('unavailable')
      const result = await window.api.checkPriceServer({ serverUrl: serverUrl.trim() })
      if (result.ok) {
        setCheckResult({ ok: true, text: t.auctionConnectionOk })
      } else {
        setCheckResult({ ok: false, text: describeAuctionError(result.error, t) })
      }
    } catch {
      setCheckResult({ ok: false, text: describeAuctionError({ code: 'unknown' }, t) })
    } finally {
      setChecking(false)
    }
  }

  const hasKeys = !!settings?.clientId || !!settings?.hasClientSecret
  const canClear = !saving && !loading && (hasKeys || clientId.trim() !== '' || clientSecret !== '')

  return (
    <>
      <article className="card settings-card">
        <div className="settings-header">
          <h3>{t.interfaceSectionTitle}</h3>
        </div>
        <div className="settings-row">
          <div className="settings-field">
            <span>{t.interfaceScaleLabel}</span>
            <div
              className="settings-options"
              role="group"
              aria-label={t.interfaceScaleAria}
            >
              {UI_SCALE_VALUES.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={value === uiScale ? 'settings-option active' : 'settings-option'}
                  aria-pressed={value === uiScale}
                  onClick={() => onChangeUiScale(value)}
                >
                  {value}%
                </button>
              ))}
            </div>
          </div>
          <div className="settings-field">
            <span>{t.interfaceDensityLabel}</span>
            <div
              className="settings-options"
              role="group"
              aria-label={t.interfaceDensityAria}
            >
              <button
                type="button"
                className={
                  uiDensity === 'normal' ? 'settings-option active' : 'settings-option'
                }
                aria-pressed={uiDensity === 'normal'}
                onClick={() => onChangeUiDensity('normal')}
              >
                {t.interfaceDensityNormal}
              </button>
              <button
                type="button"
                className={
                  uiDensity === 'compact' ? 'settings-option active' : 'settings-option'
                }
                aria-pressed={uiDensity === 'compact'}
                onClick={() => onChangeUiDensity('compact')}
              >
                {t.interfaceDensityCompact}
              </button>
            </div>
          </div>
        </div>
        <p className="settings-note">{t.interfaceHotkeysHint}</p>
      </article>
      <article className="card settings-card">
        <div className="settings-header">
        <h3>{t.auctionSectionTitle}</h3>
        {onOpenHelp && (
          <a
            className="help-link"
            href="#help-auction"
            title={t.auctionHelpLinkTitle}
            onClick={(event) => {
              event.preventDefault()
              onOpenHelp()
            }}
          >
            <span className="help-mark" aria-hidden="true">
              ?
            </span>
            <span>{t.helpLinkLabel}</span>
          </a>
        )}
      </div>
      <p className="settings-intro muted">{t.auctionIntro}</p>
      <a className="settings-link" href={AUCTION_REGISTRATION_URL} target="_blank" rel="noreferrer">
        {t.auctionDocsLink}
      </a>

      {loading ? (
        <p className="muted small">{t.auctionSettingsLoading}</p>
      ) : loadError ? (
        <p className="settings-message error" role="alert">
          {t.auctionSettingsLoadError}
        </p>
      ) : (
        <form className="settings-form" onSubmit={(event) => void handleSubmit(event)}>
          <div className="settings-field">
            <span>{t.auctionPriceSource}</span>
            <div
              className="settings-options"
              role="group"
              aria-label={t.auctionPriceSource}
            >
              <button
                type="button"
                className={priceSource === 'server' ? 'settings-option active' : 'settings-option'}
                aria-pressed={priceSource === 'server'}
                onClick={() => setPriceSource('server')}
              >
                {t.auctionSourceServer}
              </button>
              <button
                type="button"
                className={priceSource === 'keys' ? 'settings-option active' : 'settings-option'}
                aria-pressed={priceSource === 'keys'}
                onClick={() => setPriceSource('keys')}
              >
                {t.auctionSourceKeys}
              </button>
            </div>
            <span className="settings-note">{t.auctionSourceHint}</span>
          </div>

          <label className="settings-field">
            <span>{t.auctionServerUrl}</span>
            <input
              type="text"
              name="auctionServerUrl"
              autoComplete="off"
              spellCheck={false}
              value={serverUrl}
              onChange={(event) => {
                setServerUrl(event.target.value)
                setCheckResult(null)
              }}
            />
            <span className="settings-note">{t.auctionServerUrlHint}</span>
          </label>
          <div className="settings-actions">
            <button
              type="button"
              className="settings-clear-keys"
              disabled={checking || loading}
              onClick={() => void handleCheckConnection()}
            >
              {checking ? t.auctionChecking : t.auctionCheckConnection}
            </button>
            {checkResult && (
              <span
                className={checkResult.ok ? 'settings-message' : 'settings-message error'}
                role="status"
              >
                {checkResult.text}
              </span>
            )}
          </div>

          <label className="settings-field">
            <span>{t.auctionClientId}</span>
            <input
              type="text"
              name="auctionClientId"
              autoComplete="off"
              spellCheck={false}
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
            />
          </label>
          <label className="settings-field">
            <span>{t.auctionClientSecret}</span>
            <input
              type="password"
              name="auctionClientSecret"
              autoComplete="new-password"
              spellCheck={false}
              value={clientSecret}
              placeholder={settings?.hasClientSecret ? t.auctionSecretSavedPlaceholder : ''}
              onChange={(event) => setClientSecret(event.target.value)}
            />
            <span className="settings-note">{t.auctionSecretHint}</span>
          </label>

          <div className="settings-row">
            <label className="settings-field">
              <span>{t.auctionRegion}</span>
              <select
                name="auctionRegion"
                value={region}
                onChange={(event) => setRegion(event.target.value as AuctionRegion)}
              >
                {AUCTION_REGIONS.map((code) => (
                  <option key={code} value={code}>
                    {t.auctionRegions[code]}
                  </option>
                ))}
              </select>
            </label>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={demoMode}
                onChange={(event) => setDemoMode(event.target.checked)}
              />
              <span>{t.auctionDemoMode}</span>
            </label>
          </div>
          <p className="settings-note">{t.auctionDemoModeHint}</p>

          <div className="settings-actions">
            <button type="submit" className="settings-save" disabled={saving}>
              {saving ? t.auctionSaving : t.auctionSave}
            </button>
            <button
              type="button"
              className="settings-clear-keys"
              disabled={!canClear}
              onClick={() => void handleClearKeys()}
            >
              {t.auctionClearKeys}
            </button>
            {saved && (
              <span className="settings-message" role="status">
                {t.auctionSaved}
              </span>
            )}
            {saveError && (
              <span className="settings-message error" role="alert">
                {t.auctionSettingsSaveError}
              </span>
            )}
          </div>

          {settings?.keyStorage === 'plaintext' && (
            <p className="settings-warning" role="alert">
              {t.auctionPlaintextWarning}
            </p>
          )}
          {settings?.keyStorage === 'encrypted' && (
            <p className="settings-note">{t.auctionKeysEncryptedNote}</p>
          )}
          {settings?.keyStorage === 'none' && (
            <p className="settings-note">{t.auctionKeysNoneNote}</p>
          )}
          <p className="settings-note">{t.auctionSecurityNote}</p>
        </form>
      )}
      </article>
      <UpdatesSettings />
    </>
  )
}
