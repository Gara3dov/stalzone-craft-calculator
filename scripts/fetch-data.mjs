// Собирает офлайн-базу для калькулятора крафта из EXBO-Studio/stalzone-database (реалм ru).
// Источник: https://github.com/EXBO-Studio/stalzone-database
//
// По умолчанию используется зафиксированный commit (DEFAULT_REF), чтобы база была воспроизводимой.
// --ref <sha|ветка> выбирает другую версию, --latest равносилен --ref main.
// Локально уже скачанный репозиторий можно использовать через --source <путь к корню репозитория>.
//
// В data/ создаются:
// - items.json      — предметы для крафта: «Используется для крафтов», предметы с полем
//                     «Энергия», объекты убежища, а также все result/ingredients из рецептов;
// - recipes.json    — все крафты верстаков из ru/hideout_recipes.json;
// - craftMeta.json  — верстаки, навыки и объекты верстаков с человеческими названиями;
// - icons.json      — соответствие id предмета пути иконки;
// - meta.json       — источник, commit, дата и счётчики.
// PNG-иконки копируются в public/icons.

import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, copyFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const execFileAsync = promisify(execFile)
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = path.join(projectRoot, 'data')
const publicDir = path.join(projectRoot, 'public')
const iconsDir = path.join(publicDir, 'icons')

const REPO_SLUG = 'EXBO-Studio/stalzone-database'
const DEFAULT_REF = 'f8a4073d45d930cb605228c39acb684b314974dd'
const DEFAULT_COMMIT_DATE = '2026-12-16T08:24:08Z'
const USED_IN_CRAFTS_KEY = 'core.tooltip.used_in_crafts'
const HIDEOUT_OBJECT_KEY = 'core.tooltip.hideout_furniture'
const NOT_CRAFTABLE_NOTE = 'Не крафтится: можно найти или добыть в Зоне.'

// Названия feature/верстаков. Часть взята из предметов с пометкой «Объект для Убежища»,
// остальные — прямые русские названия тех же игровых понятий.
const FEATURE_NAMES = {
  calipers_kit: 'Набор штангенциркулей',
  centrifuge: 'Центрифуга',
  chemical_reactor: 'Химический реактор',
  chromatographic_equipment: 'Хроматографическое оборудование',
  cnc: 'Станок с ЧПУ',
  electronics_kit: 'Набор для работы с электроникой',
  fermentation_container: 'Тара для брожения',
  flasks_kit: 'Набор колб',
  gauze_filter: 'Фильтр из марли',
  generator_energy_source_anomal: 'Источник энергии для генератора (аномалии)',
  generator_energy_source_battery: 'Источник энергии для генератора (батарея)',
  hoods: 'Вытяжка',
  kitchen_items: 'Кухонная утварь',
  kitchen_table: 'Кухонный стол',
  laboratory_table: 'Лабораторный стол',
  laminar_box: 'Ламинарный бокс',
  laser_level: 'Лазерный уровень',
  lathe: 'Токарный станок',
  precise_powertools: 'Точные электроинструменты',
  precise_tools: 'Точные инструменты',
  rotary_evaporator: 'Ротационный испаритель',
  scalpels_kit: 'Набор скальпелей',
  screwdrivers: 'Набор отвёрток',
  sterilization_system: 'Система стерилизации',
  stove: 'Кухонная плита',
  tool_trolley: 'Тележка с инструментами',
  water_collector: 'Водосборник',
  welding_equipment: 'Сварочное оборудование',
  workbench: 'Верстак',
  wrenches_kit: 'Набор гаечных ключей',
}

// Предметы-объекты убежища, соответствующие feature. Используются для иконки и связи с каталогом.
const FEATURE_ITEM_IDS = {
  chemical_reactor: 'yj0k',
  electronics_kit: 'gv16',
  fermentation_container: 'v4gr',
  gauze_filter: '0qj9',
  hoods: '2l3l',
  kitchen_items: 'n2n1',
  kitchen_table: 'rzpv',
  laboratory_table: 'gv96',
  lathe: 'kv5y',
  precise_powertools: 'w6l2',
  stove: 'mvyy',
  tool_trolley: '6z9p',
  water_collector: 'rzvv',
  welding_equipment: 'yjnk',
}

