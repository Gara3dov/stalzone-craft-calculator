# AGENTS.md

Десктопное приложение (Windows): калькулятор крафтов STALZONE (бывш. STALCRAFT: X,
EXBO). Интерфейс на русском. Рабочая папка: `D:\mui project`.

## Общие правила
- Перед изменением файлов смотреть существующую структуру; не перезаписывать
  файлы без необходимости. Для точечных правок использовать `edit`, `write` только
  для создания или полной замены.
- Команды PowerShell выполнять через `shell`; пути с пробелами в кавычках.
- Не выполнять деструктивные действия без подтверждения.
- Работать по одной задаче и читать только нужные файлы. Выполнять только то,
  что пользователь явно запросил.
- После правок запускать `npm run typecheck`. Отвечать кратким итогом (2-3 строки)
  с путями файлов. При ошибках приводить точный текст ошибки и следующий шаг.
- Не выдавать непроверенные утверждения о коде и библиотеках; при сомнении
  сверяться с документацией (Context7).
- `node`, `npm`, `npx` в окружении агента могут отсутствовать в PATH; тогда
  добавлять `C:\Program Files\nodejs` в PATH для текущей команды.

## Codebase Memory (граф кода)
Используется `codebase-memory-mcp`. Приоритет поиска кода: `search_graph`,
`trace_path`, `get_code_snippet`, `check_index_coverage`, `query_graph`,
`get_architecture`. `grep`/`glob` допустимы для строк, конфигов и не-кодовых файлов
или когда графа недостаточно. После получения путей-кандидатов один раз вызвать
`check_index_coverage`; при частичном покрытии прочитать нужные диапазоны.

## Память Engram
Инструменты `tools.engram.*` (`mem_save`, `mem_search`, `mem_context` и др.).
Сохранять проверенные долгосрочные выводы по темам, а не каждое событие. После
`mem_save` обрабатывать `judgment_required` через `mem_judge`. Вызывать `mem_save`
без параметра `project` (определяется автоматически).

## Что делает приложение
- Поиск предмета по названию (Fuse.js, с допуском опечаток).
- Каталог предметов по подразделам (медицина, патроны и т.д.).
- Карточка предмета: иконка, название, описание как в игре, характеристики.
- Калькулятор: количество и список нужных ресурсов.
- Дерево крафта до базовых ресурсов; у ингредиента переключатель
  «крафтить самому / купить».

## Стек
Electron + React 19 + TypeScript + Vite (electron-vite), Fuse.js,
electron-builder. Менеджер пакетов: npm.

## Структура
- `src/main/index.ts` — главный процесс; `src/preload/` — preload.
- `src/renderer/src/` — интерфейс: `App.tsx`, `data.ts` (загрузка данных),
  `main.tsx`, стили в `assets/` (`base.css`, `main.css`).
- `src/shared/` — код без Electron: `types.ts`, `craftTree.ts` (расчёт дерева,
  защита от циклов), `appInfo.ts`.
- `data/` — `items.json`, `recipes.json`, `icons.json`, `craftMeta.json`,
  `meta.json`. Иконки создаются `npm run fetch-data` в `public/icons`.
- `scripts/fetch-data.mjs` — импорт из GitHub EXBO.

## Формат данных
- Предмет (`items.json`): `id`, `name`, `nameI18n`, `category`, `color` (ранг),
  `status`, `description`, `buffs`. В описании может быть строка «Не крафтится: ...».
  ВНИМАНИЕ: `buffs` содержит сырой мусор тултипа (`core.tooltip...`, «Вес: 0.05»,
  «0,05 кг», цвета вроде «838383»). Из него разбирать только значимые
  характеристики, остальное не показывать.
- Рецепт (`recipes.json`): `id`, `output`, `outputQty`, `inputs` [{id, qty}],
  `bench`, `category`, `subcategory`, `energy`, `requirements` (перки, приборы).
  Предмет без рецепта считается базовым ресурсом.

