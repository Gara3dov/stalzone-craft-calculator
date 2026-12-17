import { useMemo, useState } from 'react'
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
import { APP_VERSION, GAME_VERSION } from '../../shared/appInfo'
import type { Recipe } from '../../shared/types'

type View = 'skills' | 'skill' | 'calculator'

interface ResourcePlan {
  itemId: string
  qty: number
  cycle: boolean
}

function calculatePlan(
  itemId: string,
  qty: number,
  decisions: Record<string, boolean>,
  recipes: Recipe[],
  ancestorIds: string[] = [],
  plan: Map<string, ResourcePlan> = new Map()
): Map<string, ResourcePlan> {
  if (qty <= 0) return plan

  const recipe = findRecipe(itemId, recipes)
  const shouldCraft = recipe && !ancestorIds.includes(itemId) && decisions[itemId] !== false
  if (!shouldCraft || !recipe) {
    const existing = plan.get(itemId)
    plan.set(itemId, {
      itemId,
      qty: (existing?.qty || 0) + qty,
      cycle: ancestorIds.includes(itemId) || existing?.cycle || false,
    })
    return plan
  }

  const multiplier = qty / recipe.outputQty
  for (const input of recipe.inputs) {
    calculatePlan(
      input.id,
      input.qty * multiplier,
      decisions,
      recipes,
      [...ancestorIds, itemId],
      plan
    )
  }
  return plan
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

function renderTree(node: CraftTreeNode, level: number): React.JSX.Element {
  const item = itemById.get(node.itemId)
  const icon = iconById.get(node.itemId)
  const recipe = node.recipe
  return (
    <li className="tree-node" style={{ marginLeft: level * 18 }}>
      <div className="tree-row">
        {icon && <img className="tree-icon" src={icon} alt="" />}
        <span>{item?.name || node.itemId}</span>
        <span className="tree-qty">×{formatQty(node.qty)}</span>
        {node.cycle && <span className="badge danger">цикл</span>}
        {!recipe && !node.cycle && <span className="badge warning">не крафтится</span>}
        {recipe && (
          <span className="badge">
            {craftMeta.benches.find((bench) => bench.id === recipe.bench)?.name || recipe.bench}
          </span>
        )}
      </div>
      {node.children.length > 0 && (
        <ul>
          {node.children.map((child, index) => (
            <div key={`${child.itemId}-${index}`}>{renderTree(child, level + 1)}</div>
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
  const [qty, setQty] = useState(4)
  const [decisions, setDecisions] = useState<Record<string, boolean>>({})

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
  const recipe = useMemo(() => findRecipe(selectedId, recipes), [selectedId])
  const plan = useMemo(
    () => [...calculatePlan(selectedId, qty, decisions, recipes).values()],
    [selectedId, qty, decisions]
  )
  const tree = useMemo(() => buildCraftTree(selectedId, qty, recipes), [selectedId, qty])

  const perkNames = new Map(craftMeta.perks.map((perk) => [perk.id, perk.name]))
  const benchNames = new Map(craftMeta.benches.map((bench) => [bench.id, bench.name]))
  const featureNames = new Map(craftMeta.features.map((feature) => [feature.id, feature.name]))
  const featureLabels = recipe?.requirements.features.map((id) => featureNames.get(id) || id) || []

  const openSkill = (id: string) => {
    setActiveSkillId(id)
    setView('skill')
  }

  const openCraft = (craft: Recipe) => {
    setSelectedId(craft.output)
    setQty(Math.max(1, craft.outputQty))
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
                  {skill.icon && <img className="skill-icon" src={skill.icon} alt="" />}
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
                <div className="craft-list">
                  {group.map((craft) => {
                    const output = itemById.get(craft.output)
                    const icon = iconById.get(craft.output)
                    return (
                      <button
                        type="button"
                        className="craft-row"
                        key={craft.id}
                        onClick={() => openCraft(craft)}
                      >
                        {icon && <img className="item-icon" src={icon} alt="" />}
                        <span className="craft-text">
                          <span className="craft-name">{output?.name || craft.output}</span>
                          <span className="craft-meta">
                            {benchNames.get(craft.bench) || craft.bench} · {formatQty(craft.outputQty)} шт. ·{' '}
                            {craft.energy} энергии
                          </span>
                        </span>
                        <span className="craft-arrow">→</span>
                      </button>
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
              <ul className="item-list">
                {filteredItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={item.id === selectedId ? 'item active' : 'item'}
                      onClick={() => setSelectedId(item.id)}
                    >
                      {iconById.get(item.id) && (
                        <img className="item-icon" src={iconById.get(item.id)} alt="" />
                      )}
                      <span className="item-text">
                        <span className="item-name">{item.name}</span>
                        <span className="item-category">{item.category}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>

            <section className="content">
              {selected ? (
                <>
                  <article className="card item-card">
                    {selectedIcon && <img className="detail-icon" src={selectedIcon} alt={selected.name} />}
                    <div className="item-detail">
                      <h2>{selected.name}</h2>
                      <p className="muted">
                        {selected.category} · {selected.id}
                      </p>
                      {selected.usedForCraft && <span className="badge">используется для крафтов</span>}
                      {selected.hideoutObject && <span className="badge">объект убежища</span>}
                      {selected.craftable === false && <span className="badge warning">не крафтится</span>}
                      {selected.energy !== null && <span className="badge energy">энергия {selected.energy}</span>}
                      {selected.description && <p className="description">{selected.description}</p>}
                      {selected.buffs.length > 0 && (
                        <div className="tags">
                          {selected.buffs.map((buff, index) => (
                            <span className="tag" key={`${buff}-${index}`}>
                              {buff}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>

                  {recipe && (
                    <article className="card">
                      <h3>Рецепт</h3>
                      <p>
                        <strong>Верстак:</strong> {benchNames.get(recipe.bench) || recipe.bench} ·{' '}
                        <strong>Категория:</strong> {recipe.category} / {recipe.subcategory}
                      </p>
                      <p>
                        <strong>Выход:</strong> {formatQty(recipe.outputQty)} шт. · <strong>Энергия:</strong>{' '}
                        {recipe.energy}
                      </p>
                      <p>
                        <strong>Требования:</strong>{' '}
                        {Object.entries(recipe.requirements.perks)
                          .map(([id, level]) => `${perkNames.get(id) || id} ${level}`)
                          .join(', ') || 'нет'}
                        {featureLabels.length > 0 && ` · ${featureLabels.join(', ')}`}
                      </p>
                    </article>
                  )}

                  <article className="card">
                    <div className="card-header">
                      <h3>Расчёт</h3>
                      <label className="qty-label">
                        Нужно штук
                        <input
                          type="number"
                          min="1"
                          value={qty}
                          onChange={(event) => setQty(Math.max(1, Number(event.target.value) || 1))}
                        />
                      </label>
                    </div>
                    {plan.length === 0 ? (
                      <p className="muted">Рецепт не найден, предмет считается базовым ресурсом.</p>
                    ) : (
                      <table className="plan-table">
                        <thead>
                          <tr>
                            <th>Ресурс</th>
                            <th>Кол-во</th>
                            <th>Крафтить</th>
                          </tr>
                        </thead>
                        <tbody>
                          {plan.map((entry) => {
                            const item = itemById.get(entry.itemId)
                            const isCraftable = item?.craftable ?? !!findRecipe(entry.itemId, recipes)
                            return (
                              <tr key={entry.itemId}>
                                <td>
                                  <div className="plan-item">
                                    {iconById.get(entry.itemId) && (
                                      <img className="item-icon" src={iconById.get(entry.itemId)} alt="" />
                                    )}
                                    <span>{item?.name || entry.itemId}</span>
                                    {entry.cycle && <span className="badge danger">цикл</span>}
                                    {!isCraftable && !entry.cycle && (
                                      <span className="badge warning">не крафтится</span>
                                    )}
                                  </div>
                                </td>
                                <td>{formatQty(entry.qty)}</td>
                                <td>
                                  {isCraftable ? (
                                    <input
                                      type="checkbox"
                                      checked={decisions[entry.itemId] !== false}
                                      onChange={(event) =>
                                        setDecisions((current) => ({
                                          ...current,
                                          [entry.itemId]: event.target.checked,
                                        }))
                                      }
                                    />
                                  ) : (
                                    <span className="muted">Купить или добыть</span>
                                  )}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}
                  </article>

                  {recipe && (
                    <article className="card">
                      <h3>Дерево крафта</h3>
                      <ul className="craft-tree">{renderTree(tree, 0)}</ul>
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
