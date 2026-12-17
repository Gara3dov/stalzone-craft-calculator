import { useMemo, useState } from 'react'
import Fuse from 'fuse.js'
import { items, recipes } from './data'
import { buildCraftTree, flattenCraftTree } from '../../shared/craftTree'

function App(): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(items[0]?.id ?? '')
  const [qty, setQty] = useState(1)

  const fuse = useMemo(
    () => new Fuse(items, { keys: ['name', 'category', 'description'], includeScore: true }),
    []
  )
  const filteredItems = query.trim() ? fuse.search(query).map((r) => r.item) : items
  const selected = items.find((item) => item.id === selectedId)
  const plan = useMemo(() => {
    if (!selectedId || qty <= 0) return []
    return flattenCraftTree(buildCraftTree(selectedId, qty, recipes), items)
  }, [selectedId, qty])

  return (
    <main className="app">
      <header className="header">
        <h1>Калькулятор крафтов STALZONE</h1>
        <p>Каркас приложения. Данные хранятся в data/ и работают офлайн.</p>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <input
            className="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск предмета"
          />
          <ul className="item-list">
            {filteredItems.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={item.id === selectedId ? 'item active' : 'item'}
                  onClick={() => setSelectedId(item.id)}
                >
                  <span className="item-name">{item.name}</span>
                  <span className="item-category">{item.category}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="content">
          {selected ? (
            <>
              <article className="card">
                <h2>{selected.name}</h2>
                <p className="muted">{selected.category}</p>
                <p>{selected.description}</p>
                {selected.buffs.length > 0 && <p>Баффы: {selected.buffs.join(', ')}</p>}
                <label className="qty-label">
                  Количество
                  <input
                    type="number"
                    min="1"
                    value={qty}
                    onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
              </article>

              <article className="card">
                <h3>Нужные ресурсы</h3>
                {plan.length === 0 ? (
                  <p className="muted">Рецепты пока не заполнены. Предмет считается базовым ресурсом.</p>
                ) : (
                  <ul>
                    {plan.map((entry, index) => (
                      <li key={`${entry.item?.id}-${index}`}>
                        {entry.item?.name ?? entry.item?.id ?? 'Неизвестный'} — {entry.qty}
                        {entry.cycle ? ' (цикл!)' : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </>
          ) : (
            <p>Выберите предмет.</p>
          )}
        </section>
      </section>
    </main>
  )
}

export default App
