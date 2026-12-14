export const macDesktop =
  typeof window !== 'undefined' &&
  '__TAURI_INTERNALS__' in window &&
  /Macintosh/.test(navigator.userAgent);
