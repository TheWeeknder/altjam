import { describe, expect, it } from 'vitest';
import type { Scheduler } from '../../src/main/core/switcher.js';
import { SpotifyAuth } from '../../src/main/music/spotify/auth.js';
import { QuotaExceededError } from '../../src/main/music/spotify/errors.js';
import { SpotifyApi } from '../../src/main/music/spotify/spotify-fetch.js';
import { SpotifyProvider } from '../../src/main/music/spotify/spotify-provider.js';
import { SpotifyPlayer } from '../../src/main/music/spotify/player.js';
import type { Tokens } from '../../src/main/music/spotify/tokens.js';
import { MemoryTokenStore } from './memory-token-store.js';

// synthetic: a fake Spotify (no network). Response shapes follow Spike B's real outputs.
const FOCUS = 'spotify:playlist:focus1';
const OTHER = 'spotify:playlist:other1';
const TOKENS: Tokens = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: 3_600_000, scope: '' };

type Reply = { status: number; body?: unknown; headers?: Record<string, string> };

const player = (uri: string | null, isPlaying: boolean, disallows: Record<string, boolean> = {}): Reply => ({
  status: 200,
  body: { is_playing: isPlaying, device: { is_active: true }, context: uri && { uri }, actions: { disallows } },
});
const noContent: Reply = { status: 204 };
const error = (status: number, message: string, reason?: string): Reply => ({
  status,
  body: { error: { status, message, ...(reason ? { reason } : {}) } },
});
const devices = (list: { id: string; name: string; type?: string }[]): Reply => ({
  status: 200,
  body: { devices: list.map((d) => ({ type: 'Computer', is_active: false, is_restricted: false, ...d })) },
});

/** Timers fire at once; `waits` records each requested delay (the 429 wait). Clock fixed at 0. */
function instantScheduler() {
  const waits: number[] = [];
  const scheduler: Scheduler = {
    now: () => 0,
    setTimeout: (fn, ms) => {
      waits.push(ms);
      fn();
      return 0;
    },
    clearTimeout: () => {},
  };
  return { scheduler, waits };
}

/** routes: "METHOD /path?query" -> replies, used in order. Unexpected requests fail the test. */
function setup(routes: Record<string, Reply[]>, tokens: Tokens | null = TOKENS) {
  const requests: string[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = `${init?.method ?? 'GET'} ${url.pathname.replace(/^\/v1/, '')}${url.search}`;
    const body = typeof init?.body === 'string' ? ` ${init.body}` : '';
    requests.push(key + body);
    const reply = routes[key]?.shift();
    if (reply === undefined) throw new Error(`unexpected request: ${key}`);
    const text = reply.body === undefined ? null : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body);
    return new Response(reply.status === 204 ? null : text, { status: reply.status, headers: reply.headers });
  }) as typeof fetch;

  const { scheduler, waits } = instantScheduler();
  const store = new MemoryTokenStore(tokens);
  const auth = new SpotifyAuth({ clientId: 'cid', store, openUrl: async () => {}, fetch: fakeFetch, scheduler, log: () => {} });
  const api = new SpotifyApi(auth, fakeFetch, scheduler, () => {});
  const provider = new SpotifyProvider(api, auth, 'MYPC', () => {});
  return { provider, api, auth, store, requests, waits };
}

const play = (provider: SpotifyProvider, force = false) => provider.play(FOCUS, { force });
const playBody = JSON.stringify({ context_uri: FOCUS });

