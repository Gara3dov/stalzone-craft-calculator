import type { Item, Recipe } from './types'

export interface CraftTreeNode {
  itemId: string
  qty: number
  recipe?: Recipe
  children: CraftTreeNode[]
  cycle?: boolean
}

export function findRecipe(itemId: string, recipes: Recipe[]): Recipe | undefined {
  return recipes.find((recipe) => recipe.output === itemId)
}

export function buildCraftTree(
  itemId: string,
  qty: number,
  recipes: Recipe[],
  ancestorIds: string[] = []
): CraftTreeNode {
  if (qty <= 0) return { itemId, qty: 0, children: [] }

  const recipe = findRecipe(itemId, recipes)
  const cycle = ancestorIds.includes(itemId)

  if (!recipe || cycle) {
    return { itemId, qty, children: [], cycle: cycle || undefined }
  }

  const multiplier = qty / recipe.outputQty
  const children = recipe.inputs.map((input) =>
    buildCraftTree(input.id, input.qty * multiplier, recipes, [...ancestorIds, itemId])
  )

  return { itemId, qty, recipe, children }
}

export interface FlatCraftResource {
  item: Item | undefined
  itemId: string
  qty: number
  cycle?: boolean
  craftable: boolean
  recipe?: Recipe
}

export function flattenCraftTree(node: CraftTreeNode, items: Item[], recipes: Recipe[]): FlatCraftResource[] {
  const result: FlatCraftResource[] = []
  const itemMap = new Map(items.map((item) => [item.id, item]))
  const totals = new Map<string, FlatCraftResource>()

  const visit = (current: CraftTreeNode): void => {
    if (!current.recipe || current.cycle) {
      const existing = totals.get(current.itemId)
      if (existing) {
        existing.qty += current.qty
        existing.cycle = existing.cycle || current.cycle
      } else {
        totals.set(current.itemId, {
          item: itemMap.get(current.itemId),
          itemId: current.itemId,
          qty: current.qty,
          cycle: current.cycle,
          craftable: !!findRecipe(current.itemId, recipes) && !current.cycle,
          recipe: findRecipe(current.itemId, recipes),
        })
      }
      return
    }
    current.children.forEach(visit)
  }

  visit(node)
  for (const entry of totals.values()) result.push(entry)
  return result.sort((a, b) => (a.item?.name || a.itemId).localeCompare(b.item?.name || b.itemId, 'ru'))
}
