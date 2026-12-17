# Калькулятор крафтов STALZONE

Десктопное приложение (Windows) на Electron + React + TypeScript + Vite для расчёта дерева крафта предметов STALZONE.

Версия приложения: `1.0`. В правом нижнем углу интерфейса под версией приложения показана версия игры `09.12.26`.

## Структура

- `src/main` — основной процесс Electron.
- `src/preload` — preload-скрипт.
- `src/renderer/src` — React-интерфейс.
- `src/shared` — чистые функции расчёта крафта (без Electron/React).
- `src/shared/appInfo.ts` — версии приложения и игры для UI.
- `data/items.json` — компактный каталог предметов; у каждого есть `craftable`.
- `data/recipes.json` — все крафты верстаков из `hideout_recipes.json`.
- `data/craftMeta.json` — верстаки, навыки и объекты верстаков с человеческими названиями.
- `data/icons.json` — соответствие id предмета пути иконки.
- `data/meta.json` — источник, зафиксированный commit, дата и счётчики.
- `public/icons` — PNG-иконки, упакованные в приложение.
- `scripts/fetch-data.mjs` — импорт базы из `stalcraft-database`.

## Команды

```bash
npm install
npm run fetch-data  # обновить data/ и public/icons из GitHub EXBO
npm run dev         # запуск приложения в режиме разработки
npm run typecheck   # проверка типов
npm run build       # сборка (typecheck + electron-vite build)
npm run start       # запуск production-сборки
npm run build:win   # сборка установщика Windows
```

По умолчанию `fetch-data` использует зафиксированный commit `f8a4073d45d930cb605228c39acb684b314974dd`
(`Update: 2026-12-16`), чтобы данные были воспроизводимыми. Другие варианты:

```bash
npm run fetch-data -- --source "путь\к\stalcraft-database"
npm run fetch-data -- --ref <sha-или-ветка>
npm run fetch-data -- --latest        # то же, что --ref main
```

## Данные

Источник: https://github.com/EXBO-Studio/stalzone-database (реалм `ru`).
Приложение работает офлайн. Скрипт `fetch-data` отбирает предметы с пометкой
«Используется для крафтов», предметы с полем «Энергия», объекты убежища, а также
все предметы из `result` и `ingredients` крафтов. Бартер из `barter_recipes.json`
пока не импортируется — отложен.

Предметы, для которых нет рецепта верстака, получают `craftable: false` и пометку
«Не крафтится: можно найти или добыть в Зоне.» в описании. Та же пометка
показывается в дереве крафта и таблице расчёта (например, «Янтарная полынь`).

Требования рецептов (`perks` и `features`) выводятся человеческими названиями;
для части объектов убежища подключены иконки из EXBO.

Формат рецепта:

```json
{
  "id": "hideout-198",
  "output": "vjy3n",
  "outputQty": 4,
  "inputs": [{ "id": "zzqn2", "qty": 1 }],
  "bench": "laboratory_table",
  "category": "Медицина",
  "subcategory": "Кратковременное усиление",
  "energy": 1200,
  "requirements": { "perks": { "medicine": 4 }, "features": ["centrifuge"] }
}
```

Логика расчёта крафта защищена от циклических рецептов и отделена от интерфейса.
В расчёте можно переключать «крафтить самому / купить» для каждого крафтимого ресурса.