describe('SpotifyProvider: switch flow', () => {
  it('rule 2: the target playlist is already playing -> ok without sending play (1 call)', async () => {
    const { provider, api, requests } = setup({ 'GET /me/player': [player(FOCUS, true)] });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(api.calls).toBe(1);
    expect(requests).toEqual(['GET /me/player']);
  });

  it('active device with other music, before the first play -> plays it (2 calls)', async () => {
    const { provider, api, requests } = setup({
      'GET /me/player': [player(OTHER, false)],
      'PUT /me/player/play': [noContent],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(api.calls).toBe(2);
    expect(requests).toEqual(['GET /me/player', `PUT /me/player/play ${playBody}`]);
  });

  it('rule 3: after a play, paused or another playlist -> overridden, nothing sent (1 call each)', async () => {
    const { provider, api, requests } = setup({
      'GET /me/player': [noContent, player(FOCUS, false), player(OTHER, true)],
      'GET /me/player/devices': [devices([{ id: 'dev-1', name: 'MYPC' }])],
      'PUT /me/player/play?device_id=dev-1': [noContent],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' }); // first play: 3 calls
    expect(await play(provider)).toEqual({ outcome: 'overridden' }); // user paused
    expect(await play(provider)).toEqual({ outcome: 'overridden' }); // user picked another playlist
    expect(api.calls).toBe(5);
    expect(requests.filter((r) => r.startsWith('PUT'))).toHaveLength(1);
  });

  it('forced (after Resume): the override check is skipped once', async () => {
    const { provider, requests } = setup({
      'GET /me/player': [player(OTHER, false), player(OTHER, true), player(OTHER, true)],
      'PUT /me/player/play': [noContent, noContent],
    });
    await play(provider); // first play -> lastStarted = FOCUS
    expect(await play(provider)).toEqual({ outcome: 'overridden' });
    expect(await play(provider, true)).toEqual({ outcome: 'ok' });
    expect(requests.filter((r) => r.startsWith('PUT'))).toHaveLength(2);
  });

  it('forced with the target playlist paused -> resumes it instead of restarting (no body)', async () => {
    const { provider, requests } = setup({
      'GET /me/player': [player(FOCUS, false)],
      'PUT /me/player/play': [noContent],
    });
    expect(await play(provider, true)).toEqual({ outcome: 'ok' });
    expect(requests).toEqual(['GET /me/player', 'PUT /me/player/play']);
  });

  it('rule 4: no active device -> devices, then play on the one named like this PC (3 calls)', async () => {
    const { provider, api, requests } = setup({
      'GET /me/player': [noContent],
      'GET /me/player/devices': [
        devices([
          { id: 'phone', name: 'Phone', type: 'Smartphone' },
          { id: 'other-pc', name: 'LAPTOP' },
          { id: 'this-pc', name: 'mypc' },
        ]),
      ],
      'PUT /me/player/play?device_id=this-pc': [noContent],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(api.calls).toBe(3);
    expect(requests.at(-1)).toBe(`PUT /me/player/play?device_id=this-pc ${playBody}`);
  });

  it('rule 4: an empty device list -> "Spotify not open" (2 calls)', async () => {
    const { provider, api } = setup({ 'GET /me/player': [noContent], 'GET /me/player/devices': [devices([])] });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'spotifyNotOpen' });
    expect(api.calls).toBe(2);
  });

  it('a NO_ACTIVE_DEVICE race on play falls back to the device lookup', async () => {
    const { provider, api } = setup({
      'GET /me/player': [player(OTHER, true)],
      'PUT /me/player/play': [error(404, 'Player command failed: No active device found', 'NO_ACTIVE_DEVICE')],
      'GET /me/player/devices': [devices([{ id: 'dev-1', name: 'Desk' }])],
      'PUT /me/player/play?device_id=dev-1': [noContent],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(api.calls).toBe(4);
  });
});

describe('SpotifyProvider: failures', () => {
  it('signed out -> failed with no API call', async () => {
    const { provider, api } = setup({}, null);
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'signedOut' });
    expect(api.calls).toBe(0);
  });

  it('rule 5: PREMIUM_REQUIRED -> "Premium required", and later plays make no calls', async () => {
    const { provider, api } = setup({
      'GET /me/player': [player(OTHER, false)],
      'PUT /me/player/play': [error(403, 'Player command failed: Premium required', 'PREMIUM_REQUIRED')],
    });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'premiumRequired' });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'premiumRequired' });
    expect(api.calls).toBe(2);
  });

  it('rule 6: any 2xx counts as success, even with a plain-text body', async () => {
    const { provider } = setup({
      'GET /me/player': [player(OTHER, false)],
      'PUT /me/player/play': [{ status: 200, body: '_opaque-text_' }],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
  });

  it('rule 6: disallows.interrupting_playback -> "not allowed right now", nothing sent', async () => {
    const { provider, requests } = setup({
      'GET /me/player': [player(OTHER, true, { interrupting_playback: true })],
    });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'notAllowedNow' });
    expect(requests).toEqual(['GET /me/player']);
  });

  it('rule 6: 403 "Restriction violated" -> "not allowed right now"', async () => {
    const { provider } = setup({
      'GET /me/player': [player(OTHER, false)],
      'PUT /me/player/play': [error(403, 'Player command failed: Restriction violated')],
    });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'notAllowedNow' });
  });

  it('rule 7: a playlist that no longer exists -> failed with a readable 404 message', async () => {
    const { provider } = setup({
      'GET /me/player': [player(OTHER, false)],
      'PUT /me/player/play': [error(404, 'Not found')],
    });
    const result = await play(provider);
    expect(result).toMatchObject({ outcome: 'failed', reason: 'error' });
    expect(result.outcome === 'failed' && result.message).toMatch(/may no longer exist/);
  });
});

