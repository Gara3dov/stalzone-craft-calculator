import { useEffect, useMemo, useState } from 'react'
import Fuse from 'fuse.js'
import {
  craftMeta,
  iconById,
  ingredientRecipeIndex,
  itemById,
  items,
  recipes,
  skills,
  type SkillSection,
} from './data'
import {
  buildCraftTree,
  findRecipe,
  type CraftTreeNode,
} from '../../shared/craftTree'
import {
  calculateCraftCalculator,
  type CalculatorRowState,
  type CalculatorState,
} from '../../shared/craftCalculator'
import { APP_VERSION, GAME_VERSION } from '../../shared/appInfo'
import { getItemDetails } from '../../shared/itemDetails'
import { getIngredientUsages } from '../../shared/ingredientUsage'
import { Chip } from './components/Chip'
import { CraftCalculator, CraftNeedsCard } from './components/CraftCalculator'
import { ItemIcon } from './components/ItemIcon'
import { createI18n, I18nContext, useI18n, type I18n } from './i18n'
import {
  USER_DATA_VERSION,
  type UserDataError,
} from '../../shared/userData'
import type { Language, Recipe } from '../../shared/types'

type View = 'skills' | 'skill' | 'calculator'

interface StoredCalculatorCard extends CalculatorState {
  qty?: number
  salePrice?: number
}

type StoredCalculators = Record<string, StoredCalculatorCard>

const CALC_STORAGE_KEY = 'stalzone-craft-calculator.v1'
const FAVORITES_STORAGE_KEY = 'stalzone-craft-calculator.favorites.v1'
const RECENT_STORAGE_KEY = 'stalzone-craft-calculator.recent.v1'
const THEME_STORAGE_KEY = 'stalzone-craft-calculator.theme.v1'
const LANGUAGE_STORAGE_KEY = 'stalzone-craft-calculator.language.v1'
const RECENT_LIMIT = 12
const EMPTY_CALC_STATE: CalculatorState = { rows: {}, prices: {} }

type Theme = 'dark' | 'light'

function loadLanguage(): Language {
  try {
    if (typeof window === 'undefined') return 'ru'
    return window.localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'en' ? 'en' : 'ru'
  } catch {
    return 'ru'
  }
}

function loadTheme(): Theme {
  try {
    if (typeof window === 'undefined') return 'dark'
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function applyTheme(theme: Theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
  }
}

const INITIAL_THEME = loadTheme()
applyTheme(INITIAL_THEME)

function describeDataError(error: UserDataError, i18n: I18n): string {
  const { t } = i18n
  switch (error.code) {
    case 'invalidJson':
      return t.dataErrorInvalidJson
    case 'invalidFormat':
      return t.dataErrorInvalidFormat
    case 'missingVersion':
      return t.dataErrorMissingVersion
    case 'unsupportedVersion':
      return i18n.format(t.dataErrorUnsupportedVersion, {
        version: error.receivedVersion || '?',
        expected: error.expectedVersion ?? USER_DATA_VERSION,
      })
    case 'missingData':
      return t.dataErrorMissingData
    case 'invalidCalculators':
      return t.dataErrorInvalidCalculators
    case 'invalidFavorites':
      return t.dataErrorInvalidFavorites
    case 'invalidRecent':
      return t.dataErrorInvalidRecent
    case 'invalidTheme':
      return t.dataErrorInvalidTheme
    case 'invalidLanguage':
      return t.dataErrorInvalidLanguage
    case 'readFailed':
      return t.dataErrorReadFailed
    case 'writeFailed':
      return t.dataErrorWriteFailed
    default:
      return t.dataErrorUnknown
  }
}

function loadItemIds(key: string, limit?: number): string[] {
  try {
    if (typeof window === 'undefined') return []
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const ids: string[] = []
    for (const value of parsed) {
      if (typeof value !== 'string' || seen.has(value) || !itemById.has(value)) continue
      seen.add(value)
      ids.push(value)
    }
    return limit === undefined ? ids : ids.slice(0, limit)
  } catch {
    return []
  }
}

function rememberRecent(ids: string[], id: string): string[] {
  return [id, ...ids.filter((value) => value !== id)].slice(0, RECENT_LIMIT)
}

function loadCalculators(): StoredCalculators {
  try {
    if (typeof window === 'undefined') return {}
    const raw = window.localStorage.getItem(CALC_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as StoredCalculators) : {}
  } catch {
    return {}
  }
}

function formatQty(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '')
}

