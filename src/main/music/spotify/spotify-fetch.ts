import type { Scheduler } from '../../core/switcher.js';
import type { TokenSource } from './auth.js';
import { mapSpotifyError, parseRetryAfter, QuotaExceededError } from './errors.js';

const API_URL = 'https://api.spotify.com/v1';
/** A request without an answer by then fails, so it can't hold up later plays (D62). */
export const REQUEST_TIMEOUT_MS = 10_000;
/** The longest plain 429 that is waited out (D62). */
const MAX_WAIT_MS = 10_000;

export type ApiResponse = { status: number; data: unknown };

/**
 * The path for a URL the API itself returned (such as a page's `next`), or null when it points
 * anywhere other than the Web API: those are never followed.
 */
export function apiPath(url: string): string | null {
  return url.startsWith(`${API_URL}/`) ? url.slice(API_URL.length) : null;
}

/**
 * The one way to call the Web API (from Spike B). Adds the bearer token, refreshes once on 401,
 * waits once on a short plain 429 (never loops), fails fast on QUOTA_EXCEEDED or a longer wait, and
 * maps failures to readable errors. After failing fast, that endpoint isn't called again until
 * Spotify's wait is over (D59, D62). Counts every request in `calls`.
 * Any 2xx is success. Only GET bodies are parsed (PUT and POST bodies are ignored: pause once returned plain text).
 */
export class SpotifyApi {
  calls = 0;
  /** The endpoints that must wait: until when (scheduler time), and Spotify's answer. */
  private readonly blocked = new Map<string, { until: number; answer: string }>();

  constructor(
    private readonly auth: TokenSource,
    private readonly fetch: typeof globalThis.fetch,
    private readonly scheduler: Scheduler,
    private readonly log: (message: string) => void,
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
  ) {}

  async request(method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<ApiResponse> {
    const endpoint = endpointOf(method, path);
    const block = this.blocked.get(endpoint);
    const blockedMs = block === undefined ? 0 : block.until - this.scheduler.now();
    if (block !== undefined && blockedMs > 0) throw mapSpotifyError(429, block.answer, Math.ceil(blockedMs / 1000));

    let token = await this.auth.accessToken();
    let refreshed = false;
    let waitedFor429 = false;

    for (;;) {
      this.calls++;
      const response = await this.fetch(`${API_URL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs), // also covers reading the body
      });
      const text = await response.text();

      if (response.status === 401 && !refreshed) {
        this.log(`401 on ${method} ${path}: refreshing the access token and retrying once.`);
        refreshed = true;
        token = await this.auth.refresh();
        continue;
      }

      if (response.status === 429) {
        const waitSeconds = parseRetryAfter(response.headers.get('Retry-After'));
        const waitMs = waitSeconds * 1000;
        const error = mapSpotifyError(429, text, waitSeconds);
        this.log(`429 on ${method} ${path}: Retry-After ${waitSeconds} s${error.reason ? ` (${error.reason})` : ''}.`);
        const tooLong = error instanceof QuotaExceededError || waitMs > MAX_WAIT_MS;
        if (tooLong) this.blocked.set(endpoint, { until: this.scheduler.now() + waitMs, answer: text });
        if (tooLong || waitedFor429) throw error;
        waitedFor429 = true;
        await new Promise<void>((resolve) => this.scheduler.setTimeout(resolve, waitMs));
        continue;
      }

      if (!response.ok) throw mapSpotifyError(response.status, text);
      return { status: response.status, data: method === 'GET' ? parseJson(text) : null };
    }
  }
}

/** "GET /playlists/{id}/items": the same for every playlist and page. */
function endpointOf(method: string, path: string): string {
  return `${method} ${path.replace(/\?.*$/, '').replace(/\/[A-Za-z0-9]{22}(?=\/|$)/g, '/{id}')}`;
}

function parseJson(text: string): unknown {
  if (text === '') return null; // e.g. 204 No Content
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
