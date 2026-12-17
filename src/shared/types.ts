export interface Item {
  id: string
  name: string
  category: string
  description: string
  buffs: string[]
  icon?: string
}

export interface RecipeInput {
  id: string
  qty: number
}

export interface Recipe {
  output: string
  outputQty: number
  inputs: RecipeInput[]
}
