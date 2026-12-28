import type { AppState, NowPlayingView } from '../shared/ipc.js';
import { createActions } from './actions.js';
import { h, patch, setVariable } from './dom.js';
import { invoke } from './invoke.js';
import { clock, progressAt, selectedAfterChange } from './model.js';
import { tint } from './tint.js';
import { clearPlaylists, initialUi, resetEditor } from './ui.js';
import { nowPlayingPage } from './views/now-playing.js';
import { profileEditor } from './views/profile-editor.js';
import { settingsPage } from './views/settings.js';
import { setupLeads, setupPanel } from './views/setup.js';
import { sidebar } from './views/sidebar.js';

const found = document.getElementById('app');
if (found === null) throw new Error('settings.html has no #app element');
const root: HTMLElement = found;

/** The window's state and its actions, from the first app state on. */
let shown: ReturnType<typeof start> | null = null;
/** The latest Now Playing view, kept even before the first app state arrives. */
let nowPlaying: NowPlayingView = { kind: 'nothing' };
let lastAccount: AppState['account']['status'] | null = null;

function start(app: AppState) {
  const ui = initialUi(app, nowPlaying);
  return { ui, act: createActions(ui, root, render) };
}

function render(): void {
  if (shown === null || shown.ui.volumeHeld) return;
  const { ui, act } = shown;
  const selected = ui.app.profiles.find((p) => p.id === ui.selectedId);
  const page =
    ui.tab === 'settings'
      ? settingsPage(ui, act)
      : ui.tab === 'profile' && selected !== undefined
        ? profileEditor(ui, selected, act)
        : setupLeads(ui)
          ? null
          : nowPlayingPage(ui, act);
  patch(root, sidebar(ui, act), h('main', { class: 'content' }, ui.tab === 'now' ? setupPanel(ui, act) : null, page));
}

/** Between pushes, the progress bar and time move on their own, without a full render. */
function tick(): void {
  if (nowPlaying.kind !== 'track' || !nowPlaying.isPlaying) return;
  const elapsed = progressAt(nowPlaying, Date.now());
  // The big page's bar and time, or the sidebar box's bar (D46): only one player is on screen.
  for (const bar of root.querySelectorAll<HTMLProgressElement>('[data-key="np-progress"], [data-key="mini-progress"]')) {
    bar.value = elapsed;
  }
  const time = root.querySelector<HTMLElement>('[data-key="np-elapsed"]');
  if (time !== null) time.textContent = clock(elapsed);
}

function receiveNowPlaying(view: NowPlayingView): void {
  nowPlaying = view;
  tint(view.kind === 'track' ? view.art : null);
  if (shown === null) return;
  shown.ui.nowPlaying = view;
  render();
}

function receive(app: AppState): void {
  setVariable('--accent-system', app.accent); // without it, the CSS default blue is used
  document.documentElement.dataset.glass = app.glass; // D47: the CSS picks the veil from it
  shown ??= start(app);
  const { ui, act } = shown;
  ui.app = app;
  const selectedId = selectedAfterChange(app.profiles, ui.selectedId);
  if (selectedId !== ui.selectedId) resetEditor(ui, selectedId);
  if (ui.tab === 'profile' && ui.selectedId === null) ui.tab = 'now';

  // Once signed in (or in mock mode), load the playlists quietly: the profile cards get their covers (D42).
  const { status } = app.account;
  if (status !== lastAccount && (status === 'signedIn' || status === 'mock')) act.loadPlaylists();
  if (status === 'signedOut' && lastAccount === 'signedIn') clearPlaylists(ui);
  lastAccount = status;
  act.loadLength(); // the open profile may have a new playlist
  render();
}

window.playapp.onStateChanged(receive);
window.playapp.onNowPlaying(receiveNowPlaying);
setInterval(tick, 1000);
const [first, current] = await Promise.all([invoke('state:get', undefined), invoke('nowplaying:get', undefined)]);
if (current.ok) receiveNowPlaying(current.value);
if (first.ok) receive(first.value);
else root.replaceChildren(h('p', { class: 'error' }, first.error.message));
