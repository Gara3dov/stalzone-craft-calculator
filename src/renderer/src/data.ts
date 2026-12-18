import itemsJson from '../../../data/items.json'
import recipesJson from '../../../data/recipes.json'
import craftMetaJson from '../../../data/craftMeta.json'
import iconsJson from '../../../data/icons.json'
import metaJson from '../../../data/meta.json'
import type { CraftMeta, IconEntry, Item, Recipe } from '../../shared/types'

export const items: Item[] = itemsJson as Item[]
export const recipes: Recipe[] = recipesJson as unknown as Recipe[]
export const craftMeta: CraftMeta = craftMetaJson as CraftMeta
export const icons: IconEntry[] = iconsJson as IconEntry[]
export const dataMeta = metaJson

export const itemById = new Map(items.map((item) => [item.id, item]))
const iconBase = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')

function resolveIconUrl(icon: string): string {
  return `${iconBase}${icon.replace(/^\//, '')}`
}

export const iconById = new Map(icons.map((entry) => [entry.id, resolveIconUrl(entry.icon)]))
export const recipeByOutput = new Map<string, Recipe>()
for (const recipe of recipes) {
  if (!recipeByOutput.has(recipe.output)) recipeByOutput.set(recipe.output, recipe)
}

export interface SkillSection {
  id: string
  name: string
  benchLabel: string
  icon: string | undefined
  recipes: Recipe[]
}

// В EXBO hideout_recipes.json каждый рецепт несёт ID навыка в requirements.perks.
// Это и есть распределение по разделам из экрана крафта в игре.
const SKILL_ORDER = [
  'ammunition',
  'cooking',
  'pyrotechnics',
  'brewing',
  'armorer',
  'medicine',
  'engineering',
  'materials',
]

function recipeSkillId(recipe: Recipe): string | null {
  return Object.keys(recipe.requirements.perks)[0] ?? null
}

const perkById = new Map(craftMeta.perks.map((perk) => [perk.id, perk]))
const benchById = new Map(craftMeta.benches.map((bench) => [bench.id, bench]))

// Представительные иконки предметов для 8 разделов крафта.
const SKILL_ICONS: Record<string, string> = {
  ammunition: 'okp24',
  cooking: 'j5456',
  pyrotechnics: '1r0y6',
  brewing: 'drmwj',
  armorer: 'g325',
  medicine: 'g4lk0',
  engineering: 'w6l2',
  materials: 'nmo2',
}

export const skills: SkillSection[] = SKILL_ORDER.map((id) => {
  const skillRecipes = recipes.filter((recipe) => recipeSkillId(recipe) === id)
  const benchIds = [...new Set(skillRecipes.map((recipe) => recipe.bench))]
  const benchLabel =
    benchIds.length > 1
      ? 'Верстак и лабораторный стол'
      : benchById.get(benchIds[0] || '')?.name || 'Верстак'

  return {
    id,
    name: perkById.get(id)?.name || id,
    benchLabel,
    icon: iconById.get(SKILL_ICONS[id] || skillRecipes[0]?.output || ''),
    recipes: skillRecipes,
  }
})

export const recipesBySkill = new Map(skills.map((skill) => [skill.id, skill.recipes]))
