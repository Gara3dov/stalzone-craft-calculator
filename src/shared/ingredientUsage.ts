import type { Recipe } from './types'

export type IngredientRecipeIndex = Map<string, Recipe[]>

export interface IngredientUsage {
  itemId: string
  qty: number
  recipeId: string
}

export function buildIngredientRecipeIndex(recipes: Recipe[]): IngredientRecipeIndex {
  const index = new Map<string, Recipe[]>()
  for (const recipe of recipes) {
    const ingredientIds = new Set(recipe.inputs.map((input) => input.id))
    for (const ingredientId of ingredientIds) {
      const entries = index.get(ingredientId)
      if (entries) entries.push(recipe)
      else index.set(ingredientId, [recipe])
    }
  }
  return index
}

export function getIngredientUsages(
  index: IngredientRecipeIndex,
  ingredientId: string
): IngredientUsage[] {
  const recipes = index.get(ingredientId)
  if (!recipes) return []
  const usages = new Map<string, IngredientUsage>()
  for (const recipe of recipes) {
    if (usages.has(recipe.output)) continue
    const input = recipe.inputs.find((entry) => entry.id === ingredientId)
    if (!input) continue
    usages.set(recipe.output, {
      itemId: recipe.output,
      qty: input.qty,
      recipeId: recipe.id,
    })
  }
  return [...usages.values()]
}