describe('SpotifyProvider: auth and rate limits', () => {
  it('rule 1: GET /me after sign-in; 403 "not registered" -> not allowlisted', async () => {
    const { provider } = setup({
      'GET /me': [error(403, 'The user is not registered for this application. Please check your settings.')],
    });
    expect(await provider.checkAccount()).toMatchObject({ outcome: 'failed', reason: 'notAllowlisted' });
  });

  it('401 -> refresh once and retry; a rotated refresh token is saved', async () => {
    const { provider, api, store } = setup({
      'GET /me/player': [error(401, 'The access token expired'), player(FOCUS, true)],
      'POST /api/token': [{ status: 200, body: { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600, scope: '' } }],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(api.calls).toBe(2);
    expect(store.load()).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' });
  });

  it('a token about to expire is refreshed before the call (no wasted 401)', async () => {
    const { provider, api, auth } = setup(
      {
        'POST /api/token': [{ status: 200, body: { access_token: 'access-2', expires_in: 3600, scope: '' } }],
        'GET /me/player': [player(FOCUS, true)],
      },
      { ...TOKENS, expiresAt: 30_000 }, // expires in 30 s
    );
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(api.calls).toBe(1);
    expect(auth.tokenRequests).toBe(1);
  });

  it('invalid_grant on refresh -> signed out, tokens cleared', async () => {
    const { provider, store } = setup({
      'GET /me/player': [error(401, 'The access token expired')],
      'POST /api/token': [{ status: 400, body: { error: 'invalid_grant' } }],
    });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'signedOut' });
    expect(store.load()).toBeNull();
  });

  it('429 without a reason waits Retry-After once, then retries', async () => {
    const { provider, waits } = setup({
      'GET /me/player': [{ ...error(429, 'Too many requests'), headers: { 'Retry-After': '2' } }, player(FOCUS, true)],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(waits).toEqual([2_000]);
  });

  it('a 429 with a wait over 10 s fails at once, and that endpoint is left alone until then (D62)', async () => {
    const { provider, waits, api } = setup({
      'GET /me/player': [{ ...error(429, 'Too many requests'), headers: { 'Retry-After': '11' } }],
    });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'error' }); // not 'quotaExceeded'
    expect(await play(provider)).toMatchObject({ reason: 'error', message: 'Rate limited (429). Retry-After: 11 s.' });
    expect(waits).toEqual([]);
    expect(api.calls).toBe(1);
  });

  it('a request without an answer fails after the time limit, and the next one works (D62)', async () => {
    let answers = false;
    const fakeFetch = ((_url: string, init: RequestInit) =>
      answers
        ? Promise.resolve(new Response('{}'))
        : new Promise((_, reject) =>
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error)),
          )) as unknown as typeof fetch;
    const { scheduler } = instantScheduler();
    const auth = { isSignedIn: () => true, accessToken: async () => 't', refresh: async () => 't' };
    const api = new SpotifyApi(auth, fakeFetch, scheduler, () => {}, 20);
    const provider = new SpotifyProvider(api, auth, 'MYPC', () => {});
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'error' });
    answers = true;
    expect((await api.request('GET', '/me')).status).toBe(200);
  });

  it('a token request without an answer fails after the time limit and keeps the sign-in (D62)', async () => {
    const fakeFetch = ((_url: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error)),
      )) as unknown as typeof fetch;
    const { scheduler } = instantScheduler();
    const store = new MemoryTokenStore(TOKENS);
    const auth = new SpotifyAuth({ clientId: 'cid', store, openUrl: async () => {}, fetch: fakeFetch, scheduler, log: () => {}, timeoutMs: 20 });
    await expect(auth.refresh()).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(auth.isSignedIn()).toBe(true);
  });

  it('429 QUOTA_EXCEEDED fails fast without waiting', async () => {
    const { provider, waits, api } = setup({
      'GET /me/player': [{ ...error(429, 'Too many requests', 'QUOTA_EXCEEDED'), headers: { 'Retry-After': '7200' } }],
    });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'quotaExceeded' });
    expect(waits).toEqual([]);
    expect(api.calls).toBe(1);
  });

  it('after QUOTA_EXCEEDED, only that endpoint stays quiet until the wait is over (D59)', async () => {
    let now = 0;
    const asked: string[] = [];
    const auth = { isSignedIn: () => true, accessToken: async () => 't', refresh: async () => 't' };
    const fakeFetch = (async (input: string | URL | Request) => {
      const path = String(input).replace('https://api.spotify.com/v1', '');
      asked.push(path);
      if (now === 0 && path.startsWith('/playlists/')) {
        return new Response(JSON.stringify({ error: { status: 429, message: 'x', reason: 'QUOTA_EXCEEDED' } }), {
          status: 429,
          headers: { 'Retry-After': '7200' },
        });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const api = new SpotifyApi(auth, fakeFetch, { now: () => now, setTimeout: () => 0, clearTimeout: () => {} }, () => {});
    const [one, two] = ['A', 'B'].map((c) => `/playlists/${c.repeat(22)}/items`) as [string, string];

    await expect(api.request('GET', `${one}?limit=100`)).rejects.toBeInstanceOf(QuotaExceededError);
    now = 7_199_000;
    await expect(api.request('GET', two)).rejects.toMatchObject({ retryAfterSeconds: 1 });
    await api.request('GET', '/me/player');
    expect(asked).toEqual([`${one}?limit=100`, '/me/player']);
    now = 7_200_000;
    await api.request('GET', two);
    expect(asked).toHaveLength(3);
  });
});

describe('SpotifyProvider: a playlist goes on where it was left (D63)', () => {
  const SONG = `spotify:track:${'S'.repeat(22)}`;
  const at = (uri: string, item: unknown, progress: number, isPlaying = true): Reply => {
    const reply = player(uri, isPlaying);
    return { ...reply, body: { ...(reply.body as object), item, progress_ms: progress } };
  };
  const PLAY = 'PUT /me/player/play';
  const from = (uri: string, song: string, ms: number) =>
    `${PLAY} ${JSON.stringify({ context_uri: uri, offset: { uri: song }, position_ms: ms })}`;
  const puts = (requests: string[]) => requests.filter((r) => r.startsWith('PUT'));
  const playOther = (provider: SpotifyProvider) => provider.play(OTHER, { force: false });

  it('back to a playlist: same song and position, with no extra calls', async () => {
    const { provider, api, requests } = setup({
      'GET /me/player': [noContent, at(FOCUS, { uri: SONG }, 61_000), player(OTHER, true)],
      'GET /me/player/devices': [devices([{ id: 'dev-1', name: 'MYPC' }])],
      [`${PLAY}?device_id=dev-1`]: [noContent],
      [PLAY]: [noContent, noContent],
    });
    await play(provider); // 3 calls
    await playOther(provider); // 2 calls: FOCUS is left at 1:01
    expect(await play(provider)).toEqual({ outcome: 'ok' }); // 2 calls
    expect(puts(requests).at(-1)).toBe(from(FOCUS, SONG, 61_000));
    expect(api.calls).toBe(7);
  });

  it('uses a place only once: a later play without a fresh one starts from the beginning', async () => {
    const { provider, requests } = setup({
      'GET /me/player': [at(FOCUS, { uri: SONG }, 61_000), player(OTHER, true), noContent],
      'GET /me/player/devices': [devices([{ id: 'dev-1', name: 'MYPC' }])],
      [`${PLAY}?device_id=dev-1`]: [noContent],
      [PLAY]: [noContent, noContent],
    });
    await playOther(provider);
    await play(provider);
    await play(provider); // Spotify was closed meanwhile
    expect(puts(requests).slice(1)).toEqual([from(FOCUS, SONG, 61_000), `${PLAY}?device_id=dev-1 ${playBody}`]);
  });

  it("keeps the place when the device went away, and uses it on this computer's device", async () => {
    const { provider, requests } = setup({
      'GET /me/player': [at(FOCUS, { uri: SONG }, 5_000), player(OTHER, true)],
      'GET /me/player/devices': [devices([{ id: 'dev-1', name: 'MYPC' }])],
      [PLAY]: [noContent, error(404, 'No active device', 'NO_ACTIVE_DEVICE')],
      [`${PLAY}?device_id=dev-1`]: [noContent],
    });
    await playOther(provider);
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(puts(requests).at(-1)).toBe(from(FOCUS, SONG, 5_000).replace(PLAY, `${PLAY}?device_id=dev-1`));
  });

  it.each([400, 404])('Spotify refuses the place (%i): plays from the beginning', async (status) => {
    const { provider, requests } = setup({
      'GET /me/player': [at(FOCUS, { uri: SONG }, 5_000), player(OTHER, true)],
      [PLAY]: [noContent, error(status, 'Non existing item'), noContent],
    });
    await playOther(provider);
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(puts(requests).slice(1)).toEqual([from(FOCUS, SONG, 5_000), `${PLAY} ${playBody}`]);
  });

  it("another failure isn't tried again at once, and the place is kept for the next play", async () => {
    const { provider, requests } = setup({
      'GET /me/player': [at(FOCUS, { uri: SONG }, 5_000), player(OTHER, true), player(OTHER, true)],
      [PLAY]: [noContent, error(502, 'Bad gateway'), noContent],
    });
    await playOther(provider);
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'error' });
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(puts(requests).slice(1)).toEqual([from(FOCUS, SONG, 5_000), from(FOCUS, SONG, 5_000)]);
  });

  it("uses the playlist's own song when Spotify plays another copy of it", async () => {
    const copy = { uri: `spotify:track:${'C'.repeat(22)}`, linked_from: { uri: SONG } };
    const { provider, requests } = setup({
      'GET /me/player': [at(FOCUS, copy, 5_000), player(OTHER, true)],
      [PLAY]: [noContent, noContent],
    });
    await playOther(provider);
    await play(provider);
    expect(puts(requests).at(-1)).toBe(from(FOCUS, SONG, 5_000));
  });

  it.each([
    ['a podcast', { uri: `spotify:episode:${'E'.repeat(22)}` }],
    ['a local file', { uri: 'spotify:local:a:b:c:120' }],
    ['nothing', null],
  ])('left at %s: starts from the beginning', async (_, item) => {
    const { provider, requests } = setup({
      'GET /me/player': [at(FOCUS, item, 5_000), player(OTHER, true)],
      [PLAY]: [noContent, noContent],
    });
    await playOther(provider);
    await play(provider);
    expect(puts(requests).at(-1)).toBe(`${PLAY} ${playBody}`);
  });

  it('sign-out forgets the places, and no song or playlist is ever logged', async () => {
    const { api, auth, requests } = setup({
      'GET /me/player': [at(FOCUS, { uri: SONG }, 5_000), at(OTHER, { uri: SONG }, 7_000), player(FOCUS, true), player(OTHER, true)],
      [PLAY]: [noContent, noContent, noContent, noContent],
    });
    const lines: string[] = [];
    const provider = new SpotifyProvider(api, auth, 'MYPC', (line) => lines.push(line));
    await playOther(provider);
    await play(provider); // continued
    provider.signedOut();
    await playOther(provider); // left at 7 s before the sign-out
    expect(puts(requests).at(-1)).toBe(`${PLAY} ${JSON.stringify({ context_uri: OTHER })}`);
    expect(lines).toEqual(['spotify: ok, 2 API call(s)', 'spotify: continued', 'spotify: ok, 2 API call(s)', 'spotify: ok, 2 API call(s)']);
  });
});