function groupBySubcategory(skill: SkillSection, fallback: string): [string, Recipe[]][] {
  const groups = new Map<string, Recipe[]>()
  for (const recipe of skill.recipes) {
    const key = recipe.subcategory || fallback
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(recipe)
  }
  return [...groups.entries()]
}

function CraftTreeView({
  node,
  depth = 0,
}: {
  node: CraftTreeNode
  depth?: number
}): React.JSX.Element {
  const { itemName } = useI18n()
  const [open, setOpen] = useState(depth === 0)
  const item = itemById.get(node.itemId)
  const hasChildren = !node.cycle && node.children.length > 0

  const chip = (
    <Chip
      size="sm"
      className="tree-chip"
      onClick={hasChildren ? () => setOpen((value) => !value) : undefined}
    >
      {hasChildren && <span className="tree-toggle">{open ? '▾' : '▸'}</span>}
      <ItemIcon className="chip-icon" src={iconById.get(node.itemId)} />
      <span className="chip-name">{itemName(item, node.itemId)}</span>
      <span className="chip-qty">×{formatQty(node.qty)}</span>
    </Chip>
  )

  if (!hasChildren) {
    return <li className="tree-node">{chip}</li>
  }

  return (
    <li className="tree-node">
      {chip}
      {open && (
        <ul className="tree-children">
          {node.children.map((child, index) => (
            <CraftTreeView
              key={`${child.itemId}-${index}`}
              node={child}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

function App(): React.JSX.Element {
  const [view, setView] = useState<View>('skills')
  const [activeSkillId, setActiveSkillId] = useState(skills[0]?.id || '')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('vjy3n')
  const [calculatorCards, setCalculatorCards] = useState<StoredCalculators>(loadCalculators)
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadItemIds(FAVORITES_STORAGE_KEY))
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    loadItemIds(RECENT_STORAGE_KEY, RECENT_LIMIT)
  )
  const [theme, setTheme] = useState<Theme>(INITIAL_THEME)
  const [language, setLanguage] = useState<Language>(loadLanguage)
  const [dataBusy, setDataBusy] = useState<'export' | 'import' | null>(null)
  const i18n = useMemo(() => createI18n(language), [language])
  const { t } = i18n

  const activeSkill = skills.find((skill) => skill.id === activeSkillId) || skills[0]
  const groupedRecipes = useMemo(
    () => (activeSkill ? groupBySubcategory(activeSkill, t.other) : []),
    [activeSkill, t.other]
  )

  const fuse = useMemo(
    () =>
      new Fuse(items, {
        keys: ['name', 'category', 'nameI18n.ru', 'nameI18n.en'],
        includeScore: true,
        ignoreLocation: true,
        threshold: 0.35,
      }),
    []
  )

  const filteredItems = useMemo(() => {
    const needle = query.trim()
    if (!needle) return items.slice(0, 200)
    return fuse.search(needle).map((result) => result.item)
  }, [fuse, query])

  const selected = itemById.get(selectedId)
  const selectedName = selected ? i18n.itemName(selected, selected.id) : ''
  const selectedIcon = iconById.get(selectedId)
  const favoriteItems = favoriteIds.flatMap((id) => {
    const item = itemById.get(id)
    return item ? [item] : []
  })
  const recentItems = recentIds.flatMap((id) => {
    const item = itemById.get(id)
    return item ? [item] : []
  })
  const selectedDetails = useMemo(
    () => (selected ? getItemDetails(selected, language) : null),
    [selected, language]
  )
  const usedInCraft = useMemo(
    () => getIngredientUsages(ingredientRecipeIndex, selectedId),
    [selectedId]
  )
  const recipe = useMemo(() => findRecipe(selectedId, recipes), [selectedId])
  const currentCard = calculatorCards[selectedId]
  const needed = currentCard ? currentCard.qty : recipe?.outputQty ?? 1
  const calcState: CalculatorState = currentCard || EMPTY_CALC_STATE
  const tree = useMemo(
    () => buildCraftTree(selectedId, needed ?? 0, recipes),
    [selectedId, needed]
  )
  const calcResult = useMemo(
    () =>
      recipe ? calculateCraftCalculator(selectedId, needed ?? 0, recipes, calcState) : null,
    [recipe, selectedId, needed, recipes, calcState]
  )

  useEffect(() => {
    try {
      window.localStorage.setItem(CALC_STORAGE_KEY, JSON.stringify(calculatorCards))
    } catch {
      // localStorage can be unavailable; calculation still works in memory.
    }
  }, [calculatorCards])

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favoriteIds))
    } catch {
      // localStorage can be unavailable; favorites still work in memory.
    }
  }, [favoriteIds])

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentIds))
    } catch {
      // localStorage can be unavailable; recent items still work in memory.
    }
  }, [recentIds])

  useEffect(() => {
    applyTheme(theme)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // localStorage can be unavailable; theme still applies in memory.
    }
  }, [theme])

  useEffect(() => {
    document.documentElement.lang = language
    document.title = t.appTitle
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
    } catch {
      // localStorage can be unavailable; language still applies in memory.
    }
  }, [language, t])

  const updateCurrentCard = (updater: (card: StoredCalculatorCard) => StoredCalculatorCard): void => {
    setCalculatorCards((current) => {
      const existing = current[selectedId] || {
        qty: recipe?.outputQty ?? 1,
        rows: {},
        prices: {},
      }
      return { ...current, [selectedId]: updater(existing) }
    })
  }

  const handleNeededChange = (value: number | undefined): void => {
    updateCurrentCard((current) => ({ ...current, qty: value }))
  }

  const handleRowChange = (path: string, patch: Partial<CalculatorRowState>): void => {
    updateCurrentCard((current) => ({
      ...current,
      rows: {
        ...current.rows,
        [path]: { ...(current.rows[path] || {}), ...patch },
      },
    }))
  }

  const handlePriceChange = (resourceId: string, price: number | undefined): void => {
    updateCurrentCard((current) => {
      const prices = { ...current.prices }
      if (price === undefined) delete prices[resourceId]
      else prices[resourceId] = price
      return { ...current, prices }
    })
  }

  const handleSalePriceChange = (value: number | undefined): void => {
    updateCurrentCard((current) => {
      const next = { ...current }
      if (value === undefined) delete next.salePrice
      else next.salePrice = value
      return next
    })
  }

  const handleReset = (): void => {
    updateCurrentCard((current) => ({
      qty: recipe?.outputQty ?? 1,
      rows: {},
      prices: {},
      ...(current.salePrice !== undefined ? { salePrice: current.salePrice } : {}),
    }))
  }

  const showDataError = async (title: string, message: string): Promise<void> => {
    try {
      await window.api.showError({ title, message, buttonLabel: t.errorButton })
    } catch {
      // Native dialog errors are ignored; the app remains usable.
    }
  }

  const handleExport = async (): Promise<void> => {
    if (dataBusy) return
    setDataBusy('export')
    try {
      const result = await window.api.exportData({
        data: {
          calculators: calculatorCards,
          favorites: favoriteIds,
          recent: recentIds,
          theme,
          language,
        },
        defaultFileName: `stalzone-craft-calculator-${new Date().toISOString().slice(0, 10)}.json`,
        dialogTitle: t.exportDialogTitle,
        filterName: t.jsonFilterName,
      })
      if (result.status === 'error') {
        await showDataError(t.exportErrorTitle, describeDataError(result.error, i18n))
      }
    } catch {
      await showDataError(t.exportErrorTitle, t.dataErrorWriteFailed)
    } finally {
      setDataBusy(null)
    }
  }

  const handleImport = async (): Promise<void> => {
    if (dataBusy) return
    setDataBusy('import')
    try {
      const result = await window.api.importData({
        dialogTitle: t.importDialogTitle,
        filterName: t.jsonFilterName,
        confirmTitle: t.importConfirmTitle,
        confirmMessage: t.importConfirmMessage,
        confirmDetail: t.importConfirmDetail,
        confirmButton: t.importConfirmButton,
        cancelButton: t.importCancelButton,
      })
      if (result.status === 'imported') {
        setCalculatorCards(result.data.calculators)
        setFavoriteIds(result.data.favorites)
        setRecentIds(result.data.recent)
        setTheme(result.data.theme)
        setLanguage(result.data.language)
      } else if (result.status === 'error') {
        await showDataError(t.importErrorTitle, describeDataError(result.error, i18n))
      }
    } catch {
      await showDataError(t.importErrorTitle, t.dataErrorUnknown)
    } finally {
      setDataBusy(null)
    }
  }

  const benchNames = new Map(
    craftMeta.benches.map((bench) => [bench.id, i18n.benchName(bench.id, bench.name)])
  )
  const benchIds = new Set(craftMeta.benches.map((bench) => bench.id))
  const featureNames = new Map(
    craftMeta.features.map((feature) => [
      feature.id,
      i18n.featureName(feature.id, feature.name),
    ])
  )
  const perkNames = new Map(
    craftMeta.perks.map((perk) => [perk.id, i18n.perkName(perk.id, perk.name)])
  )
  const featureLabels =
    recipe?.requirements.features
      .filter((id) => !benchIds.has(id))
      .map((id) => featureNames.get(id) || id) || []

  const skillBenchLabel = (skill: SkillSection): string =>
    skill.benchIds.length > 1
      ? t.skillBenchBoth
      : i18n.benchName(skill.benchIds[0] || '', t.fallbackWorkbench)

  const toggleFavorite = (id: string): void => {
    setFavoriteIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [id, ...current]
    )
  }

  const openItem = (id: string): void => {
    setSelectedId(id)
    setView('calculator')
    setRecentIds((current) => rememberRecent(current, id))
  }

  const openSkill = (id: string) => {
    setActiveSkillId(id)
    setView('skill')
  }

  const openCraft = (craft: Recipe) => {
    openItem(craft.output)
  }

  return (
    <I18nContext.Provider value={i18n}>
      <main className="app">
        <header className="header">
          <div className="brand">
            <span className="brand-mark">S</span>
            <div>
              <h1>STALZONE</h1>
              <p>{t.brandSubtitle}</p>
            </div>
          </div>
          <div className="header-actions">
            <nav className="tabs">
              <button
                type="button"
                className={view === 'calculator' ? 'tab' : 'tab active'}
                onClick={() => setView('skills')}
              >
                {t.navSkills}
              </button>
              <button
                type="button"
                className={view === 'calculator' ? 'tab active' : 'tab'}
                onClick={() => setView('calculator')}
              >
                {t.navCalculator}
              </button>
            </nav>
            <div
              className="language-switch"
              role="group"
              aria-label={t.languageGroupAria}
            >
              <button
                type="button"
                className={language === 'ru' ? 'theme-option active' : 'theme-option'}
                aria-pressed={language === 'ru'}
                title={t.languageRuTitle}
                onClick={() => setLanguage('ru')}
              >
                {t.languageRu}
              </button>
              <button
                type="button"
                className={language === 'en' ? 'theme-option active' : 'theme-option'}
                aria-pressed={language === 'en'}
                title={t.languageEnTitle}
                onClick={() => setLanguage('en')}
              >
                {t.languageEn}
              </button>
            </div>
            <div
              className="theme-switch"
              role="group"
              aria-label={t.themeGroupAria}
            >
              <button
                type="button"
                className={theme === 'dark' ? 'theme-option active' : 'theme-option'}
                aria-pressed={theme === 'dark'}
                title={t.themeDarkTitle}
                onClick={() => setTheme('dark')}
              >
                {t.themeDark}
              </button>
              <button
                type="button"
                className={theme === 'light' ? 'theme-option active' : 'theme-option'}
                aria-pressed={theme === 'light'}
                title={t.themeLightTitle}
                onClick={() => setTheme('light')}
              >
                {t.themeLight}
              </button>
            </div>
            <div className="data-actions">
              <button
                type="button"
                className="header-button"
                disabled={dataBusy !== null}
                onClick={() => void handleExport()}
              >
                {t.exportButton}
              </button>
              <button
                type="button"
                className="header-button"
                disabled={dataBusy !== null}
                onClick={() => void handleImport()}
              >
                {t.importButton}
              </button>
            </div>
          </div>
        </header>

        {view === 'skills' && (
          <section className="screen">
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.skillsEyebrow}</span>
                <h2>{t.skillsHeading}</h2>
              </div>
              <p className="muted">
                {i18n.sections(skills.length)} · {i18n.crafts(recipes.length)}
              </p>
            </div>
            <div className="skill-grid">
              {skills.map((skill) => (
                <button
                  type="button"
                  key={skill.id}
                  className="skill-card"
                  onClick={() => openSkill(skill.id)}
                >
                  <div className="skill-card-top">
                    <ItemIcon className="skill-icon" src={skill.icon} />
                    <span className="skill-count">{i18n.crafts(skill.recipes.length)}</span>
                  </div>
                  <h3>{i18n.perkName(skill.id, skill.name)}</h3>
                  <p className="skill-bench">{skillBenchLabel(skill)}</p>
                  <span className="skill-cta">{t.openCrafts}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {view === 'skill' && activeSkill && (
          <section className="screen">
            <button type="button" className="back-link" onClick={() => setView('skills')}>
              {t.backToSections}
            </button>
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.skillEyebrow}</span>
                <h2>{i18n.perkName(activeSkill.id, activeSkill.name)}</h2>
                <p className="muted">{skillBenchLabel(activeSkill)}</p>
              </div>
              <p className="muted">{i18n.crafts(activeSkill.recipes.length)}</p>
            </div>
            <div className="subcategory-grid">
              {groupedRecipes.map(([subcategory, group]) => (
                <article className="card subcategory" key={subcategory}>
                  <div className="card-header">
                    <h3>{i18n.subcategoryName(subcategory)}</h3>
                    <span className="muted">{group.length}</span>
                  </div>
                  <div className="chip-list craft-list">
                    {group.map((craft) => {
                      const output = itemById.get(craft.output)
                      const title = i18n.format(t.recipeChipTitle, {
                        bench: benchNames.get(craft.bench) || i18n.benchName(craft.bench, craft.bench),
                        qty: formatQty(craft.outputQty),
                        energy: craft.energy,
                      })
                      return (
                        <Chip
                          key={craft.id}
                          size="lg"
                          title={title}
                          onClick={() => openCraft(craft)}
                        >
                          <ItemIcon className="chip-icon" src={iconById.get(craft.output)} />
                          <span className="chip-name">
                            {i18n.itemName(output, craft.output)}
                          </span>
                        </Chip>
                      )
                    })}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {view === 'calculator' && (
          <section className="screen">
            <button type="button" className="back-link" onClick={() => setView('skills')}>
              {t.backToSections}
            </button>
            <div className="section-heading">
              <div>
                <span className="eyebrow">{t.calculatorEyebrow}</span>
                <h2>{t.calculatorHeading}</h2>
              </div>
              <p className="muted">
                {i18n.items(items.length)} · {i18n.crafts(recipes.length)}
              </p>
            </div>

            {(favoriteItems.length > 0 || recentItems.length > 0) && (
              <div className="quick-rows">
                {favoriteItems.length > 0 && (
                  <div className="quick-row">
                    <span className="quick-label">{t.favorites}</span>
                    <div className="quick-chips">
                      {favoriteItems.map((item) => (
                        <Chip
                          key={item.id}
                          size="sm"
                          favorite
                          onClick={() => openItem(item.id)}
                          onToggleFavorite={() => toggleFavorite(item.id)}
                        >
                          <ItemIcon className="chip-icon" src={iconById.get(item.id)} />
                          <span className="chip-name">{i18n.itemName(item, item.id)}</span>
                        </Chip>
                      ))}
                    </div>
                  </div>
                )}
                {recentItems.length > 0 && (
                  <div className="quick-row">
                    <span className="quick-label">{t.recent}</span>
                    <div className="quick-chips">
                      {recentItems.map((item) => (
                        <Chip
                          key={item.id}
                          size="sm"
                          favorite={favoriteIds.includes(item.id)}
                          onClick={() => openItem(item.id)}
                          onToggleFavorite={() => toggleFavorite(item.id)}
                        >
                          <ItemIcon className="chip-icon" src={iconById.get(item.id)} />
                          <span className="chip-name">{i18n.itemName(item, item.id)}</span>
                        </Chip>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="workspace">
              <aside className="sidebar">
                <input
                  className="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t.searchPlaceholder}
                />
                <p className="muted small">
                  {query.trim()
                    ? i18n.format(t.searchFound, { count: filteredItems.length })
                    : i18n.format(t.searchInitial, {
                        items: i18n.items(filteredItems.length),
                      })}
                </p>
                <ul className="chip-list item-list">
                  {filteredItems.map((item) => (
                    <li key={item.id}>
                      <Chip
                        size="lg"
                        active={item.id === selectedId}
                        favorite={favoriteIds.includes(item.id)}
                        onClick={() => openItem(item.id)}
                        onToggleFavorite={() => toggleFavorite(item.id)}
                      >
                        <ItemIcon className="chip-icon" src={iconById.get(item.id)} />
                        <span className="chip-name">{i18n.itemName(item, item.id)}</span>
                      </Chip>
                    </li>
                  ))}
                </ul>
              </aside>

              <section className="content">
                {selected ? (
                  <>
                    <article className="card item-card">
                      <ItemIcon className="detail-icon" src={selectedIcon} alt={selectedName} />
                      <div className="item-detail">
                        <div className="item-title-row">
                          <h2>{selectedName}</h2>
                          <button
                            type="button"
                            className={`item-star${favoriteIds.includes(selected.id) ? ' active' : ''}`}
                            aria-label={
                              favoriteIds.includes(selected.id)
                                ? t.removeFavorite
                                : t.addFavorite
                            }
                            aria-pressed={favoriteIds.includes(selected.id)}
                            title={
                              favoriteIds.includes(selected.id)
                                ? t.removeFavorite
                                : t.addFavorite
                            }
                            onClick={() => toggleFavorite(selected.id)}
                          >
                            {favoriteIds.includes(selected.id) ? '★' : '☆'}
                          </button>
                        </div>
                        <div className="badges">
                          {selected.usedForCraft && (
                            <span className="badge">{t.badgeUsedForCraft}</span>
                          )}
                          {selected.hideoutObject && (
                            <span className="badge">{t.badgeHideoutObject}</span>
                          )}
                          {selected.craftable === false && (
                            <span className="badge warning">{t.badgeNotCraftable}</span>
                          )}
                          {selected.energy !== null && (
                            <span className="badge energy">
                              {i18n.format(t.badgeEnergy, { energy: selected.energy })}
                            </span>
                          )}
                        </div>
                        {selectedDetails?.description && (
                          <p className="description">{selectedDetails.description}</p>
                        )}
                        {selectedDetails && selectedDetails.stats.length > 0 && (
                          <ul className="item-stats">
                            {selectedDetails.stats.map((stat) => (
                              <li key={stat.key}>
                                {t.stats[stat.key]}: {stat.value}
                              </li>
                            ))}
                          </ul>
                        )}
                        {usedInCraft.length > 0 && (
                          <div className="used-in-craft">
                            <h3 className="used-in-craft-title">{t.usedInCraftTitle}</h3>
                            <div className="chip-list used-in-craft-list">
                              {usedInCraft.map((usage) => (
                                <Chip
                                  key={usage.itemId}
                                  size="sm"
                                  onClick={() => openItem(usage.itemId)}
                                >
                                  <ItemIcon
                                    className="chip-icon"
                                    src={iconById.get(usage.itemId)}
                                  />
                                  <span className="chip-name">
                                    {i18n.itemName(itemById.get(usage.itemId), usage.itemId)}
                                  </span>
                                  <span className="chip-qty">×{formatQty(usage.qty)}</span>
                                </Chip>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </article>

                    {recipe && (
                      <CraftNeedsCard
                        result={calcResult}
                        itemById={itemById}
                        benchNames={benchNames}
                        featureNames={featureNames}
                        perkNames={perkNames}
                      />
                    )}

                    {recipe && (
                      <article className="card recipe-tree-card">
                        <h3>{t.recipeTitle}</h3>
                        <div className="recipe-meta">
                          <span>
                            <strong>{t.recipeOutputLabel}</strong>{' '}
                            {i18n.format(t.recipeOutputQty, {
                              qty: formatQty(recipe.outputQty),
                            })}
                          </span>
                          <span>
                            <strong>{t.recipeEnergyLabel}</strong> {recipe.energy}
                          </span>
                          <span>
                            <strong>{t.recipeBenchLabel}</strong>{' '}
                            {benchNames.get(recipe.bench) ||
                              i18n.benchName(recipe.bench, recipe.bench)}
                          </span>
                          <span>
                            <strong>{t.recipeRequirementsLabel}</strong>{' '}
                            {featureLabels.join(', ') || t.recipeNoRequirements}
                          </span>
                        </div>
                        <div className="chip-list recipe-inputs">
                          {recipe.inputs.map((input) => (
                            <Chip key={input.id} size="sm">
                              <span className="chip-name">
                                {i18n.itemName(itemById.get(input.id), input.id)}
                              </span>
                              <span className="chip-qty">×{formatQty(input.qty)}</span>
                            </Chip>
                          ))}
                        </div>
                        <section className="recipe-tree-section">
                          <h3>{t.craftTreeTitle}</h3>
                          <ul className="craft-tree" key={`${selectedId}-${needed ?? 0}`}>
                            <CraftTreeView node={tree} />
                          </ul>
                        </section>
                      </article>
                    )}

                    {recipe ? (
                      <CraftCalculator
                        key={selectedId}
                        itemId={selectedId}
                        recipe={recipe}
                        result={calcResult}
                        needed={needed}
                        onNeededChange={handleNeededChange}
                        state={calcState}
                        salePrice={currentCard?.salePrice}
                        onSalePriceChange={handleSalePriceChange}
                        onRowChange={handleRowChange}
                        onPriceChange={handlePriceChange}
                        onReset={handleReset}
                        itemById={itemById}
                        iconById={iconById}
                      />
                    ) : (
                      <article className="card">
                        <h3>{t.calculatorTitle}</h3>
                        <p className="muted">{t.recipeNotFound}</p>
                      </article>
                    )}
                  </>
                ) : (
                  <p>{t.selectItem}</p>
                )}
              </section>
            </div>
          </section>
        )}

        <div className="version-corner">
          <span>{i18n.format(t.versionApp, { version: APP_VERSION })}</span>
          <span>{i18n.format(t.versionGame, { version: GAME_VERSION })}</span>
        </div>
      </main>
    </I18nContext.Provider>
  )
}

export default App
