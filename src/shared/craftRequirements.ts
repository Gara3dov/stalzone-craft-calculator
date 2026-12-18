import type { CalculatorBlockResult } from './craftCalculator'

export interface CraftRequirementUse {
  id: string
  itemIds: string[]
  level?: number
}

export interface CraftRequirementsSummary {
  totalEnergy: number
  devices: CraftRequirementUse[]
  perks: CraftRequirementUse[]
}

export function collectCraftRequirements(
  root: CalculatorBlockResult
): CraftRequirementsSummary {
  let totalEnergy = 0
  const devices = new Map<string, CraftRequirementUse>()
  const perks = new Map<string, CraftRequirementUse>()

  const addUse = (
    map: Map<string, CraftRequirementUse>,
    id: string,
    itemId: string,
    level?: number
  ): void => {
    if (!id) return
    const existing = map.get(id)
    if (existing) {
      if (!existing.itemIds.includes(itemId)) existing.itemIds.push(itemId)
      if (level !== undefined) {
        existing.level = Math.max(existing.level ?? 0, level)
      }
      return
    }
    map.set(id, {
      id,
      itemIds: [itemId],
      ...(level !== undefined ? { level } : {}),
    })
  }

  const visit = (block: CalculatorBlockResult): void => {
    const recipe = block.recipe

    if (
      typeof recipe.energy === 'number' &&
      Number.isFinite(recipe.energy) &&
      recipe.energy > 0
    ) {
      totalEnergy += recipe.energy * block.crafts
    }

    if (typeof recipe.bench === 'string' && recipe.bench) {
      addUse(devices, recipe.bench, block.itemId)
    }

    const features = recipe.requirements?.features
    if (Array.isArray(features)) {
      for (const feature of features) {
        if (typeof feature === 'string' && feature) {
          addUse(devices, feature, block.itemId)
        }
      }
    }

    const recipePerks = recipe.requirements?.perks
    if (recipePerks && typeof recipePerks === 'object') {
      for (const [perkId, level] of Object.entries(recipePerks)) {
        if (typeof level !== 'number' || !Number.isFinite(level)) continue
        addUse(perks, perkId, block.itemId, level)
      }
    }

    for (const row of block.rows) {
      if (row.subBlock) visit(row.subBlock)
    }
  }

  visit(root)

  return {
    totalEnergy,
    devices: [...devices.values()],
    perks: [...perks.values()],
  }
}