describe('SpotifyProvider.pause, for a quiet profile (D65)', () => {
  const PAUSE = 'PUT /me/player/pause';
  const PLAY = 'PUT /me/player/play';
  /** FOCUS was started by playapp; then the player answers `states` in turn. */
  async function playing(states: Reply[], routes: Record<string, Reply[]> = {}) {
    const s = setup({ 'GET /me/player': [player(OTHER, true), ...states], [PLAY]: [noContent, noContent], [PAUSE]: [noContent], ...routes });
    expect(await play(s.provider)).toEqual({ outcome: 'ok' });
    s.requests.length = 0;
    return s;
  }

  it('pauses what is playing (2 calls)', async () => {
    const { provider, requests } = await playing([player(FOCUS, true)]);
    expect(await provider.pause()).toEqual({ outcome: 'ok' });
    expect(requests).toEqual(['GET /me/player', PAUSE]);
  });

  it.each<[string, Reply]>([
    ['the music is paused already', player(FOCUS, false)],
    ['Spotify is closed', noContent],
  ])('sends nothing when %s (1 call)', async (_, state) => {
    const { provider, requests } = await playing([state]);
    expect(await provider.pause()).toEqual({ outcome: 'ok' });
    expect(requests).toEqual(['GET /me/player']);
  });

  it('fails when Spotify disallows it, or when signed out', async () => {
    const { provider } = await playing([player(FOCUS, true, { pausing: true })]);
    expect(await provider.pause()).toMatchObject({ outcome: 'failed', reason: 'notAllowedNow' });
    expect(await setup({}, null).provider.pause()).toMatchObject({ outcome: 'failed', reason: 'signedOut' });
  });

  it("the next play isn't taken for the user's own pause: the same playlist resumes", async () => {
    const { provider, requests } = await playing([player(FOCUS, true), player(FOCUS, false)]);
    await provider.pause();
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(requests.at(-1)).toBe(PLAY); // no body: goes on where it was
  });

  it('...and another playlist starts', async () => {
    const { provider, requests } = await playing([player(FOCUS, true), player(FOCUS, false)]);
    await provider.pause();
    expect(await provider.play(OTHER, { force: false })).toEqual({ outcome: 'ok' });
    expect(requests.at(-1)).toBe(`${PLAY} ${JSON.stringify({ context_uri: OTHER })}`);
  });

  it.each<[string, Reply[]]>([
    ['paused the music before the call', [player(FOCUS, false), player(FOCUS, false)]],
    ['started other music during it', [player(FOCUS, true), player(OTHER, true)]],
    ['started other music during it, and paused that', [player(FOCUS, true), player(OTHER, false)]],
  ])('still sees that the user %s', async (_, states) => {
    const { provider } = await playing(states);
    await provider.pause();
    expect(await play(provider)).toEqual({ outcome: 'overridden' });
  });

  it('counts only until the next play: pausing by hand after it is the user again', async () => {
    const { provider } = await playing([player(FOCUS, true), player(FOCUS, false), player(FOCUS, false)]);
    await provider.pause();
    await play(provider);
    expect(await play(provider)).toEqual({ outcome: 'overridden' });
  });
});

