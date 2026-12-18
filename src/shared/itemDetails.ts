import type { Item } from './types'

export type ItemStatKey =
  | 'weight'
  | 'durability'
  | 'hpRegen'
  | 'duration'
  | 'flashDuration'
  | 'damage'
  | 'radius'
  | 'usages'

export interface ItemStat {
  key: ItemStatKey
  label: string
  value: string
}

export interface ItemDetails {
  description: string
  stats: ItemStat[]
}

const LABELS: Record<string, { key: ItemStatKey; label: string }> = {
  Вес: { key: 'weight', label: 'Вес' },
  Прочность: { key: 'durability', label: 'Прочность' },
  'Мгновенное лечение': { key: 'hpRegen', label: 'Мгновенное лечение' },
  'Время действия': { key: 'duration', label: 'Время действия' },
  'Макс. длительность ослепления': {
    key: 'flashDuration',
    label: 'Макс. длительность ослепления',
  },
  'Урон в центре': { key: 'damage', label: 'Урон в центре' },
  'Радиус действия': { key: 'radius', label: 'Радиус действия' },
}

// Набор характеристик по категориям. Если поля нет в данных предмета, строка не выводится.
const CATEGORY_STATS: Record<string, ItemStatKey[]> = {
  'supply/medicine': ['weight', 'usages', 'hpRegen', 'duration'],
  medicine: ['weight', 'usages', 'durability'],
  'supply/food': ['weight', 'hpRegen', 'duration'],
  'supply/drink': ['weight', 'hpRegen', 'duration'],
  bullet: ['weight', 'durability', 'usages'],
  grenade: ['weight', 'flashDuration', 'damage', 'radius'],
  misc: ['weight', 'durability', 'usages'],
  other: ['weight', 'durability'],
}

const STAT_LABELS: Record<ItemStatKey, string> = {
  weight: 'Вес',
  durability: 'Прочность',
  hpRegen: 'Мгновенное лечение',
  duration: 'Время действия',
  flashDuration: 'Макс. длительность ослепления',
  damage: 'Урон в центре',
  radius: 'Радиус действия',
  usages: 'Использований',
}

const USAGE_KEY = 'customitem.lore.command.info.usages_left'
const FORMATTED_VALUE = /^\d[\d\s\u00a0]*(?:[.,]\d+)?(?:\s*(?:кг|%|ед|м))?$/

function isLabelToken(token: string): boolean {
  return /^[А-Яа-яЁё][^:]*:/.test(token)
}

function findFormattedValue(buffs: string[], start: number): string | null {
  for (let i = start; i < Math.min(buffs.length, start + 5); i++) {
    const token = buffs[i]
    if (!token || isLabelToken(token)) break
    if (FORMATTED_VALUE.test(token)) return token
  }
  return null
}

function parseStats(buffs: string[]): Map<ItemStatKey, string> {
  const result = new Map<ItemStatKey, string>()
  for (let i = 0; i < buffs.length; i++) {
    const match = /^([^:]+):\s*(.+)$/.exec(buffs[i])
    if (!match) continue
    const meta = LABELS[match[1]]
    if (!meta || result.has(meta.key)) continue

    const raw = match[2].trim()
    const formatted = findFormattedValue(buffs, i + 1)
    let value = formatted || raw.replace('.', ',')
    if (!formatted && meta.key === 'weight') value = `${value} кг`
    result.set(meta.key, value)
  }

  const usageIndex = buffs.indexOf(USAGE_KEY)
  if (usageIndex >= 0 && !result.has('usages')) {
    for (let i = usageIndex + 1; i < Math.min(buffs.length, usageIndex + 4); i++) {
      if (/^\d+\/\d+$/.test(buffs[i])) {
        result.set('usages', buffs[i])
        break
      }
    }
  }
  return result
}

export function cleanItemDescription(description: string | null | undefined): string {
  if (!description) return ''
  return description
    .replace(/@@/g, '')
    .replace(/§#?[0-9a-fA-F]{6}/g, '')
    .replace(/§[0-9a-fA-F]/g, '')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith('Не крафтится:'))
    .join('\n\n')
}

export function getItemDetails(item: Item): ItemDetails {
  const parsed = parseStats(item.buffs || [])
  const allowed = CATEGORY_STATS[item.category] || ['weight']
  const stats: ItemStat[] = []
  for (const key of allowed) {
    const value = parsed.get(key)
    if (!value) continue
    stats.push({ key, label: STAT_LABELS[key], value })
  }
  return {
    description: cleanItemDescription(item.description),
    stats,
  }
}
