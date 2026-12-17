# Калькулятор крафтов STALZONE

Десктопное приложение (Windows) на Electron + React + TypeScript + Vite для расчёта дерева крафта предметов STALZONE.

## Структура

- `src/main` — основной процесс Electron.
- `src/preload` — preload-скрипт.
- `src/renderer/src` — React-интерфейс.
- `src/shared` — чистые функции расчёта крафта (без Electron/React).
- `data/items.json` — компактный каталог предметов.
- `data/recipes.json` — рецепты (заполняются вручную; предмет без рецепта = базовый ресурс).
- `scripts/fetch-data.mjs` — заготовка скрипта импорта данных из `stalcraft-database`.

## Команды

```bash
npm install
npm run dev        # запуск приложения в режиме разработки
npm run typecheck  # проверка типов
npm run build      # сборка (typecheck + electron-vite build)
npm run start      # запуск production-сборки
npm run build:win  # сборка установщика Windows
```

## Данные

Источник предметов и иконок: https://github.com/EXBO-Studio/stalcraft-database (реалм `ru`).
Приложение работает офлайн: данные упакованы внутрь. Рецепты хранятся отдельно в `data/recipes.json` в формате:

```json
{
  "output": "item-id",
  "outputQty": 1,
  "inputs": [{ "id": "resource-id", "qty": 2 }]
}
```

Логика расчёта крафта защищена от циклических рецептов и отделена от интерфейса.