describe('SpotifyProvider.listPlaylists', () => {
  const pl = (id: string, name: string, total?: number) => ({
    id,
    uri: `spotify:playlist:${id}`,
    name,
    ...(total === undefined ? {} : { items: { total } }),
  });
  const A = 'AAAAAAAAAAAAAAAAAAAAAA';
  const B = 'BBBBBBBBBBBBBBBBBBBBBB';
  const C = 'CCCCCCCCCCCCCCCCCCCCCC';
  const page = (items: unknown[], next: string | null, total = 99): Reply => ({
    status: 200,
    body: { items, next, total }, // total is deliberately wrong: it must never be used
  });
  const NEXT = 'https://api.spotify.com/v1/me/playlists?offset=50&limit=50';

  it('follows next, skips null and malformed entries and duplicates, and ignores total', async () => {
    const { provider, api, requests } = setup({
      'GET /me/playlists?limit=50': [page([pl(A, 'One', 3), null, { name: 'no uri' }, pl(B, 'Two')], NEXT)],
      'GET /me/playlists?offset=50&limit=50': [
        page([pl(A, 'One again'), { uri: 'spotify:album:x', name: 'album' }, { uri: `spotify:playlist:${C}`, name: ' ' }, pl(C, 'Three', 0)], null),
      ],
    });
    expect(await provider.listPlaylists()).toEqual({
      ok: true,
      playlists: [
        { uri: `spotify:playlist:${A}`, name: 'One', trackCount: 3, cover: null },
        { uri: `spotify:playlist:${B}`, name: 'Two', trackCount: null, cover: null },
        { uri: `spotify:playlist:${C}`, name: 'Three', trackCount: 0, cover: null },
      ],
    });
    expect(api.calls).toBe(2);
    expect(requests).toEqual(['GET /me/playlists?limit=50', 'GET /me/playlists?offset=50&limit=50']);
  });

  it('reads the deprecated tracks.total when items.total is missing', async () => {
    const { provider } = setup({
      'GET /me/playlists?limit=50': [page([{ uri: `spotify:playlist:${A}`, name: 'Old', tracks: { total: 7 } }], null)],
    });
    expect(await provider.listPlaylists()).toMatchObject({ playlists: [{ trackCount: 7 }] });
  });

  it('takes the smallest cover on a Spotify image host, or none (D41)', async () => {
    const images = (...urls: string[]) => urls.map((url, i) => ({ url, height: 640 >> i, width: 640 >> i }));
    const { provider } = setup({
      'GET /me/playlists?limit=50': [
        page(
          [
            { ...pl(A, 'One'), images: images('https://i.scdn.co/image/big', 'https://i.scdn.co/image/small') },
            { ...pl(B, 'Two'), images: images('https://evil.example/x') },
            { ...pl(C, 'Three'), images: null },
          ],
          null,
        ),
      ],
    });
    expect(await provider.listPlaylists()).toMatchObject({
      playlists: [{ cover: 'https://i.scdn.co/image/small' }, { cover: null }, { cover: null }],
    });
  });

  it('never follows a next link to another host', async () => {
    const { provider, api } = setup({
      'GET /me/playlists?limit=50': [page([pl(A, 'One')], 'https://evil.example/v1/me/playlists?offset=50')],
    });
    expect(await provider.listPlaylists()).toMatchObject({ ok: true, playlists: [{ name: 'One' }] });
    expect(api.calls).toBe(1);
  });

  it('stops after 40 pages even if next never ends', async () => {
    const replies = Array.from({ length: 41 }, () => page([pl(A, 'Same')], 'https://api.spotify.com/v1/me/playlists?limit=50'));
    const { provider, api } = setup({ 'GET /me/playlists?limit=50': replies });
    expect(await provider.listPlaylists()).toMatchObject({ ok: true, playlists: [{ name: 'Same' }] });
    expect(api.calls).toBe(40);
  });

  it('remembers the list for an hour, unless asked for a fresh one or signed out (D59)', async () => {
    const page: Reply = { status: 200, body: { items: [pl(A, 'One')], next: null } };
    const { api, auth } = setup({ 'GET /me/playlists?limit=50': [page, page, page, page] });
    let now = 0;
    const provider = new SpotifyProvider(api, auth, 'MYPC', () => {}, () => now);
    const list = async (fresh?: boolean) => {
      const result = await provider.listPlaylists(fresh);
      return [api.calls, result.ok && result.remembered === true];
    };
    expect(await list()).toEqual([1, false]);
    now = 59 * 60_000;
    expect(await list()).toEqual([1, true]);
    expect(await list(true)).toEqual([2, false]);
    now += 60 * 60_000;
    expect(await list()).toEqual([3, false]);
    provider.signedOut();
    expect(await list()).toEqual([4, false]);
  });

  it('signed out: fails with 0 API calls', async () => {
    const { provider, api } = setup({}, null);
    expect(await provider.listPlaylists()).toEqual({ ok: false, reason: 'signedOut', message: 'Not signed in to Spotify.' });
    expect(api.calls).toBe(0);
  });

  it('maps API errors like play does (not allowlisted)', async () => {
    const { provider } = setup({
      'GET /me/playlists?limit=50': [error(403, 'The user is not registered for this application. Please check your settings.')],
    });
    expect(await provider.listPlaylists()).toMatchObject({ ok: false, reason: 'notAllowlisted' });
  });
});

