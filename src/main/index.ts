import path from 'node:path';
import { app, clipboard, dialog, nativeImage, Notification, shell, systemPreferences } from 'electron';
import { accentColor, accountView, buildAppState } from './app-state.js';
import { AppNames } from './apps/app-names.js';
import { RecentApps } from './apps/recent-apps.js';
import { listApps } from './apps/running-apps.js';
import { resolveWebApps, WebApps, withWebApps } from './apps/web-apps.js';
import { resolveClientId, saveClientId } from './config/client-id.js';
import { appKey } from './core/config.js';
import { Switcher } from './core/switcher.js';
import { ConfigService, coreProfileId } from './data/config-service.js';
import { ProfileService } from './data/profile-service.js';
import { SettingsService } from './data/settings-service.js';
import { createSqliteStore } from './data/sqlite-repositories.js';
import { Db } from './db/database.js';
import { focusTracker } from './focus/focus-tracker.js';
import { PaymoWatcher } from './focus/paymo-watcher.js';
import { createHandlers } from './ipc/handlers.js';
import { registerIpc } from './ipc/register.js';
import { log, logToFile } from './log.js';
import { Covers } from './music/covers.js';
import { PlaylistLengths } from './music/lengths.js';
import { setupMusic } from './music/setup.js';
import { NowPlaying } from './now-playing.js';
import { moveOldData } from './old-name.js';
import { PlayController } from './play-controller.js';
import { realScheduler } from './scheduler.js';
import { Startup } from './startup.js';
import { StateHub } from './state-hub.js';
import { NotifySetting, SwitchNotifier, type Notice } from './switch-notifier.js';
import { createTray, type AppTray } from './tray/tray.js';
import { clockTime, holdText, type HoldMinutes, type HoldView } from '../shared/hold.js';
import type { Hold } from './core/types.js';
import { glassSetting, textSizeSetting } from './window/saved-choice.js';
import { registerAppScheme, serveAppProtocol, SettingsWindow } from './window/settings-window.js';

// Kept at module level so the tray icon isn't garbage-collected.
let tray: AppTray | undefined;
// The last notification, so its click still opens AltJam after the toast has moved to the notification centre.
let lastNotice: Notification | undefined;

// One copy only (D32): a second one would share altjam.db and switch music too. The lock is per
// userData folder and exe name, so `npm start` (electron.exe) doesn't block the packaged app.
if (!takeOldData()) {
  app.exit();
} else if (!app.requestSingleInstanceLock()) {
  log('another copy is running, so this one quits');
  app.quit();
} else {
  registerAppScheme(); // must happen before ready
  // A tray app: closing the settings window must not quit it.
  app.on('window-all-closed', () => {});

  app
    .whenReady()
    .then(main)
    .catch((error: unknown) => {
      log(`startup failed: ${String(error)}`);
      app.quit();
    });
}

/** Moves playapp's data here on the first start with the new name (D71), then starts the log. */
function takeOldData(): boolean {
  const dataDir = app.getPath('userData');
  try {
    const moved = moveOldData(dataDir);
    logToFile(dataDir);
    if (moved) log("playapp's data folder is now AltJam's");
    return true;
  } catch (error) {
    console.log(`could not move playapp's data: ${String(error)}`); // no log file: the folder must stay empty
    dialog.showErrorBox(
      'Close playapp first',
      "AltJam is playapp's new name. It can't take over your profiles while playapp is open.\n\n" +
        'Right-click the playapp icon in the tray, choose Quit, then start AltJam again.',
    );
    return false;
  }
}

