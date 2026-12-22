import type { Item, Recipe } from '../../../shared/types'
import {
  calculateSavedCalculationTotal,
  formatSavedCalculationDate,
  type SavedCalculation,
} from '../../../shared/savedCalculations'
import { useI18n } from '../i18n'
import { formatCalcNumber } from './CraftCalculator'
import { ItemIcon } from './ItemIcon'

interface SavedCalculationsViewProps {
  entries: SavedCalculation[]
  itemById: Map<string, Item>
  iconById: Map<string, string>
  recipes: Recipe[]
  onOpen: (entry: SavedCalculation) => void
  onRename: (id: string) => void
  onDelete: (id: string) => void
}

export function SavedCalculationsView({
  entries,
  itemById,
  iconById,
  recipes,
  onOpen,
  onRename,
  onDelete,
}: SavedCalculationsViewProps): React.JSX.Element {
  const { t, format, itemName, language } = useI18n()

  if (entries.length === 0) {
    return (
      <article className="card saved-empty">
        <p className="muted small">{t.savedEmpty}</p>
      </article>
    )
  }

  return (
    <>
      <p className="muted small saved-hint">{t.savedHint}</p>
      <div className="saved-list">
        {entries.map((entry) => {
          const total = calculateSavedCalculationTotal(entry, recipes)
          const isCalculator = entry.kind === 'calculator'
          const subject = isCalculator
            ? itemName(itemById.get(entry.itemId), entry.itemId)
            : t.savedSubjectCart
          return (
            <article className="saved-card" key={entry.id}>
              <div className="saved-card-head">
                <div className="saved-card-title">
                  {isCalculator ? (
                    <ItemIcon
                      className="chip-icon saved-card-icon"
                      src={iconById.get(entry.itemId)}
                    />
                  ) : (
                    <span className="saved-card-icon saved-cart-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" focusable="false">
                        <path
                          d="M3 4h2l2.2 10.2a1 1 0 0 0 1 .8h8.6a1 1 0 0 0 1-.8L19 8H6"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <circle cx="9" cy="19" r="1.4" fill="currentColor" />
                        <circle cx="17" cy="19" r="1.4" fill="currentColor" />
                      </svg>
                    </span>
                  )}
                  <div className="saved-card-titles">
                    <h3 className="saved-name">{entry.name}</h3>
                    <span className="saved-subject">{subject}</span>
                  </div>
                </div>
                <div className="saved-figures">
                  <strong className="saved-total">
                    {total.available
                      ? format(t.savedTotal, { total: formatCalcNumber(total.total) })
                      : t.savedUnavailable}
                  </strong>
                  {total.available && total.missingPrices > 0 && (
                    <span className="calc-missing">
                      {format(t.missingPrices, { count: total.missingPrices })}
                    </span>
                  )}
                </div>
              </div>
              <div className="saved-card-foot">
                <span className="saved-date">
                  {formatSavedCalculationDate(entry.savedAt, language)}
                </span>
                <div className="saved-actions">
                  <button
                    type="button"
                    className="saved-action primary"
                    title={format(t.openCalculationAria, { name: entry.name })}
                    aria-label={format(t.openCalculationAria, { name: entry.name })}
                    onClick={() => onOpen(entry)}
                  >
                    {t.openCalculation}
                  </button>
                  <button
                    type="button"
                    className="saved-action"
                    title={format(t.renameCalculationAria, { name: entry.name })}
                    aria-label={format(t.renameCalculationAria, { name: entry.name })}
                    onClick={() => onRename(entry.id)}
                  >
                    {t.renameCalculation}
                  </button>
                  <button
                    type="button"
                    className="saved-action danger"
                    title={format(t.deleteCalculationAria, { name: entry.name })}
                    aria-label={format(t.deleteCalculationAria, { name: entry.name })}
                    onClick={() => onDelete(entry.id)}
                  >
                    {t.deleteCalculation}
                  </button>
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}
