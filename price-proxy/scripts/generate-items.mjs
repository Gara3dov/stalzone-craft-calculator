// Генерирует src/knownItems.ts из data/items.json приложения.
// Запуск из price-proxy: npm run generate-items
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const itemsPath = join(root, '..', 'data', 'items.json')
const outputPath = join(root, 'src', 'knownItems.ts')

const items = JSON.parse(await readFile(itemsPath, 'utf8'))
if (!Array.isArray(items)) {
  throw new Error('data/items.json: ожидался массив')
}

const ids = []
const seen = new Set()
for (const item of items) {
  if (item && typeof item.id === 'string') {
    const id = item.id.trim()
    if (id && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
}
ids.sort()

const content = `// Сгенерировано scripts/generate-items.mjs из data/items.json. Не редактировать вручную.\nexport const KNOWN_ITEM_IDS: readonly string[] = ${JSON.stringify(ids, null, 2)}\n\nexport const KNOWN_ITEM_ID_SET: ReadonlySet<string> = new Set(KNOWN_ITEM_IDS)\n`

await writeFile(outputPath, content, 'utf8')
console.log(`knownItems.ts: ${ids.length} предметов`)