function parseArgs(argv) {
  const args = { source: null, ref: DEFAULT_REF }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--source' && argv[i + 1]) args.source = path.resolve(argv[++i])
    if (argv[i] === '--ref' && argv[i + 1]) args.ref = argv[++i]
    if (argv[i] === '--latest') args.ref = 'main'
  }
  return args
}

async function exists(p) {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

async function walk(dir, extension) {
  const files = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...(await walk(full, extension)))
    else if (entry.name.endsWith(extension)) files.push(full)
  }
  return files
}

async function resolveCommit(ref) {
  if (/^[0-9a-f]{40}$/i.test(ref)) {
    return {
      ref,
      commit: ref,
      commitUrl: `https://github.com/${REPO_SLUG}/commit/${ref}`,
      commitDate: ref === DEFAULT_REF ? DEFAULT_COMMIT_DATE : null,
    }
  }

  const response = await fetch(`https://api.github.com/repos/${REPO_SLUG}/commits/${encodeURIComponent(ref)}`, {
    headers: { 'User-Agent': 'stalzone-craft-calculator' },
  })
  if (!response.ok) throw new Error(`Не удалось получить commit для ${ref}: HTTP ${response.status}`)
  const data = await response.json()
  return {
    ref,
    commit: data.sha,
    commitUrl: data.html_url,
    commitDate: data.commit?.author?.date || null,
  }
}

async function obtainRuRoot({ source, ref }) {
  if (source) {
    const ru = path.join(source, 'ru')
    if (!(await exists(path.join(ru, 'hideout_recipes.json')))) {
      throw new Error(`В --source не найден ru/hideout_recipes.json: ${source}`)
    }
    return {
      root: ru,
      cleanup: async () => {},
      refInfo: { ref: 'local', commit: null, commitUrl: null, commitDate: null },
    }
  }

  const tempRoot = await mkdtemp(path.join(tmpdir(), 'stalzone-data-'))
  const zipPath = path.join(tempRoot, 'stalcraft-database.zip')
  console.log(`Скачивание ${REPO_SLUG} (${ref})...`)
  const response = await fetch(`https://github.com/${REPO_SLUG}/archive/${encodeURIComponent(ref)}.zip`)
  if (!response.ok) throw new Error(`Не удалось скачать репозиторий: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  await writeFile(zipPath, bytes)

  console.log('Распаковка...')
  let extractDir = path.join(tempRoot, 'repo')
  await mkdir(extractDir, { recursive: true })
  try {
    await execFileAsync('tar', ['-xf', zipPath, '-C', extractDir])
  } catch {
    await execFileAsync('powershell', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${extractDir}' -Force`,
    ])
  }

  const candidates = await readdir(extractDir, { withFileTypes: true })
  const unpacked = candidates.find((entry) => entry.isDirectory())
  const ru = path.join(extractDir, unpacked ? unpacked.name : '', 'ru')
  if (!(await exists(path.join(ru, 'hideout_recipes.json')))) {
    await rm(tempRoot, { recursive: true, force: true })
    throw new Error(`После распаковки не найден ru/hideout_recipes.json: ${ru}`)
  }

  let refInfo
  try {
    refInfo = await resolveCommit(ref)
  } catch (error) {
    await rm(tempRoot, { recursive: true, force: true })
    throw error
  }
  return { root: ru, cleanup: () => rm(tempRoot, { recursive: true, force: true }), refInfo }
}

function localizedText(value, lang = 'ru') {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return ''
  if (typeof value.lines?.[lang] === 'string') return value.lines[lang]
  if (typeof value.text === 'string') return value.text
  if (typeof value.text === 'object') return localizedText(value.text, lang)
  return ''
}

function localizedObject(value) {
  if (!value || typeof value !== 'object') return null
  const result = {}
  for (const lang of ['ru', 'en', 'es', 'fr', 'ko']) {
    if (typeof value.lines?.[lang] === 'string') result[lang] = value.lines[lang]
  }
  if (Object.keys(result).length === 0 && typeof value.text === 'string') result.ru = value.text
  return Object.keys(result).length ? result : null
}

