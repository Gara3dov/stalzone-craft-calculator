export interface ClipboardApi {
  writeClipboardText: (text: string) => Promise<void>
}
