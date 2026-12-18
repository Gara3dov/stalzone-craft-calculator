import { useEffect, useMemo, useState } from 'react'
import Fuse from 'fuse.js'
import {
  craftMeta,
  iconById,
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
  type CalculatorRowState,
  type CalculatorState,
} from '../../shared/craftCalculator'
import { APP_VERSION, GAME_VERSION } from '../../shared/appInfo'
import { getItemDetails } from '../../shared/itemDetails'
import { Chip } from './components/Chip'
import { CraftCalculator } from './components/CraftCalculator'
import { ItemIcon } from './components/ItemIcon'
import type { Recipe } from '../../shared/types'

type View = 'skills' | 'skill' | 'calculator'

interface StoredCalculatorCard extends CalculatorState {
  qty?: number
}

type StoredCalculators = Record<string, StoredCalculatorCard>

const CALC_STORAGE_KEY = 'stalzone-craft-calculator.v1'
const EMPTY_CALC_STATE: CalculatorState = { rows: {}, prices: {} }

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

function groupBySubcategory(skill: SkillSection): [string, Recipe[]][] {
  const groups = new Map<string, Recipe[]>()
  for (const recipe of skill.recipes) {
    const key = recipe.subcategory || 'Прочее'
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
      <span className="chip-name">{item?.name || node.itemId}</span>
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

  const activeSkill = skills.find((skill) => skill.id === activeSkillId) || skills[0]
  const groupedRecipes = useMemo(
    () => (activeSkill ? groupBySubcategory(activeSkill) : []),
    [activeSkill]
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
  const selectedIcon = iconById.get(selectedId)
  const selectedDetails = useMemo(
    () => (selected ? getItemDetails(selected) : null),
    [selected]
  )
  const recipe = useMemo(() => findRecipe(selectedId, recipes), [selectedId])
  const currentCard = calculatorCards[selectedId]
  const needed = currentCard ? currentCard.qty : recipe?.outputQty ?? 1
  const calcState: CalculatorState = currentCard || EMPTY_CALC_STATE
  const tree = useMemo(
    () => buildCraftTree(selectedId, needed ?? 0, recipes),
    [selectedId, needed]
  )

  useEffect(() => {
    try {
      window.localStorage.setItem(CALC_STORAGE_KEY, JSON.stringify(calculatorCards))
    } catch {
      // localStorage can be unavailable; calculation still works in memory.
    }
  }, [calculatorCards])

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

  const handleReset = (): void => {
    updateCurrentCard(() => ({
      qty: recipe?.outputQty ?? 1,
      rows: {},
      prices: {},
    }))
  }

  const benchNames = new Map(craftMeta.benches.map((bench) => [bench.id, bench.name]))
  const benchIds = new Set(craftMeta.benches.map((bench) => bench.id))
  const featureNames = new Map(craftMeta.features.map((feature) => [feature.id, feature.name]))
  const featureLabels =
    recipe?.requirements.features
      .filter((id) => !benchIds.has(id))
      .map((id) => featureNames.get(id) || id) || []

  const openSkill = (id: string) => {
    setActiveSkillId(id)
    setView('skill')
  }

  const openCraft = (craft: Recipe) => {
    setSelectedId(craft.output)
    setView('calculator')
  }

  return (
    <main className="app">
      <header className="header">
        <div className="brand">
          <span className="brand-mark">S</span>
          <div>
            <h1>STALZONE</h1>
            <p>Калькулятор крафтов</p>
          </div>
        </div>
        <nav className="tabs">
          <button
            type="button"
            className={view === 'calculator' ? 'tab' : 'tab active'}
            onClick={() => setView('skills')}
          >
            Навыки
          </button>
          <button
            type="button"
            className={view === 'calculator' ? 'tab active' : 'tab'}
            onClick={() => setView('calculator')}
          >
            Калькулятор
          </button>
        </nav>
      </header>

      {view === 'skills' && (
        <section className="screen">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Разделы крафта</span>
              <h2>Выберите навык</h2>
            </div>
            <p className="muted">
              {skills.length} разделов · {recipes.length} крафтов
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
                  <span className="skill-count">{skill.recipes.length} крафтов</span>
                </div>
                <h3>{skill.name}</h3>
                <p className="skill-bench">{skill.benchLabel}</p>
                <span className="skill-cta">Открыть крафты →</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {view === 'skill' && activeSkill && (
        <section className="screen">
          <button type="button" className="back-link" onClick={() => setView('skills')}>
            ← К разделам
          </button>
          <div className="section-heading">
            <div>
              <span className="eyebrow">Навык</span>
              <h2>{activeSkill.name}</h2>
              <p className="muted">{activeSkill.benchLabel}</p>
            </div>
            <p className="muted">{activeSkill.recipes.length} крафтов</p>
          </div>
          <div className="subcategory-grid">
            {groupedRecipes.map(([subcategory, group]) => (
              <article className="card subcategory" key={subcategory}>
                <div className="card-header">
                  <h3>{subcategory}</h3>
                  <span className="muted">{group.length}</span>
                </div>
                <div className="chip-list craft-list">
                  {group.map((craft) => {
                    const output = itemById.get(craft.output)
                    const title = `${
                      benchNames.get(craft.bench) || craft.bench
                    } · ${formatQty(craft.outputQty)} шт. · ${craft.energy} энергии`
                    return (
                      <Chip
                        key={craft.id}
                        size="lg"
                        title={title}
                        onClick={() => openCraft(craft)}
                      >
                        <ItemIcon className="chip-icon" src={iconById.get(craft.output)} />
                        <span className="chip-name">{output?.name || craft.output}</span>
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
            ← К разделам
          </button>
          <div className="section-heading">
            <div>
              <span className="eyebrow">Калькулятор</span>
              <h2>Расчёт крафта</h2>
            </div>
            <p className="muted">
              {items.length} предметов · {recipes.length} крафтов
            </p>
          </div>

          <div className="workspace">
            <aside className="sidebar">
              <input
                className="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Поиск предмета"
              />
              <p className="muted small">
                {query.trim()
                  ? `Найдено: ${filteredItems.length}`
                  : `Показаны первые ${filteredItems.length} предметов`}
              </p>
              <ul className="chip-list item-list">
                {filteredItems.map((item) => (
                  <li key={item.id}>
                    <Chip
                      size="lg"
                      active={item.id === selectedId}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <ItemIcon className="chip-icon" src={iconById.get(item.id)} />
                      <span className="chip-name">{item.name}</span>
                    </Chip>
                  </li>
                ))}
              </ul>
            </aside>

            <section className="content">
              {selected ? (
                <>
                  <article className="card item-card">
                    <ItemIcon className="detail-icon" src={selectedIcon} alt={selected.name} />
                    <div className="item-detail">
                      <h2>{selected.name}</h2>
                      <div className="badges">
                        {selected.usedForCraft && (
                          <span className="badge">используется для крафтов</span>
                        )}
                        {selected.hideoutObject && <span className="badge">объект убежища</span>}
                        {selected.craftable === false && (
                          <span className="badge warning">не крафтится</span>
                        )}
                        {selected.energy !== null && (
                          <span className="badge energy">энергия {selected.energy}</span>
                        )}
                      </div>
                      {selectedDetails?.description && (
                        <p className="description">{selectedDetails.description}</p>
                      )}
                      {selectedDetails && selectedDetails.stats.length > 0 && (
                        <ul className="item-stats">
                          {selectedDetails.stats.map((stat) => (
                            <li key={stat.key}>
                              {stat.label}: {stat.value}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>

                  {recipe && (
                    <article className="card">
                      <h3>Рецепт</h3>
                      <div className="recipe-meta">
                        <span>
                          <strong>Выход:</strong> {formatQty(recipe.outputQty)} шт.
                        </span>
                        <span>
                          <strong>Энергия:</strong> {recipe.energy}
                        </span>
                        <span>
                          <strong>Верстак:</strong> {benchNames.get(recipe.bench) || recipe.bench}
                        </span>
                        <span>
                          <strong>Требования:</strong> {featureLabels.join(', ') || 'нет'}
                        </span>
                      </div>
                      <div className="chip-list recipe-inputs">
                        {recipe.inputs.map((input) => (
                          <Chip key={input.id} size="sm">
                            <span className="chip-name">
                              {itemById.get(input.id)?.name || input.id}
                            </span>
                            <span className="chip-qty">×{formatQty(input.qty)}</span>
                          </Chip>
                        ))}
                      </div>
                    </article>
                  )}

                  {recipe ? (
                    <CraftCalculator
                      itemId={selectedId}
                      recipe={recipe}
                      needed={needed}
                      onNeededChange={handleNeededChange}
                      state={calcState}
                      onRowChange={handleRowChange}
                      onPriceChange={handlePriceChange}
                      onReset={handleReset}
                      itemById={itemById}
                      iconById={iconById}
                      recipes={recipes}
                    />
                  ) : (
                    <article className="card">
                      <h3>Калькулятор</h3>
                      <p className="muted">
                        Рецепт не найден, предмет считается базовым ресурсом.
                      </p>
                    </article>
                  )}

                  {recipe && (
                    <article className="card">
                      <h3>Дерево крафта</h3>
                      <ul className="craft-tree" key={`${selectedId}-${needed ?? 0}`}>
                        <CraftTreeView node={tree} />
                      </ul>
                    </article>
                  )}
                </>
              ) : (
                <p>Выберите предмет.</p>
              )}
            </section>
          </div>
        </section>
      )}

      <div className="version-corner">
        <span>Приложение {APP_VERSION}</span>
        <span>Игра {GAME_VERSION}</span>
      </div>
    </main>
  )
}

export default App
