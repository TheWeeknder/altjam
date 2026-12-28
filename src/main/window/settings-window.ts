import { readFile } from 'node:fs/promises';
import { release } from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, nativeTheme, protocol, session } from 'electron';
import { NOW_PLAYING_CHANGED, STATE_CHANGED, type AppState, type NowPlayingView, type TextSize } from '../../shared/ipc.js';
import { APP_SCHEME, CSP, resolveAppUrl, SETTINGS_URL } from './protocol.js';

/** Must run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }]);
}

/**
 * After ready: serves only dist/renderer and dist/shared over app://settings/, and refuses
 * every permission request (camera, notifications...) from any page.
 */
export function serveAppProtocol(distDir: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const hit = request.method === 'GET' ? resolveAppUrl(request.url, distDir) : null;
    if (hit === null) return new Response('Not found', { status: 404 });
    try {
      return new Response(new Uint8Array(await readFile(hit.file)), {
        headers: {
          'content-type': hit.mime,
          'x-content-type-options': 'nosniff',
          ...(hit.mime.startsWith('text/html') ? { 'content-security-policy': CSP } : {}),
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

/**
 * The page is see-through glass (D42): Windows 11 22H2 (build 22621) and later show Acrylic behind it,
 * always dark; older versions get a plain dark colour.
 */
const ACRYLIC = Number(release().split('.')[2] ?? 0) >= 22621;
const PLAIN_BACKGROUND = '#111417';

/** Text size (D68) as a page zoom: everything grows, not only the letters. */
const ZOOM: Record<TextSize, number> = { normal: 1, large: 1.15, extraLarge: 1.3 };
/** The smallest window at the normal text size; it grows with the zoom. */
const MIN_WIDTH = 640;
const MIN_HEIGHT = 480;

/** The one settings window: opened from the tray, focused again if it's already open. */
export class SettingsWindow {
  private window: BrowserWindow | null = null;
  private zoom = 1;

  /** `onVisible`: shown or restored (true), minimized, hidden or closed (false). Now Playing asks Spotify only while true (D43). */
  constructor(
    private readonly distDir: string,
    private readonly devTools: boolean,
    private readonly log: (message: string) => void,
    private readonly onVisible: (visible: boolean) => void = () => {},
  ) {}

  open(): void {
    if (this.window !== null) {
      if (this.window.isMinimized()) this.window.restore();
      this.window.focus();
      return;
    }
    nativeTheme.themeSource = 'dark'; // the window is always dark (D42), and so is its Acrylic
    const win = new BrowserWindow({
      width: 1000,
      height: 800,
      show: false,
      title: 'playapp',
      // The packaged exe already carries it; this covers `npm start` (D40).
      icon: path.join(app.getAppPath(), 'assets', 'icon.ico'),
      autoHideMenuBar: true,
      ...(ACRYLIC ? { backgroundMaterial: 'acrylic' as const, backgroundColor: '#00000000' } : { backgroundColor: PLAIN_BACKGROUND }),
      webPreferences: {
        preload: path.join(this.distDir, 'preload', 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        devTools: this.devTools,
        spellcheck: false,
      },
    });
    if (!this.devTools) win.removeMenu(); // in dev, the hidden menu keeps the DevTools shortcut

    // The page may never leave app://settings/ or open other windows.
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.once('ready-to-show', () => {
      this.applyZoom(win);
      win.show();
    });
    win.on('show', () => this.onVisible(true));
    win.on('restore', () => this.onVisible(true));
    win.on('minimize', () => this.onVisible(false));
    win.on('hide', () => this.onVisible(false));
    win.on('closed', () => {
      this.window = null;
      this.onVisible(false);
    });
    win.loadURL(SETTINGS_URL).catch((error: unknown) => {
      this.log(`settings window failed to load: ${error instanceof Error ? error.message : 'unknown error'}`);
    });
    this.window = win;
  }

  setTextSize(size: TextSize): void {
    this.zoom = ZOOM[size];
    if (this.window !== null) this.applyZoom(this.window);
  }

  private applyZoom(win: BrowserWindow): void {
    win.webContents.setZoomFactor(this.zoom);
    const minWidth = Math.round(MIN_WIDTH * this.zoom);
    const minHeight = Math.round(MIN_HEIGHT * this.zoom);
    win.setMinimumSize(minWidth, minHeight);
    // Windows applies a new minimum only when the user resizes, so a smaller window grows here.
    const [width = 0, height = 0] = win.getSize();
    if (width < minWidth || height < minHeight) win.setSize(Math.max(width, minWidth), Math.max(height, minHeight));
  }

  isOpen(): boolean {
    return this.window !== null;
  }

  send(state: AppState): void {
    this.window?.webContents.send(STATE_CHANGED, state);
  }

  sendNowPlaying(view: NowPlayingView): void {
    this.window?.webContents.send(NOW_PLAYING_CHANGED, view);
  }
}
