import { describe, expect, it } from 'vitest';
import type { Scheduler } from '../../src/main/core/switcher.js';
import { SignedOutError, SpotifyAuth } from '../../src/main/music/spotify/auth.js';
import type { Tokens } from '../../src/main/music/spotify/tokens.js';
import { REDIRECT_URI } from '../../src/shared/ipc.js';
import { MemoryTokenStore } from './memory-token-store.js';

// synthetic: a fake Spotify and a fake browser; only the callback on 127.0.0.1 is real.
const TOKENS: Tokens = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: 3_600_000, scope: '' };
const scheduler: Scheduler = { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fresh = () => reply(200, { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600, scope: '' });

function setup(options: { clientId?: string | null; tokens?: Tokens | null; answer?: () => Promise<Response>; browser?: (url: URL) => void }) {
  const store = new MemoryTokenStore(options.tokens ?? null);
  const bodies: URLSearchParams[] = [];
  const auth = new SpotifyAuth({
    clientId: options.clientId === undefined ? 'id-1' : options.clientId,
    store,
    openUrl: async (url) => options.browser?.(new URL(url)),
    fetch: (async (_url: unknown, init?: RequestInit) => {
      bodies.push(init?.body as URLSearchParams);
      return options.answer === undefined ? fresh() : options.answer();
    }) as typeof fetch,
    scheduler,
    log: () => {},
  });
  return { auth, store, bodies };
}

/** An answer that comes only when `send` is called. */
function later() {
  let send: (response: Response) => void = () => {};
  const promise = new Promise<Response>((resolve) => (send = resolve));
  return { answer: () => promise, send: (response: Response) => send(response) };
}

const agree = (url: URL) =>
  void fetch(`${url.searchParams.get('redirect_uri')}?code=the-code&state=${url.searchParams.get('state')}`).catch(() => {});

describe('SpotifyAuth: the Client ID (D72)', () => {
  it('without one, nobody is signed in, even with tokens from an older version', async () => {
    const { auth, bodies } = setup({ clientId: null, tokens: TOKENS });
    expect(auth.hasClientId()).toBe(false);
    expect(auth.isSignedIn()).toBe(false);
    await expect(auth.accessToken()).rejects.toThrow(SignedOutError);
    await expect(auth.refresh()).rejects.toThrow(SignedOutError);
    await expect(auth.login()).rejects.toThrow('No Client ID yet.');
    expect(bodies).toHaveLength(0);
  });

  it('a new one deletes the old sign-in and is used for the next', async () => {
    let asked = '';
    const browser = (url: URL) => {
      asked = url.searchParams.get('client_id') ?? '';
      agree(url);
    };
    const { auth, store, bodies } = setup({ tokens: TOKENS, browser });
    await auth.setClientId('id-2');
    expect(store.load()).toBeNull();
    await auth.login();
    expect(asked).toBe('id-2');
    expect(bodies[0]?.get('client_id')).toBe('id-2');
    expect(auth.isSignedIn()).toBe(true);
  });

  it('a refresh that ends after the ID changed, or after a sign-out, saves nothing', async () => {
    for (const leave of [(auth: SpotifyAuth) => auth.setClientId('id-2'), (auth: SpotifyAuth) => auth.signOut()]) {
      const { answer, send } = later();
      const { auth, store } = setup({ tokens: TOKENS, answer });
      const refresh = auth.refresh();
      await leave(auth);
      send(fresh());
      await expect(refresh).rejects.toThrow(SignedOutError);
      expect(store.load()).toBeNull();
    }
  });

  it('a refused refresh with the old ID leaves the new sign-in alone', async () => {
    const { answer, send } = later();
    const { auth, store } = setup({ tokens: TOKENS, answer });
    const refresh = auth.refresh();
    await auth.setClientId('id-2');
    await store.save(TOKENS); // signed in with the new ID
    send(reply(400, { error: 'invalid_grant' }));
    await expect(refresh).rejects.toThrow(SignedOutError);
    expect(auth.isSignedIn()).toBe(true);
  });

  it('two refreshes at the same time both work', async () => {
    const { auth } = setup({ tokens: TOKENS });
    expect(await Promise.all([auth.refresh(), auth.refresh()])).toEqual(['access-2', 'access-2']);
  });
});

describe('SpotifyAuth: sign-in', () => {
  it('uses the path the user registers, on 127.0.0.1', async () => {
    let redirect = '';
    const { auth } = setup({
      browser: (url) => {
        redirect = url.searchParams.get('redirect_uri') ?? '';
        agree(url);
      },
    });
    await auth.login();
    expect(redirect.replace(/:\d+\//, ':8888/')).toBe(REDIRECT_URI);
  });

  it('can be cancelled while Spotify never comes back, and tried again (D72)', async () => {
    let opened = () => {};
    const open = new Promise<void>((resolve) => (opened = resolve));
    let answer = false;
    const { auth, bodies } = setup({ browser: (url) => (answer ? agree(url) : opened()) });
    const login = auth.login();
    await open;
    auth.cancelLogin();
    await expect(login).rejects.toThrow('Cancelled.');
    expect(bodies).toHaveLength(0);
    auth.cancelLogin(); // nothing under way: no effect on the next one
    answer = true;
    await auth.login();
    expect(auth.isSignedIn()).toBe(true);
  });

  it('can be cancelled while the browser is still opening', async () => {
    const { auth } = setup({ browser: () => auth.cancelLogin() });
    await expect(auth.login()).rejects.toThrow('Cancelled.');
  });
});
