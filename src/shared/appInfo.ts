// Версия приложения берётся из package.json: app.getVersion() в главном процессе
// передаётся в интерфейс через preload (см. AppInfoApi).

// Версия игры: последний публичный патч STALZONE на дату сборки базы (09.12.26).
// Меняется вручную при выходе нового патча.
export const GAME_VERSION = '09.12.26'

export interface AppInfoApi {
  getAppVersion: () => Promise<string>
}