async function main(): Promise<void> {
  const dataDir = app.getPath('userData');
  // Windows shows toasts only for an app ID that a Start menu shortcut carries (D45): the installer's,
  // the electron-builder appId. `npm start` has its own (D55): Electron makes an Electron.lnk with the
  // ID in use, and with the installed app's ID, that app's toasts would show Electron's icon and name.
  // The ID keeps the old name (D71), so Windows and the installer see an update of the same app.
  app.setAppUserModelId(app.isPackaged ? 'dev.playapp.app' : 'dev.playapp.app.dev');
  const distDir = path.join(app.getAppPath(), 'dist');
  // Profiles and settings live in userData/altjam.db (D8), never in the repo.
  const db = Db.open(path.join(dataDir, 'altjam.db'));
  const store = createSqliteStore(db);

  const clientId = resolveClientId({ packaged: app.isPackaged, repoDir: app.getAppPath(), dataDir, meta: store.meta });
  const canChangeId = app.isPackaged && clientId?.source !== '.env';
  const mock = clientId === null && !app.isPackaged; // only for development (D72)
  const music = await setupMusic(clientId?.id ?? null, mock, dataDir, (text) => stateHub.setStatus(text));
  const account = () => accountView(music.auth, music.isSigningIn(), canChangeId);
  // No folder path: it has the Windows user name in it, and people share this log.
  log(`AltJam starting (provider: ${music.provider.name}, Client ID: ${clientId?.source ?? 'none'})`);

  // electron.exe in dev, AltJam.exe packaged: its tray menu takes focus and must not cancel a dwell.
  const ownProcess = path.win32.basename(process.execPath);
  const configService = new ConfigService(store, ownProcess);
  const profiles = new ProfileService(store, configService, ownProcess);
  const settings = new SettingsService(store, configService, ownProcess);
  const config = configService.build();
  log(`profiles: ${config.profiles.length} active`);

  serveAppProtocol(distDir);
  const covers = new Covers(fetch); // in memory only (D41)
  const lengths = new PlaylistLengths((uri) => music.provider.playlistLength(uri)); // in memory only (D44)
  const nowPlaying = new NowPlaying({
    player: music.player,
    art: (url) => covers.artDataUrl(url),
    scheduler: realScheduler,
    push: (view) => settingsWindow.sendNowPlaying(view),
    log,
  });
  const settingsWindow = new SettingsWindow(distDir, !app.isPackaged, log, (visible) => nowPlaying.setVisible(visible));
  app.on('second-instance', () => {
    log('second copy started: opening settings');
    settingsWindow.open();
  });
  const startup = new Startup(app.isPackaged, {
    willLaunch: () => app.getLoginItemSettings().executableWillLaunchAtLogin,
    set: (openAtLogin) => app.setLoginItemSettings({ openAtLogin }),
    oldEntries: () =>
      app.getLoginItemSettings({ path: path.join(path.dirname(process.execPath), 'playapp.exe') }).launchItems,
    remove: (name) => app.setLoginItemSettings({ openAtLogin: false, name }),
  });
  startup.replaceOld();
  const notifySetting = new NotifySetting(store.meta); // D45, on unless turned off
  const glass = glassSetting(store.meta); // D47
  const textSize = textSizeSetting(store.meta); // D68
  settingsWindow.setTextSize(textSize.get());
  /** The database profile for one of the core's ids. */
  const profileFor = (id: string | null) => profiles.list().find((p) => coreProfileId(p.id) === id);
  const stateHub: StateHub = new StateHub(music.initialStatus, {
    tray: (text) => tray?.setStatus(text),
    window: () => (settingsWindow.isOpen() ? settingsWindow : null),
    build: (trayStatus) => {
      const current = profileFor(switcher.currentProfileId());
      return buildAppState({
        profiles: profiles.list(),
        settings: settings.get(),
        ignoredApps: settings.ignoredApps(),
        account: account(),
        trayStatus,
        hold: holdView(switcher.holdState()),
        pausedUntil: switcher.pausedUntil(),
        startup: startup.view(),
        notifications: notifySetting.isOn(),
        glass: glass.get(),
        textSize: textSize.get(),
        ownProcess,
        accent: accentColor(systemPreferences.getAccentColor()),
        playingProfileId: current === undefined || current.quiet ? null : current.id,
      });
    },
  });
  systemPreferences.on('accent-color-changed', () => stateHub.publish());

  // "Keep current music" (D31): in memory only, so a restart starts with switching on.
  let releasingByUser = false;
  const onHoldChanged = (hold: Hold | null) => {
    if (hold === null) {
      player.allowSwitching(); // music picked by hand during the hold isn't an override
      if (!releasingByUser) log('hold: off (timer)');
    }
    tray?.setHold(holdText(holdView(hold), clockTime));
    stateHub.publish();
  };
  // The manual-override pause ran out by itself (D49): like Resume switching, minus the button (D57).
  const onPauseOver = () => {
    log('pause: off (timer)');
    player.resume();
    stateHub.publish(); // the window drops its "Switching paused" card (D50)
    notifier.pauseOver();
  };
  const switcher = new Switcher(
    config,
    realScheduler,
    (effect) => void player.handle(effect),
    onHoldChanged,
    onPauseOver,
  );
  configService.onChange((next) => switcher.updateConfig(next)); // edits take effect live (D23)
  const notifier = new SwitchNotifier({
    isOn: () => notifySetting.isOn(),
    pauseMinutes: () => settings.get().manualOverrideMs / 60_000,
    show: (notice) => showNotice(notice, () => settingsWindow.open()),
    log,
  });
  const player = new PlayController(
    music.provider,
    (profileId, outcome) => switcher.playResult(profileId, outcome),
    (text) => stateHub.setStatus(text),
    log,
    (profileId) => profileFor(profileId)?.name ?? 'profile',
    (profileId, result, quiet) => {
      const profile = profileFor(profileId);
      notifier.played(result, { name: profile?.name ?? 'profile', playlistName: profile?.playlist?.name ?? null }, quiet);
    },
  );

  // Focus changes drive the core.
  const recentApps = new RecentApps();
  const appNames = new AppNames(); // D52, in memory
  const watcher = new PaymoWatcher();
  const webApps = new WebApps();
  const onFocus = focusTracker({
    switcher,
    isKnown: (key) =>
      [...profiles.list().flatMap((p) => p.apps), ...settings.ignoredApps()].some((a) => appKey(a) === appKey(key)),
    onApp: ({ processName, description }) => {
      recentApps.record(processName, description);
      appNames.remember(processName, description);
      // An app typed in by hand gets its official name the first time it is focused (D52).
      if (profiles.nameApp(processName, description)) stateHub.publish();
    },
    log,
  });
  watcher.start(resolveWebApps((browser) => webApps.focused(browser), onFocus));

  const startHold = (minutes: HoldMinutes, source: string): HoldView => {
    log(`${source}: keep current music`);
    switcher.hold(minutes === null ? null : minutes * 60_000);
    log(`hold: on (${minutes === null ? 'until turned off' : `${minutes} min`})`);
    return holdView(switcher.holdState());
  };
  /** Resume and "Let AltJam switch again": ends the hold and the manual-override pause. */
  const letSwitchAgain = (source: string): HoldView => {
    const resumed = player.resume();
    releasingByUser = true;
    const released = switcher.release();
    releasingByUser = false;
    if (resumed) {
      switcher.resumeAuto();
      stateHub.publish(); // after the core resumed, so the window drops its paused card (D50)
    }
    log(`${source}${resumed || released ? '' : ' (nothing to resume)'}`);
    if (released) log('hold: off (by you)');
    return holdView(switcher.holdState());
  };

  /** From the window or the tray: Now Playing asks again right after it (D61). */
  const signIn = async (): Promise<void> => {
    stateHub.setStatus(await music.signIn());
    nowPlaying.soon(0);
  };
  /** After a sign-out or another Client ID: the covers and lengths belong to the account that left. */
  const signedOut = (status: string): void => {
    covers.clear();
    lengths.remember([]);
    stateHub.setStatus(status);
    nowPlaying.soon(0);
  };

  registerIpc(
    createHandlers({
      profiles,
      settings,
      state: () => stateHub.snapshot(),
      account,
      recentApps: () => recentApps.list(),
      runningApps: async (all) => {
        const [programs, web] = await Promise.all([listApps(!all), webApps.open()]);
        const apps = withWebApps(programs, web);
        for (const a of apps) appNames.remember(a.processName, a.description);
        return apps;
      },
      appName: (processName) => appNames.nameOf(processName),
      playlists: music.provider,
      covers,
      lengths,
      openInSpotify: (uri) => shell.openExternal(uri),
      nowPlaying,
      player: music.player,
      playPressed: () => {
        if (player.resume()) {
          switcher.resumeAuto(); // clears "Paused by you", like the tray's Resume
          stateHub.publish();
        }
        log('window: play');
      },
      signIn,
      cancelSignIn: () => music.cancelSignIn(),
      signOut: async () => signedOut(await music.signOut()),
      setClientId: async (id) => {
        saveClientId(store.meta, id);
        signedOut(await music.setClientId(id));
      },
      copyText: (text) => clipboard.writeText(text),
      openWeb: (url) => shell.openExternal(url),
      testPlayback: (profileId, uri) => player.test(profileId, uri),
      holdStart: (minutes) => startHold(minutes, 'window'),
      holdStop: () => letSwitchAgain('window: let AltJam switch again'),
      setStartup: (on) => {
        const view = startup.set(on);
        log(`start with Windows: ${view.on ? 'on' : 'off'}`);
        return view;
      },
      setNotifications: (on) => {
        log(`notifications: ${on ? 'on' : 'off'}`);
        return notifySetting.set(on);
      },
      setGlass: (level) => {
        log(`window glass: ${level}`);
        return glass.set(level);
      },
      setTextSize: (size) => {
        log(`text size: ${size}`);
        settingsWindow.setTextSize(size);
        return textSize.set(size);
      },
      ownProcess,
      changed: () => stateHub.publish(),
      log,
    }),
    log,
  );

  tray = createTray({
    onOpenSettings: () => {
      log('tray: open settings');
      settingsWindow.open();
    },
    onSignIn: () => {
      log('tray: sign in');
      if (account().status === 'noClientId') settingsWindow.open(); // the steps are there (D72)
      else void signIn();
    },
    onHold: (minutes) => void startHold(minutes, 'tray'),
    onResume: () => void letSwitchAgain('tray: resume'),
    onQuit: () => {
      log('quitting');
      watcher.stop();
      webApps.stop();
      switcher.dispose();
      db.close();
      tray?.destroy();
      app.quit();
    },
  });
  tray.setStatus(music.initialStatus);

  // First run (D35): with no profiles, open the window once so the setup steps are seen.
  if (profiles.list().length === 0) {
    log('no profiles yet: opening settings');
    settingsWindow.open();
  }
}

/** A Windows notification with the AltJam icon (D45); a click on it runs `onClick`. */
function showNotice(notice: Notice, onClick: () => void): void {
  if (!Notification.isSupported()) return;
  const icon = nativeImage.createFromPath(path.join(app.getAppPath(), 'assets', 'icon.ico'));
  lastNotice = new Notification({ title: notice.title, body: notice.body, icon });
  lastNotice.on('click', onClick);
  lastNotice.show();
}

function holdView(hold: Hold | null): HoldView {
  return hold === null ? { on: false } : { on: true, until: hold.until };
}
