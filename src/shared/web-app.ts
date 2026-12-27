/** The browsers whose web apps count as their own apps (D56). */
export const BROWSERS: readonly string[] = ['msedge.exe', 'chrome.exe', 'brave.exe'];

/**
 * A web app (a website installed through Edge, Chrome or Brave, D56) runs in the browser's process.
 * Its key is `<Windows app ID>@<browser>`, e.g. "example.com-1A2B3C4D_x!App@msedge.exe": it still ends
 * in ".exe", so it's stored and compared like any program file name.
 */
const KEY = new RegExp(`^.+@(${BROWSERS.join('|').replaceAll('.', '\\.')})$`, 'i');

/** The browser of a web app's key ("msedge.exe"), or null for a normal program. */
export function webAppBrowser(processName: string): string | null {
  return KEY.exec(processName)?.[1] ?? null;
}