## Правила интерфейса
- Всё компактно: без горизонтальной прокрутки, минимум вертикальной.
- Списки предметов и ресурсов: плашки со скруглёнными углами, ширина по
  содержимому, перенос по ширине окна (один общий компонент/класс).
- Служебные данные (id, «supply/medicine · xxxxx», сырой тултип) не показывать.
- Карточка предмета: описание как в игре + только нужные характеристики по
  категории (вес, баф, использования, пробиваемость, прочность и т.п.).
- В рецепте показывать: выход, энергию, приборы/верстак и ингредиенты первого
  уровня; строку «Категория» не показывать.
- Размеры иконок и плиток адаптивные (clamp, auto-fit grid).

## Правила кода
- Логика расчёта в `src/shared`, без зависимостей от Electron.
- Данные и рецепты не хардкодить в компонентах; `data/` без просьбы не менять.
- Защита от циклических рецептов при рекурсии остаётся.

## Команды
- `npm run dev` — запуск; `npm run typecheck` — проверка типов.
- `npm run build` — сборка; `npm run build:win` — установщик Windows.
- `npm run fetch-data` — собрать `data/` и `public/icons` из GitHub EXBO
  (опции: `--source <путь>`, `--ref <sha|ветка>`, `--latest`).

## Текущее состояние
- Версия приложения — из `package.json` (`2.0.0`): `app.getVersion()` в главном процессе, IPC `app:get-version` и preload; версия игры `GAME_VERSION = '09.12.26'` — в `src/shared/appInfo.ts`.
- Меню: «Навыки» (8 разделов), «Калькулятор», «Корзина» (счётчик позиций), «Сохранённые расчёты», «Настройки», «Справка»; поиск Fuse.js с подсказками; общие плашки — `components/Chip.tsx` (класс `.chip`, размеры sm/md/lg, действия ★ и «+»), стили — `assets/main.css`.
- Карточка предмета: `itemDetails.ts` чистит описание/`buffs`, `ingredientUsage.ts` строит «Используется в крафте»; порядок: предмет → «Для всего крафта нужно» → «Рецепт» и «Дерево крафта» → «Калькулятор»; у рецептовых плашек в каталоге и «Где используется» есть «+» (1 крафт в корзину).
- Калькулятор: `craftCalculator.ts` + `components/CraftCalculator.tsx` — рекурсивные таблицы, «крафтить/купить», «Есть», цены, «В корзину», сравнение цен, отметка «✓ Куплено» (прибавляет «Докупить» к «Есть», повторное нажатие возвращает прежнее), защита от циклов.
- Прибыль и требования: `profitCalculator.ts` (себестоимость, выручка, прибыль, «Считать имеющееся по цене»), `craftRequirements.ts` (энергия, приборы/верстаки, перки), `craftTree.ts` + `CraftTreeView` (свёрнутые узлы, показ циклов).
- Корзина: `cartCalculator.ts` + `components/CartView.tsx` — суммирует крафты, общая таблица базовых ресурсов, «Есть»/цены/«✓ Куплено», очистка, копирование списка (`copyList.ts`, `clipboard.ts`, `CopyListButton.tsx`).
- Сохранённые расчёты: `savedCalculations.ts` (чистые функции снимков, итогов, списка) + `SavedCalculationsView.tsx`, `NamePromptDialog.tsx`; кнопка «Сохранить расчёт» в калькуляторе и корзине, «Открыть»/«Переименовать»/«Удалить», название, предмет/«Корзина», сумма докупки, дата.
- Аукцион: `src/shared/auction.ts`, `src/main/auction.ts`, `src/renderer/src/auction.ts` — цены из истории (медиана) и лотов (минимум) EXBO, демо-режим; ключи — только в `userData/auction-settings.json` (шифруются `safeStorage`, если доступно), не в localStorage и не в экспорте; пометки цены/времени — localStorage `...auction-marks.v1`.
- Избранное (★), недавние (до 12), тема dark/light (`data-theme`) и язык ru/en (`i18n.ts`, переключатели в шапке) — в localStorage; горячие клавиши: Ctrl+K или `/` — поиск, ↑/↓ и Enter — выбор, Esc — закрыть/очистить; в таблицах Enter — следующая строка, только цифры.
- Навигация «Назад/Вперёд»: стек экранов в `App.tsx`, кнопки ←/→ в шапке, Alt+←/→ и боковые кнопки мыши (3/4); история не сбрасывает введённые значения; последний экран/предмет/навык и размеры/позиция/развёрнутость окна восстанавливаются (`session.v1`, `main/windowState.ts` → `userData/window-state.json`, проверка видимости на мониторах).
- Экспорт/импорт (`userData.ts`, `main/index.ts`, preload, `App.tsx`): JSON версии 1 — `calculators` (`qty`, `salePrice`, `rows` с `have`/`mode`/`bought`, `prices`), `cart` (`items`, `have`, `prices`, `bought`), `savedCalculations`, `favorites`, `recent`, `theme`, `language`; старые файлы без `cart`/`savedCalculations` совместимы; импорт заменяет данные и сбрасывает пометки аукциона.
- Справка: `components/HelpView.tsx` — 8 сворачиваемых разделов (горячие клавиши, экспорт/импорт, калькулятор, корзина, сохранённые расчёты, аукцион, данные, обновления); правило: новая пользовательская функция получает 1–2 строки в «Справку», а тексты — через `i18n.ts` (ru/en).
- Обновления: `electron-updater`, `main/updater.ts`, `UpdatesSettings.tsx`, `UpdateNotice.tsx`, `updateClient.ts` (флаги автопроверки в localStorage); ручная кнопка «Проверить обновления» в настройках; флаг `UPDATES_ENABLED = false` в `src/shared/update.ts` отключает проверки, сеть и уведомления. Проект пока локальный: git remote/GitHub-репозиторий не подключён; `electron-builder.yml` содержит `publish` на `gara3dov/stalzone-craft-calculator` для будущих релизов.
- Логика расчёта — в `src/shared/` без Electron: `craftCalculator.ts`, `profitCalculator.ts`, `cartCalculator.ts`, `craftTree.ts`, `craftRequirements.ts`, `itemDetails.ts`, `ingredientUsage.ts`, `savedCalculations.ts`, `userData.ts`, `auction.ts`, `copyList.ts`, `clipboard.ts`, `update.ts`, `localization.ts`, `appInfo.ts`, `types.ts`; UI — `App.tsx`, `data.ts`, `i18n.ts`, `components/`, стили — `assets/main.css`.
- Хранение пользовательских данных: localStorage-ключи `stalzone-craft-calculator.v1` (калькуляторы), `.cart.v1`, `.saved-calculations.v1`, `.favorites.v1`, `.recent.v1`, `.theme.v1`, `.language.v1`, `.auction-marks.v1`, `.session.v1`, `.update-auto-check.v1`, `.update-last-check.v1`; ключи аукциона — отдельно в `userData/auction-settings.json` и в экспорт/импорт и localStorage не входят.
- Данные: `data/items.json` (435), `recipes.json` (373), `craftMeta.json`, `icons.json` (435), `meta.json` из фиксированного commit EXBO; JSON статически импортируются, PNG-иконки — в `public/icons/<категория>/`; пересборка — `npm run fetch-data` (опции `--source`/`--ref`/`--latest`), отдельной кнопки обновления каталога нет.
- Сборка: `npm run dev`, `npm run typecheck`, `npm run build` (typecheck + electron-vite, результат в `out/`), `npm run build:win` (NSIS-установщик в `dist/`, `stalzone-craft-calculator-<version>-setup.exe`, иконка `build/icon.png`), `npm run build:unpack`; `build:win` без `--publish` ничего не публикует.