describe('SpotifyProvider: sign out (D33)', () => {
  it('signOut deletes the saved tokens', async () => {
    const { auth, store } = setup({});
    await auth.signOut();
    expect(auth.isSignedIn()).toBe(false);
    expect(store.load()).toBeNull();
  });

  it("signedOut forgets the old account's playlist, so it isn't taken as an override", async () => {
    const { provider, auth, store, requests } = setup({
      'GET /me/player': [player(OTHER, false), player(OTHER, true)],
      'PUT /me/player/play': [noContent, noContent],
    });
    expect(await play(provider)).toEqual({ outcome: 'ok' }); // lastStarted = FOCUS
    await auth.signOut();
    provider.signedOut();
    await store.save(TOKENS); // signed in again (another account)
    expect(await play(provider)).toEqual({ outcome: 'ok' }); // without the reset: 'overridden'
    expect(requests.filter((r) => r.startsWith('PUT'))).toHaveLength(2);
  });

  it('signedOut clears "Premium required", so the next account is tried', async () => {
    const { provider, api } = setup({
      'GET /me/player': [player(OTHER, false), player(OTHER, false)],
      'PUT /me/player/play': [error(403, 'Player command failed: Premium required', 'PREMIUM_REQUIRED'), noContent],
    });
    expect(await play(provider)).toMatchObject({ outcome: 'failed', reason: 'premiumRequired' });
    provider.signedOut();
    expect(await play(provider)).toEqual({ outcome: 'ok' });
    expect(api.calls).toBe(4);
  });
});

