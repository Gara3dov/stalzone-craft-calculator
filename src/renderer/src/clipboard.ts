export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to the Electron clipboard through preload.
  }
  try {
    if (typeof window !== 'undefined' && window.api?.writeClipboardText) {
      await window.api.writeClipboardText(text)
      return true
    }
  } catch {
    // Nothing else to try.
  }
  return false
}
