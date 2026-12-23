# STALZONE Price Proxy (Cloudflare Worker + D1)

Кэширующий прокси цен аукциона STALZONE (EXBO) на Cloudflare Workers и D1.
Наружу отдаёт только производные данные: медиану цены за 1 шт. по последним
20 продажам или минимальную цену выкупа за 1 шт. по активным лотам.

## API

### `GET /health`

```json
{ "ok": true }
```

### `POST /v1/prices`

Тело: `{ "region": "RU", "items": ["009n9", "00w01"] }` — не более 20 предметов.
Регионы: `RU`, `EU`, `NA`, `SEA`, `NEA`. ID предметов — только из `data/items.json`
(список сгенерирован в `src/knownItems.ts`).

Ответ:

```json
{
  "region": "RU",
  "prices": {
    "009n9": {
      "unitPrice": 1234,
      "source": "history",
      "samples": 20,
      "updatedAt": "2026-12-23T10:00:00.000Z",
      "stale": false
    }
  }
}
```

`unitPrice: null`, `source: null`, `samples: 0` — данных нет. `stale: true` —
значение взято из устаревшего кэша (например, во время паузы после HTTP 429).
Ошибки — короткий JSON `{ "error": "..." }` без внутренних деталей.

## Что нужно сделать вручную

Все команды выполняются в папке `price-proxy` (Node.js 20+).

1. Установить зависимости:

   ```powershell
   cd price-proxy
   npm install
   ```

2. Войти в Cloudflare (откроется браузер):

   ```powershell
   npx wrangler login
   ```

3. Создать базу D1 и скопировать `database_id` в `wrangler.toml`
   (вместо `REPLACE_WITH_D1_DATABASE_ID`):

   ```powershell
   npx wrangler d1 create stalzone-prices-db
   ```

4. Применить миграцию схемы к удалённой D1:

   ```powershell
   npx wrangler d1 migrations apply stalzone-prices-db --remote
   ```

5. Установить секреты. Значения вводите сами в приглашении команд (они не
   попадают в код, логи и репозиторий; файл `.dev.vars` создавать не нужно):

   ```powershell
   npx wrangler secret put CLIENT_ID
   npx wrangler secret put CLIENT_SECRET
   ```

6. Задеплоить Worker:

   ```powershell
   npx wrangler deploy
   ```

7. Проверить:

   ```powershell
   curl.exe https://stalzone-prices.<ваш-субдомен>.workers.dev/health

   curl.exe -X POST https://stalzone-prices.<ваш-субдомен>.workers.dev/v1/prices `
     -H "Content-Type: application/json" `
     -d '{\"region\":\"RU\",\"items\":[\"009n9\"]}'
   ```

   В PowerShell для `curl.exe` кавычки в `-d` экранируются обратным слешем;
   в cmd/bash можно использовать обычный JSON.

8. Пересобрать список известных предметов после обновления `data/items.json`:

   ```powershell
   npm run generate-items
   ```

## Тесты и проверка типов

```powershell
npm test
npm run typecheck
```

Тесты подменяют ответы API EXBO и используют in-memory хранилище вместо D1:
проверяются медиана и пересчёт на 1 шт., запасной вариант по лотам, TTL кэша
(20 минут / 30 минут для «нет данных»), лимит 20 предметов, неизвестный ID,
обновление токена при 401, пауза после 429, суточный лимит и защита запросов.

## Логи, лимиты и наблюдение

- Логи Worker (без IP и тел запросов):

  ```powershell
  npx wrangler tail
  ```

- Суточный счётчик обращений к API EXBO (D1):

  ```powershell
  npx wrangler d1 execute stalzone-prices-db --remote --command "SELECT day, count FROM api_usage ORDER BY day DESC LIMIT 7;"
  ```

- Текущая пауза после 429 (мс Unix time, `paused_until`):

  ```powershell
  npx wrangler d1 execute stalzone-prices-db --remote --command "SELECT key, value FROM meta;"
  ```

- Суточный лимит обращений к API по умолчанию — 20 000, меняется переменной
  `DAILY_API_LIMIT` в секции `[vars]` файла `wrangler.toml`. Учитываются все
  исходящие запросы к EXBO, включая получение OAuth-токена.

- Ограничение частоты запросов на клиента использует встроенный
  **Rate Limiting binding** Cloudflare (`RATE_LIMITER`, 60 запросов за 60 секунд
  на ключ клиента в каждой локации Cloudflare). Он доступен на бесплатном
  тарифе Workers (документация:
  <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>).
  Ключом служит заголовок `CF-Connecting-IP`; IP не сохраняется и не логируется.
  Binding настраивается в `wrangler.toml`; для более строгого глобального
  ограничения можно дополнительно включить правило Rate limiting в панели
  Cloudflare (Security → WAF → Rate limiting rules) для маршрута `/v1/prices`.

- Лимит подзапросов: не более 45 на один вызов Worker (2 батча D1 + до 43
  исходящих запросов к API), запас под лимит бесплатного тарифа (50).

## Устройство

- `src/app.ts` — обработчик запроса: валидация, rate limiting, кэш, OAuth,
  пауза после 429, суточный счётчик, санитизация ошибок.
- `src/pricing.ts` — расчёт цены (портированы функции из `src/shared/auction.ts`
  приложения, чтобы результаты совпадали).
- `src/store.ts` — чтение/запись состояния в D1 батчами.
- `src/knownItems.ts` — сгенерированный список известных ID предметов.
- `migrations/0001_init.sql` — схема таблиц `prices`, `oauth_token`, `meta`,
  `api_usage`.

Секреты (`CLIENT_ID`, `CLIENT_SECRET`) задаются только через
`wrangler secret put`; файл `.dev.vars` и любые файлы с секретами в репозиторий
не добавляются.
