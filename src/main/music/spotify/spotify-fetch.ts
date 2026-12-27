import type { Scheduler } from '../../core/switcher.js';
import type { TokenSource } from './auth.js';
import { mapSpotifyError, parseRetryAfter, QuotaExceededError } from './errors.js';

const API_URL = 'https://api.spotify.com/v1';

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
 * waits once on a plain 429 (never loops), fails fast on QUOTA_EXCEEDED, and maps failures to
 * readable errors. After QUOTA_EXCEEDED, that endpoint isn't called again until Spotify's wait is
 * over (D59). Counts every request in `calls`.
 * Any 2xx is success. Only GET bodies are parsed (PUT and POST bodies are ignored: pause once returned plain text).
 */
export class SpotifyApi {
  calls = 0;
  private readonly auth: TokenSource;
  private readonly fetch: typeof fetch;
  private readonly scheduler: Scheduler;
  private readonly log: (message: string) => void;
  /** When each endpoint that hit the quota may be called again (scheduler time). */
  private readonly blockedUntil = new Map<string, number>();

  constructor(auth: TokenSource, fetchFn: typeof fetch, scheduler: Scheduler, log: (message: string) => void) {
    this.auth = auth;
    this.fetch = fetchFn;
    this.scheduler = scheduler;
    this.log = log;
  }

  async request(method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<ApiResponse> {
    const endpoint = endpointOf(method, path);
    const blockedMs = (this.blockedUntil.get(endpoint) ?? 0) - this.scheduler.now();
    if (blockedMs > 0) throw new QuotaExceededError(Math.ceil(blockedMs / 1000), 'Quota exceeded earlier; not asking again yet.');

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
        const error = mapSpotifyError(429, text, waitSeconds);
        this.log(`429 on ${method} ${path}: Retry-After ${waitSeconds} s${error.reason ? ` (${error.reason})` : ''}.`);
        if (error instanceof QuotaExceededError) this.blockedUntil.set(endpoint, this.scheduler.now() + waitSeconds * 1000);
        if (error instanceof QuotaExceededError || waitedFor429) throw error;
        waitedFor429 = true;
        await new Promise<void>((resolve) => this.scheduler.setTimeout(resolve, waitSeconds * 1000));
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
