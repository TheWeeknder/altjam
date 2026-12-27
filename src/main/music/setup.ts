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

const MOCK_STATUS = 'Idle (mock: no Spotify config)';
const SIGNING_IN = 'Signing in… (finish in the browser)';

export type Music = {
  provider: MusicProvider & PlaylistSource;
  /** Now Playing and its controls (D43); null in mock mode. */
  player: PlayerSource | null;
  /** null in mock mode. Only `isSignedIn` is passed on, never tokens. */
  auth: { isSignedIn(): boolean } | null;
  isSigningIn: () => boolean;
  initialStatus: string;
  /** Resolves with the new tray status. Never rejects. */
  signIn: () => Promise<string>;
  /** Deletes the saved sign-in (D33). The music playing now keeps playing. */
  signOut: () => Promise<string>;
};

/**
 * Spotify when there's a Client ID (D36); otherwise the mock provider. `onStatus` gets the tray
 * status while a sign-in waits for the browser.
 */
export async function setupMusic(
  clientId: string | null,
  dataDir: string,
  onStatus: (text: string) => void,
): Promise<Music> {
  if (clientId === null) {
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
      signOut: async () => MOCK_STATUS,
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
    signOut: async () => {
      await auth.signOut();
      provider.signedOut();
      log('sign out');
      return FAIL_STATUS.signedOut;
    },
  };
}