describe('SpotifyPlayer (D43)', () => {
  it('sends the documented requests for each control and the volume', async () => {
    const { api, auth, requests } = setup({
      'POST /me/player/previous': [noContent],
      'POST /me/player/next': [noContent],
      'PUT /me/player/pause': [noContent],
      'PUT /me/player/play': [noContent],
      'PUT /me/player/volume?volume_percent=35': [noContent],
    });
    const spotify = new SpotifyPlayer(api, auth);
    for (const action of ['previous', 'next', 'pause', 'play'] as const) {
      expect(await spotify.control(action)).toEqual({ ok: true, value: null });
    }
    expect(await spotify.setVolume(35)).toEqual({ ok: true, value: null });
    expect(requests).toEqual([
      'POST /me/player/previous',
      'POST /me/player/next',
      'PUT /me/player/pause',
      'PUT /me/player/play', // no body: resumes, never restarts the playlist
      'PUT /me/player/volume?volume_percent=35',
    ]);
  });

  it('state: the body, or null when nothing is playing (204)', async () => {
    const { api, auth } = setup({ 'GET /me/player': [player(FOCUS, true), noContent] });
    const spotify = new SpotifyPlayer(api, auth);
    expect(await spotify.state()).toMatchObject({ ok: true, value: { is_playing: true } });
    expect(await spotify.state()).toEqual({ ok: true, value: null });
  });

  it('maps failures like playback, and makes no call when signed out', async () => {
    const { api, auth } = setup({ 'POST /me/player/next': [error(403, 'Player command failed: Premium required', 'PREMIUM_REQUIRED')] });
    expect(await new SpotifyPlayer(api, auth).control('next')).toMatchObject({ ok: false, reason: 'premiumRequired' });

    const signedOut = setup({}, null);
    expect(await new SpotifyPlayer(signedOut.api, signedOut.auth).control('next')).toMatchObject({ ok: false, reason: 'signedOut' });
    expect(signedOut.api.calls).toBe(0);
  });
});

