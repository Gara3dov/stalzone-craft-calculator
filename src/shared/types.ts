export type Language = 'ru' | 'en'

export interface LocalizedText {
  ru?: string
  en?: string
  es?: string
  fr?: string
  ko?: string
}

export interface Item {
  id: string
  name: string
  nameI18n: LocalizedText | null
  category: string
  color: string | null
  status: string | null
  description: string
  descriptionI18n?: LocalizedText | null
  buffs: string[]
  icon: string | null
  usedForCraft: boolean
  hideoutObject: boolean
  energy: number | null
  craftable: boolean
}

export interface RecipeInput {
  id: string
  qty: number
}

export interface RecipeRequirements {
  perks: Record<string, number>
  features: string[]
}

export interface Recipe {
  id: string
  output: string
  outputQty: number
  inputs: RecipeInput[]
  bench: string
  category: string
  subcategory: string
  energy: number
  requirements: RecipeRequirements
}

export interface CraftEntity {
  id: string
  name: string
  icon: string | null
  itemId: string | null
}

export interface CraftPerk extends CraftEntity {
  description: string
}

export interface CraftMeta {
  benches: CraftEntity[]
  perks: CraftPerk[]
  features: CraftEntity[]
}

export interface IconEntry {
  id: string
  icon: string
}
