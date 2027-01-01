/**
 * The settings window's preload. Sandboxed, so it must be CommonJS and may only require
 * 'electron'; the imports from shared are types only and vanish at build. It exposes
 * `window.altjam` (invoke on known channels, and the state and Now Playing pushes) and never ipcRenderer itself.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { AltJamApi, AppState, Channel, NowPlayingView } from '../shared/ipc.js';

// Every channel of IpcApi. The main process has its own list (ipc/validate.ts), which can't be required here.
const CHANNELS = [
  'state:get',
  'profiles:create',
  'profiles:rename',
  'profiles:delete',
  'profiles:add-app',
  'profiles:remove-app',
  'profiles:set-playlist',
  'profiles:set-quiet',
  'settings:update',
  'ignored:add',
  'ignored:remove',
  'apps:recent',
  'apps:running',
  'playlists:list',
  'playlists:cover',
  'playlists:length',
  'playlists:open',
  'nowplaying:get',
  'nowplaying:open',
  'player:control',
  'player:volume',
  'account:set-client-id',
  'account:sign-in',
  'account:cancel-sign-in',
  'account:sign-out',
  'redirect-uri:copy',
  'web:open',
  'playback:test',
  'hold:start',
  'hold:stop',
  'startup:set',
  'notifications:set',
  'glass:set',
  'text-size:set',
] as const satisfies readonly Channel[];

// Compile-time check that the list has every channel.
type Missing = Exclude<Channel, (typeof CHANNELS)[number]>;
const allChannelsListed: Missing extends never ? true : Missing = true;
void allChannelsListed;

const allowed = new Set<string>(CHANNELS);

const api: AltJamApi = {
  invoke: (channel, request) =>
    allowed.has(channel)
      ? ipcRenderer.invoke(channel, request)
      : Promise.reject(new Error(`Unknown channel: ${String(channel)}`)),
  onStateChanged: (listener) => {
    ipcRenderer.on('state:changed', (_event, state: AppState) => listener(state));
  },
  onNowPlaying: (listener) => {
    ipcRenderer.on('nowplaying:changed', (_event, view: NowPlayingView) => listener(view));
  },
};

contextBridge.exposeInMainWorld('altjam', api);
