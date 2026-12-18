import type { Item, Language, LocalizedText } from './types'

function pickLocalized(
  text: LocalizedText | null | undefined,
  language: Language
): string | undefined {
  const selected = text?.[language]?.trim()
  if (selected) return selected
  const russian = text?.ru?.trim()
  return russian || undefined
}

export function getItemName(
  item: Item | undefined,
  fallbackId: string,
  language: Language
): string {
  if (!item) return fallbackId
  return pickLocalized(item.nameI18n, language) || item.name || fallbackId
}

export function getItemDescriptionSource(item: Item, language: Language): string {
  return pickLocalized(item.descriptionI18n, language) || item.description || ''
}
