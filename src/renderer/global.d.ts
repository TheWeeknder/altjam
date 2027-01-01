import type { AltJamApi } from '../shared/ipc.js';

declare global {
  interface Window {
    /** Exposed by the preload: the only way the page talks to the main process. */
    altjam: AltJamApi;
  }
}

export {};
