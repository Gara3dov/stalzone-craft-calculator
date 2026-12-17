import itemsJson from '../../../data/items.json'
import recipesJson from '../../../data/recipes.json'
import type { Item, Recipe } from '../../shared/types'

export const items: Item[] = itemsJson as Item[]
export const recipes: Recipe[] = recipesJson as Recipe[]
