import type { Channel, PlaylistChoiceView, ProfileView, Request, Response, Result } from '../shared/ipc.js';
import { invoke } from './invoke.js';
import { findPlaylist, playlistOf, renameTo, settingsChange } from './model.js';
import { type Actions, closeAppPicker, type Loadable, resetEditor, type Scope, type Ui } from './ui.js';

/**
 * What the views can do. Each action changes `ui`, asks the main process, or both, and then renders.
 * After a successful change the main process pushes the new app state, which renders too.
 */
export function createActions(ui: Ui, root: HTMLElement, render: () => void): Actions & { loadLength(): void } {
  const selected = (): ProfileView | undefined => ui.app.profiles.find((p) => p.id === ui.selectedId);

  /** A change: on failure its message is shown in `scope`; on success that error is cleared. */
  async function change<C extends Channel>(scope: Scope, channel: C, request: Request<C>): Promise<Result<Response<C>>> {
    const result = await invoke(channel, request);
    if (!result.ok) {
      ui.error = { scope, message: result.error.message };
      render();
    } else clearError(scope);
    return result;
  }

  /** Moves the focus to the control with this `data-key`, for keyboard users (D66). */
  const focus = (key: string): void => root.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();

  /** After another page took the place of the control that was used. */
  const focusTitle = (): void => root.querySelector<HTMLElement>('h1')?.focus();

  function clearError(scope: Scope): void {
    if (ui.error?.scope === scope) ui.error = null;
  }

  async function load<T>(fetch: () => Promise<Result<T>>, store: (value: Loadable<T>) => void): Promise<void> {
    store({ status: 'loading' });
    render();
    const result = await fetch();
    store(result.ok ? { status: 'ready', value: result.value } : { status: 'failed', message: result.error.message });
    render();
  }

  let renderTimer: ReturnType<typeof setTimeout> | null = null;

  /** Many covers arrive close together: one render for all that came within 50 ms. */
  function renderSoon(): void {
    renderTimer ??= setTimeout(() => {
      renderTimer = null;
      render();
    }, 50);
  }

  /**
   * Asks for each cover; the main process reads at most 4 at a time (D41). A new list or a sign-out
   * replaces `ui.covers`, so covers still coming for an earlier list are dropped.
   */
  function loadCovers(playlists: PlaylistChoiceView[], covers: Ui['covers']): void {
    for (const p of playlists) {
      if (!p.hasCover) continue;
      void invoke('playlists:cover', { uri: p.uri }).then((result) => {
        if (covers !== ui.covers) return;
        covers[p.uri] = result.ok ? result.value : null;
        renderSoon();
      });
    }
  }

  const actions: Actions & { loadLength(): void } = {
    /** The length of the open profile's playlist only (D59). The main process reads each one once. */
    loadLength() {
      const { lengths } = ui;
      const profile = selected();
      const uri = profile === undefined ? undefined : playlistOf(profile)?.uri;
      if (uri === undefined || uri in lengths || findPlaylist(ui.playlists, uri) === undefined) return;
      void invoke('playlists:length', { uri }).then((result) => {
        if (lengths !== ui.lengths) return; // a newer list, or signed out
        lengths[uri] = result.ok ? result.value : null;
        renderSoon();
      });
    },
    showTab(tab) {
      ui.tab = tab;
      ui.error = null;
      ui.settingsSaved = false;
      ui.changingId = false;
      ui.redirectCopied = false;
      render();
      window.scrollTo(0, 0);
    },
    open(profileId) {
      ui.tab = profileId === null ? 'now' : 'profile';
      resetEditor(ui, profileId);
      actions.loadLength();
      render();
      window.scrollTo(0, 0);
    },
    draft(key, value, rerender = false) {
      ui.drafts[key] = value;
      if (rerender) render();
    },
    async createProfile() {
      const created = await change('create', 'profiles:create', { name: ui.drafts.newName });
      if (!created.ok) return;
      ui.drafts.newName = '';
      ui.creating = false;
      actions.open(created.value.id);
      root.querySelector('.profile-card[aria-current]')?.scrollIntoView({ block: 'nearest' }); // in a long list
      focusTitle();
    },
    async renameProfile() {
      const profile = selected();
      if (profile === undefined) return;
      const name = renameTo(ui.drafts.rename ?? profile.name, profile.name);
      if (name === null) return;
      if (!(await change('profile', 'profiles:rename', { profileId: profile.id, name })).ok) return;
      ui.drafts.rename = null;
      render();
      focus('rename-open');
    },
    async deleteProfile() {
      const profileId = ui.selectedId;
      if (profileId === null) return;
      if (!ui.confirmDelete) {
        ui.confirmDelete = true;
        render();
        return;
      }
      if (!(await change('profile', 'profiles:delete', { profileId })).ok) return;
      actions.open(null);
      focusTitle();
    },
    showAppPicker(open) {
      if (!open) {
        closeAppPicker(ui);
        render();
        focus('app-picker');
        return;
      }
      ui.appPickerOpen = true;
      void load(
        () => invoke('apps:recent', undefined),
        (value) => (ui.recent = value),
      );
      focus('app-picker'); // when Get started opened it
    },
    async addApp(processName) {
      const profileId = ui.selectedId;
      if (profileId === null) return;
      const name = (processName ?? ui.drafts.appName).trim();
      if (!(await change('apps', 'profiles:add-app', { profileId, processName: name })).ok) return;
      if (processName === undefined) ui.drafts.appName = '';
      render();
    },
    async removeApp(processName) {
      const profileId = ui.selectedId;
      if (profileId !== null) await change('apps', 'profiles:remove-app', { profileId, processName });
    },
    loadRunning(all) {
      ui.runningAll = all;
      ui.runningPage = 0;
      void load(
        () => invoke('apps:running', { all }),
        (value) => (ui.running = value),
      );
    },
    showRunningPage(page) {
      ui.runningPage = page;
      render();
    },
    loadPlaylists(fresh = false) {
      const covers: Ui['covers'] = {};
      ui.covers = covers;
      ui.lengths = {};
      void load(
        () => invoke('playlists:list', { fresh }),
        (value) => {
          ui.playlists = value;
          if (value.status !== 'ready') return;
          loadCovers(value.value, covers);
          actions.loadLength();
        },
      );
    },
    async openPlaylist(uri) {
      await change('playlist', 'playlists:open', { uri });
    },
    showPicker(open) {
      ui.pickerOpen = open;
      ui.drafts.playlistQuery = '';
      if (!open) clearError('playlist');
      if (open && (ui.playlists.status === 'idle' || ui.playlists.status === 'failed')) actions.loadPlaylists();
      else render();
      focus(open ? 'playlist-query' : 'playlist-picker');
    },
    showCreate(open) {
      ui.creating = open;
      if (!open) clearError('create');
      render();
      focus(open ? 'new-name' : 'new-profile');
    },
    showRename(open) {
      const profile = selected();
      if (profile === undefined) return;
      ui.drafts.rename = open ? profile.name : null;
      if (!open) clearError('profile');
      render();
      if (open) root.querySelector<HTMLInputElement>('[data-key="rename"]')?.select();
      else focus('rename-open');
    },
    async control(action) {
      await change('player', 'player:control', { action });
    },
    async setVolume(percent) {
      ui.volumeHeld = false;
      // Shown at once: until the next refresh, a render would put the old volume back.
      if (ui.nowPlaying.kind === 'track') ui.nowPlaying = { ...ui.nowPlaying, volume: percent };
      await change('player', 'player:volume', { percent });
      render();
    },
    dragVolume(on) {
      if (on) {
        ui.volumeHeld = true;
        return;
      }
      // After the slider's change event, which follows this one: a render before it would undo the drag.
      setTimeout(() => {
        ui.volumeHeld = false;
        render();
      });
    },
    async openTrack() {
      await change('player', 'nowplaying:open', undefined);
    },
    async setPlaylist(choice) {
      const profileId = ui.selectedId;
      if (profileId === null) return;
      const request =
        choice === undefined
          ? { profileId, playlist: ui.drafts.playlist.trim() }
          : { profileId, playlist: choice.uri, name: choice.name };
      if (!(await change('playlist', 'profiles:set-playlist', request)).ok) return;
      if (choice === undefined) ui.drafts.playlist = '';
      ui.test = { status: 'idle' }; // the last test was of the old playlist
      actions.showPicker(false);
    },
    async setQuiet(on) {
      const profileId = ui.selectedId;
      if (profileId === null) return;
      if (!(await change('playlist', 'profiles:set-quiet', { profileId, quiet: on })).ok) return;
      ui.test = { status: 'idle' };
      ui.pickerOpen = false;
      render();
    },
    testPlayback() {
      const profileId = ui.selectedId;
      if (profileId === null || ui.test.status === 'loading') return;
      void load(
        async () => {
          const result = await invoke('playback:test', { profileId });
          return result.ok ? { ok: true as const, value: result.value.status } : result;
        },
        (value) => {
          if (ui.selectedId === profileId) ui.test = value;
        },
      );
    },
    draftSetting(key, value) {
      ui.settingDrafts[key] = value;
      if (!ui.settingsSaved) return;
      ui.settingsSaved = false;
      render();
    },
    async saveSettings() {
      const { request, errors } = settingsChange(ui.settingDrafts, ui.app.settings);
      ui.settingErrors = errors;
      if (Object.keys(request).length === 0) {
        ui.settingsSaved = Object.keys(errors).length === 0;
        if (ui.settingsSaved) ui.settingDrafts = {};
        render();
        return;
      }
      if (!(await change('settings', 'settings:update', request)).ok) return;
      ui.settingDrafts = {};
      ui.settingsSaved = true;
      render();
    },
    async ignoreApp(processName) {
      const name = (processName ?? ui.drafts.ignoreName).trim();
      if (!(await change('ignored', 'ignored:add', { processName: name })).ok) return;
      if (processName === undefined) ui.drafts.ignoreName = '';
      render();
    },
    async unignoreApp(processName) {
      await change('ignored', 'ignored:remove', { processName });
    },
    async signIn() {
      await change('account', 'account:sign-in', undefined);
    },
    async cancelSignIn() {
      await change('account', 'account:cancel-sign-in', undefined);
    },
    showClientId(open) {
      if (ui.tab !== 'settings') actions.showTab('settings');
      ui.changingId = open;
      ui.redirectCopied = false;
      ui.drafts.clientId = '';
      clearError('clientId');
      render();
      focus(open ? 'client-id' : 'change-client-id');
    },
    async saveClientId() {
      if (!(await change('clientId', 'account:set-client-id', { clientId: ui.drafts.clientId })).ok) {
        focus('client-id');
        return;
      }
      ui.drafts.clientId = '';
      ui.changingId = false;
      ui.redirectCopied = false;
      render();
      focus(ui.tab === 'settings' ? 'sign-in' : 'setup-next');
    },
    async copyRedirectUri() {
      ui.redirectCopied = (await change('clientId', 'redirect-uri:copy', undefined)).ok;
      render();
    },
    async openWeb(page) {
      await change('clientId', 'web:open', { page });
    },
    async signOut() {
      await change('account', 'account:sign-out', undefined);
    },
    async setStartup(on) {
      await change('startup', 'startup:set', { on });
    },
    async setNotifications(on) {
      await change('notifications', 'notifications:set', { on });
    },
    async setGlass(level) {
      await change('glass', 'glass:set', { level });
    },
    async setTextSize(size) {
      await change('textSize', 'text-size:set', { size });
    },
    async startHold(minutes) {
      await change('hold', 'hold:start', { minutes });
    },
    async releaseHold() {
      await change('hold', 'hold:stop', undefined);
    },
  };
  return actions;
}
