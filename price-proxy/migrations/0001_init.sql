-- Кэш цен аукциона.
-- unit_price = NULL означает «данных нет» (кэшируется на 30 минут).
CREATE TABLE IF NOT EXISTS prices (
  item TEXT NOT NULL,
  region TEXT NOT NULL,
  unit_price INTEGER,
  source TEXT,
  samples INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (region, item)
);

-- Кэш OAuth-токена client_credentials (одна строка).
CREATE TABLE IF NOT EXISTS oauth_token (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  access_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Служебные значения: например, paused_until (мс) после HTTP 429 от API.
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Суточный счётчик обращений к API EXBO (day — UTC YYYY-MM-DD).
CREATE TABLE IF NOT EXISTS api_usage (
  day TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);