function collectText(value, parts = []) {
  if (typeof value === 'string') parts.push(value)
  else if (Array.isArray(value)) value.forEach((v) => collectText(v, parts))
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (key === 'lines') collectText(v.lines?.ru, parts)
      else collectText(v, parts)
    }
  }
  return parts
}

function extractItemData(raw) {
  const boosts = []
  const descriptionParts = []
  let usedForCraft = false
  let hideoutObject = false
  let energy = null

  for (const block of raw.infoBlocks || []) {
    if (block?.type === 'text') {
      const text = localizedText(block.text)
      if (text) descriptionParts.push(text)
      continue
    }
    for (const element of block?.elements || []) {
      if (element?.type === 'usage') {
        const key = element.name?.key
        if (key === USED_IN_CRAFTS_KEY) usedForCraft = true
        if (key === HIDEOUT_OBJECT_KEY) hideoutObject = true
      }
      const key = localizedText(element?.key) || localizedText(element?.name)
      if (key === 'Энергия' && typeof element.value === 'number') energy = element.value
      if (key && typeof element.value === 'number' && !['Энергия'].includes(key)) {
        const formatted = localizedText(element.formatted?.value)
        const valueText = formatted || `${element.value}`
        boosts.push(`${key}: ${valueText}`)
      }
      for (const part of collectText(element)) {
        if (part && part.length < 240) boosts.push(part)
      }
    }
  }

  return {
    id: raw.id,
    name: localizedText(raw.name),
    nameI18n: localizedObject(raw.name),
    category: raw.category,
    color: raw.color || null,
    status: raw.status?.state || null,
    description: descriptionParts.join('\n\n'),
    buffs: [...new Set(boosts)].slice(0, 20),
    icon: null,
    usedForCraft,
    hideoutObject,
    energy,
    craftable: false,
  }
}