describe('SpotifyProvider.playlistLength (D44)', () => {
  const ID = 'AAAAAAAAAAAAAAAAAAAAAA';
  const URI = `spotify:playlist:${ID}`;
  const FIELDS = `&fields=${encodeURIComponent('next,items(item(duration_ms),track(duration_ms))')}`;
  const FIRST = `GET /playlists/${ID}/items?limit=100${FIELDS}`;
  const NEXT_URL = `https://api.spotify.com/v1/playlists/${ID}/items?offset=100&limit=100`;
  const items = (next: string | null, ...ms: (number | null)[]): Reply => ({
    status: 200,
    // `item` now, `track` in older answers; null entries and missing durations are skipped.
    body: { next, items: ms.map((d, i) => (d === null ? null : i % 2 ? { track: { duration_ms: d } } : { item: { duration_ms: d } })) },
  });

  it('adds up every page, following next', async () => {
    const { provider, requests } = setup({
      [FIRST]: [items(NEXT_URL, 1000, 2000, null)],
      [`GET /playlists/${ID}/items?offset=100&limit=100`]: [items(null, 3000)],
    });
    expect(await provider.playlistLength(URI)).toBe(6000);
    expect(requests).toHaveLength(2);
  });

  it('asks the first page again without the filter if Spotify refuses it', async () => {
    const { provider, requests } = setup({
      [FIRST]: [error(400, 'Invalid fields')],
      [`GET /playlists/${ID}/items?limit=100`]: [items(null, 5000)],
    });
    expect(await provider.playlistLength(URI)).toBe(5000);
    expect(requests).toEqual([FIRST, `GET /playlists/${ID}/items?limit=100`]);
  });

  it('does not ask again without the filter after a quota error (D59)', async () => {
    const { provider, requests } = setup({ [FIRST]: [error(429, 'Too many requests', 'QUOTA_EXCEEDED')] });
    expect(await provider.playlistLength(URI)).toBeNull();
    expect(requests).toEqual([FIRST]);
  });

  it('stops after 20 pages, and gives null on a failure or when signed out', async () => {
    const replies = Array.from({ length: 21 }, () => items(`https://api.spotify.com/v1/playlists/${ID}/items?limit=100${FIELDS}`, 1000));
    const capped = setup({ [FIRST]: replies });
    expect(await capped.provider.playlistLength(URI)).toBe(20_000);
    expect(capped.api.calls).toBe(20);

    const failing = setup({ [FIRST]: [error(404, 'Not found')], [`GET /playlists/${ID}/items?limit=100`]: [error(404, 'Not found')] });
    expect(await failing.provider.playlistLength(URI)).toBeNull();

    const signedOut = setup({}, null);
    expect(await signedOut.provider.playlistLength(URI)).toBeNull();
    expect(signedOut.api.calls).toBe(0);
  });
});
