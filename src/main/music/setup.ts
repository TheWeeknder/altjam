import { hostname } from 'node:os';
import path from 'node:path';
import { safeStorage, shell } from 'electron';
import { FAIL_STATUS } from '../../shared/status.js';
import { log } from '../log.js';
import { statusFor } from '../play-controller.js';
import { realScheduler } from '../scheduler.js';
import { MockProvider } from './mock-provider.js';
import type { MusicProvider, PlaylistSource } from './music-provider.js';
import { SpotifyAuth } from './spotify/auth.js';
import { SpotifyPlayer, type PlayerSource } from './spotify/player.js';
import { SpotifyApi } from './spotify/spotify-fetch.js';
import { SpotifyProvider } from './spotify/spotify-provider.js';
import { SafeStorageTokenStore } from './spotify/token-store.js';

const MOCK_STATUS = 'Idle (mock mode)';
const SIGNING_IN = 'Signing in… (finish in the browser)';

export type Music = {
  provider: MusicProvider & PlaylistSource;
  /** Now Playing and its controls (D43); null in mock mode. */
  player: PlayerSource | null;
  /** null in mock mode. Only these are passed on, never tokens or the Client ID. */
  auth: { isSignedIn(): boolean; hasClientId(): boolean } | null;
  isSigningIn: () => boolean;
  initialStatus: string;
  /** Resolves with the new tray status. Never rejects. */
  signIn: () => Promise<string>;
  /** Stops waiting for the browser; `signIn` then resolves. */
  cancelSignIn: () => void;
  /** Deletes the saved sign-in (D33). The music playing now keeps playing. */
  signOut: () => Promise<string>;
  /** Uses another Client ID from now on, signed out (D72). */
  setClientId: (id: string) => Promise<string>;
};

/**
 * Spotify, also before there's a Client ID (D72), or the mock provider. `onStatus` gets the tray
 * status while a sign-in waits for the browser.
 */
export async function setupMusic(
  clientId: string | null,
  mock: boolean,
  dataDir: string,
  onStatus: (text: string) => void,
): Promise<Music> {
  if (mock) {
    return {
      provider: new MockProvider(log),
      player: null,
      auth: null,
      isSigningIn: () => false,
      initialStatus: MOCK_STATUS,
      signIn: async () => {
        log('sign in: no .env Client ID, so the mock provider is used.');
        return MOCK_STATUS;
      },
      cancelSignIn: () => {},
      signOut: async () => MOCK_STATUS,
      setClientId: async () => MOCK_STATUS,
    };
  }

  const auth = new SpotifyAuth({
    clientId,
    store: await SafeStorageTokenStore.open(path.join(dataDir, 'spotify-tokens.bin'), {
      isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptStringAsync(text),
      decrypt: (data) => safeStorage.decryptStringAsync(data),
    }),
    openUrl: (url) => shell.openExternal(url),
    fetch,
    scheduler: realScheduler,
    log,
  });
  const api = new SpotifyApi(auth, fetch, realScheduler, log);
  const provider = new SpotifyProvider(api, auth, hostname(), log);
  const idleStatus = () => (auth.isSignedIn() ? 'Idle' : FAIL_STATUS.signedOut);
  let signingIn = false;
  const signedOut = (): string => {
    provider.signedOut();
    return FAIL_STATUS.signedOut;
  };

  return {
    provider,
    player: new SpotifyPlayer(api, auth),
    auth,
    isSigningIn: () => signingIn,
    initialStatus: idleStatus(),
    signIn: async () => {
      if (signingIn) return SIGNING_IN;
      signingIn = true;
      onStatus(SIGNING_IN);
      try {
        await auth.login();
        const account = await provider.checkAccount(); // GET /me: catches a non-allowlisted account
        const problem = account.outcome === 'ok' ? null : statusFor('focus', account);
        log(`sign in: ${problem ?? 'ok'}`);
        return problem ?? 'Idle';
      } catch (error) {
        log(`sign in failed: ${error instanceof Error ? error.message : String(error)}`);
        return idleStatus();
      } finally {
        signingIn = false;
      }
    },
    cancelSignIn: () => auth.cancelLogin(),
    signOut: async () => {
      await auth.signOut();
      log('sign out');
      return signedOut();
    },
    setClientId: async (id) => {
      await auth.setClientId(id);
      log('new Client ID saved');
      return signedOut();
    },
  };
}
