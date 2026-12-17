import type { Item, Recipe } from './types'

export interface CraftTreeNode {
  itemId: string
  qty: number
  recipe?: Recipe
  children: CraftTreeNode[]
  cycle?: boolean
}

export function buildCraftTree(
  itemId: string,
  qty: number,
  recipes: Recipe[],
  ancestorIds: string[] = []
): CraftTreeNode {
  const recipe = recipes.find((r) => r.output === itemId)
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

export function flattenCraftTree(node: CraftTreeNode, items: Item[]): Array<{ item: Item | undefined; qty: number; cycle?: boolean }> {
  const result: Array<{ item: Item | undefined; qty: number; cycle?: boolean }> = []
  const visit = (current: CraftTreeNode): void => {
    if (!current.recipe || current.cycle) {
      result.push({ item: items.find((item) => item.id === current.itemId), qty: current.qty, cycle: current.cycle })
      return
    }
    current.children.forEach(visit)
  }
  visit(node)
  return result
}
