import type { Item, Recipe } from './types'

export type CraftKindFilter = 'all' | 'craftable' | 'raw'

export interface CatalogFilters {
  subcategories: string[]
  ranks: string[]
  benches: string[]
  craftKind: CraftKindFilter
}

export function createEmptyCatalogFilters(): CatalogFilters {
  return {
    subcategories: [],
    ranks: [],
    benches: [],
    craftKind: 'all',
  }
}

export function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е')
}

export function toggleFilterValue(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((entry) => entry !== value)
    : [...values, value]
}

export function countActiveCatalogFilters(filters: CatalogFilters): number {
  return (
    filters.subcategories.length +
    filters.ranks.length +
    filters.benches.length +
    (filters.craftKind === 'all' ? 0 : 1)
  )
}

export function itemMatchesCatalogFilters(
  item: Item,
  recipe: Recipe | undefined,
  filters: CatalogFilters
): boolean {
  if (filters.craftKind === 'craftable' && !recipe) return false
  if (filters.craftKind === 'raw' && recipe) return false

  if (filters.subcategories.length > 0) {
    if (!recipe || !filters.subcategories.includes(recipe.subcategory)) return false
  }

  if (filters.ranks.length > 0) {
    const rank = item.color || 'DEFAULT'
    if (!filters.ranks.includes(rank)) return false
  }

  if (filters.benches.length > 0) {
    if (!recipe) return false
    const matchesBenchOrDevice = filters.benches.some(
      (id) => recipe.bench === id || recipe.requirements.features.includes(id)
    )
    if (!matchesBenchOrDevice) return false
  }

  return true
}