async function findIcon(rsrcRoot, itemId, itemFile) {
  // Иконки в источнике обычно лежат по тому же пути, что и JSON предмета.
  if (itemFile) {
    const byItem = path.join(rsrcRoot, itemFile.replace(/^\/+/, '').replace(/\.json$/i, '.png'))
    if (await exists(byItem)) return path.relative(rsrcRoot, byItem).replace(/\\/g, '/')
  }
  const candidates = await walk(path.join(rsrcRoot, 'icons'), '.png')
  const match = candidates.find((file) => path.basename(file, '.png') === itemId)
  return match ? path.relative(rsrcRoot, match).replace(/\\/g, '/') : null
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const { root: ruRoot, cleanup, refInfo } = await obtainRuRoot(args)

  try {
    console.log('Чтение предметов и иконок...')
    const itemFiles = await walk(path.join(ruRoot, 'items'), '.json')
    const rawItems = []
    for (const file of itemFiles) {
      rawItems.push({
        data: JSON.parse(await readFile(file, 'utf8')),
        file: path.relative(ruRoot, file).replace(/\\/g, '/'),
      })
    }

    const hideout = JSON.parse(await readFile(path.join(ruRoot, 'hideout_recipes.json'), 'utf8'))
    const recipes = hideout.recipes.map((recipe, index) => ({
      id: `hideout-${index}`,
      output: recipe.result[0].item,
      outputQty: recipe.result[0].amount,
      inputs: (recipe.ingredients || []).map((entry) => ({ id: entry.item, qty: entry.amount })),
      bench: recipe.bench,
      category: localizedText(recipe.category),
      subcategory: localizedText(recipe.subcategory),
      energy: recipe.energy,
      requirements: {
        perks: recipe.requirements?.perks || {},
        features: recipe.requirements?.features || [],
      },
    }))

    const craftableIds = new Set(recipes.map((recipe) => recipe.output))
    const benchIds = [...new Set(recipes.map((recipe) => recipe.bench))].sort()
    const featureIds = [...new Set(recipes.flatMap((recipe) => recipe.requirements.features))].sort()
    const perks = (hideout.perks || []).map((perk) => ({
      id: perk.id,
      name: localizedText(perk.name),
      description: localizedText(perk.desc),
      icon: null,
      itemId: null,
    }))

    const neededIds = new Set()
    let furnitureCount = 0
    for (const raw of rawItems) {
      const data = extractItemData(raw.data)
      if (data.hideoutObject) furnitureCount++
      if (data.usedForCraft || data.energy !== null || data.hideoutObject) neededIds.add(data.id)
    }
    for (const recipe of hideout.recipes) {
      for (const entry of recipe.result || []) neededIds.add(entry.item)
      for (const entry of recipe.ingredients || []) neededIds.add(entry.item)
    }

    const items = []
    const icons = []
    let copiedIcons = 0
    for (const raw of rawItems) {
      if (!neededIds.has(raw.data.id)) continue
      const item = extractItemData(raw.data)
      item.icon = await findIcon(ruRoot, item.id, raw.file)
      if (item.icon) {
        const sourceIcon = path.join(ruRoot, item.icon.replace(/^\//, ''))
        const targetIcon = path.join(publicDir, item.icon.replace(/^\//, ''))
        await mkdir(path.dirname(targetIcon), { recursive: true })
        if (await exists(sourceIcon)) {
          await copyFile(sourceIcon, targetIcon)
          copiedIcons++
        }
        icons.push({ id: item.id, icon: `/${item.icon.replace(/^\//, '')}` })
      }
      item.craftable = craftableIds.has(item.id)
      if (!item.craftable) {
        item.description = item.description
          ? `${item.description}\n\n${NOT_CRAFTABLE_NOTE}`
          : NOT_CRAFTABLE_NOTE
      }
      items.push(item)
    }
    items.sort((a, b) => a.id.localeCompare(b.id) || a.name.localeCompare(b.name, 'ru'))

    const itemById = new Map(items.map((item) => [item.id, item]))
    const craftEntity = (id) => {
      const linkedId = FEATURE_ITEM_IDS[id] || null
      const linked = linkedId ? itemById.get(linkedId) : null
      return {
        id,
        name: FEATURE_NAMES[id] || linked?.name || id.replace(/_/g, ' '),
        icon: linked?.icon ? `/${linked.icon.replace(/^\//, '')}` : null,
        itemId: linked?.id || null,
      }
    }
    const benches = benchIds.map(craftEntity)
    const features = featureIds.map(craftEntity)

    const meta = {
      repo: REPO_SLUG,
      source: REPO_SLUG,
      realm: 'ru',
      ref: refInfo.ref,
      commit: refInfo.commit,
      commitUrl: refInfo.commitUrl,
      commitDate: refInfo.commitDate,
      generatedAt: new Date().toISOString(),
      counts: {
        items: items.length,
        recipes: recipes.length,
        icons: icons.length,
        benches: benches.length,
        perks: perks.length,
        features: features.length,
        furniture: furnitureCount,
        nonCraftable: items.filter((item) => !item.craftable).length,
      },
    }

    await mkdir(dataDir, { recursive: true })
    await writeFile(path.join(dataDir, 'items.json'), `${JSON.stringify(items, null, 2)}\n`)
    await writeFile(path.join(dataDir, 'recipes.json'), `${JSON.stringify(recipes, null, 2)}\n`)
    await writeFile(
      path.join(dataDir, 'craftMeta.json'),
      `${JSON.stringify({ benches, perks, features }, null, 2)}\n`
    )
    await writeFile(path.join(dataDir, 'icons.json'), `${JSON.stringify(icons, null, 2)}\n`)
    await writeFile(path.join(dataDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`)

    console.log('Готово:')
    console.log(`  commit: ${refInfo.commit || 'local'} (${refInfo.ref})`)
    console.log(`  items.json: ${items.length} (не крафтится: ${meta.counts.nonCraftable})`)
    console.log(`  recipes.json: ${recipes.length}`)
    console.log(`  icons.json: ${icons.length} (скопировано PNG: ${copiedIcons})`)
    console.log(
      `  benches: ${benches.length}, perks: ${perks.length}, features: ${features.length}, furniture: ${furnitureCount}`
    )
  } finally {
    await cleanup()
  }
}

main().catch((error) => {
  console.error('fetch-data: ошибка:', error.message)
  process.exitCode = 1
})
