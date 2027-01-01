import { CLIENT_ID_INPUT_MAX, PLAYLIST_INPUT_MAX, PLAYLIST_NAME_MAX, PROCESS_NAME_MAX, PROFILE_NAME_MAX } from '../../shared/limits.js';
import { HOLD_PRESETS_MIN } from '../../shared/hold.js';
import { GLASS_LEVELS, TEXT_SIZES, WEB_PAGES, type Channel, type PlayerAction, type Request } from '../../shared/ipc.js';
import { ValidationError } from '../data/validation.js';

/**
 * Checks for everything the settings window sends. The window is trusted code, but its input is
 * still checked here, in the main process: right types, sane lengths, no unknown keys.
 * Business rules (bounds, duplicates, neutral apps) are checked again by the services.
 */

/** Only the settings page served by AltJam's own app:// protocol may call the API. */
export function isTrustedSender(url: string | undefined): boolean {
  return url !== undefined && url.startsWith('app://settings/');
}

function fail(message: string, field?: string): never {
  throw new ValidationError('invalid', `Invalid request: ${message}`, field);
}

function none(input: unknown): undefined {
  if (input !== undefined && input !== null) fail('this call takes no arguments.');
  return undefined;
}

/** A plain object with exactly the allowed keys (the required ones must be present). */
function object(input: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) fail('expected an object.');
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) fail(`unknown field "${key}".`, key);
  }
  for (const key of required) if (!(key in record)) fail(`"${key}" is missing.`, key);
  return record;
}

function string(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') fail(`"${field}" must be text.`, field);
  if (value.length > max) fail(`"${field}" is too long.`, field);
  return value;
}

function integer(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(`"${field}" must be a whole number from ${min} to ${max}.`, field);
  }
  return value;
}

function boolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') fail(`"${field}" must be true or false.`, field);
  return value;
}

const profileId = (value: unknown) => integer(value, 'profileId', 1, Number.MAX_SAFE_INTEGER);
const processName = (value: unknown) => string(value, 'processName', PROCESS_NAME_MAX);
const profileName = (value: unknown) => string(value, 'name', PROFILE_NAME_MAX * 4); // trimmed and limited by the service

/** One of `choices`, and nothing else. */
function oneOf<T extends string | number>(value: unknown, field: string, choices: readonly T[], or = ''): T {
  const known = choices.find((choice) => choice === value);
  if (known === undefined) fail(`"${field}" must be ${choices.join(', ')}${or}.`, field);
  return known;
}

// Whole requests that several channels share.

function onOff<K extends string>(key: K): (input: unknown) => Record<K, boolean> {
  return (input) => ({ [key]: boolean(object(input, [key])[key], key) }) as Record<K, boolean>;
}

const playlistUri = (input: unknown) => ({ uri: string(object(input, ['uri']).uri, 'uri', PLAYLIST_INPUT_MAX) });
const oneProfile = (input: unknown) => ({ profileId: profileId(object(input, ['profileId']).profileId) });
const oneApp = (input: unknown) => ({ processName: processName(object(input, ['processName']).processName) });
const profileApp = (input: unknown) => {
  const o = object(input, ['profileId', 'processName']);
  return { profileId: profileId(o.profileId), processName: processName(o.processName) };
};

const PLAYER_ACTIONS: readonly PlayerAction[] = ['previous', 'next', 'pause', 'play'];

type Validators = { [C in Channel]: (input: unknown) => Request<C> };

/** Every channel must be here: the type checks it. */
export const VALIDATORS: Validators = {
  'state:get': none,
  'apps:recent': none,
  'apps:running': onOff('all'),
  'playlists:list': onOff('fresh'),
  'playlists:cover': playlistUri,
  'playlists:length': playlistUri,
  'playlists:open': playlistUri,
  'nowplaying:get': none,
  'nowplaying:open': none,
  'player:control': (input) => ({ action: oneOf(object(input, ['action']).action, 'action', PLAYER_ACTIONS) }),
  'player:volume': (input) => ({ percent: integer(object(input, ['percent']).percent, 'percent', 0, 100) }),
  'account:set-client-id': (input) => ({ clientId: string(object(input, ['clientId']).clientId, 'clientId', CLIENT_ID_INPUT_MAX) }),
  'account:sign-in': none,
  'account:cancel-sign-in': none,
  'account:sign-out': none,
  'redirect-uri:copy': none,
  'web:open': (input) => ({ page: oneOf(object(input, ['page']).page, 'page', WEB_PAGES) }),
  'hold:start': (input) => {
    const { minutes } = object(input, ['minutes']);
    return { minutes: minutes === null ? null : oneOf(minutes, 'minutes', HOLD_PRESETS_MIN, ' or null') };
  },
  'hold:stop': none,
  'startup:set': onOff('on'),
  'notifications:set': onOff('on'),
  'glass:set': (input) => ({ level: oneOf(object(input, ['level']).level, 'level', GLASS_LEVELS) }),
  'text-size:set': (input) => ({ size: oneOf(object(input, ['size']).size, 'size', TEXT_SIZES) }),
  'profiles:create': (input) => ({ name: profileName(object(input, ['name']).name) }),
  'profiles:rename': (input) => {
    const o = object(input, ['profileId', 'name']);
    return { profileId: profileId(o.profileId), name: profileName(o.name) };
  },
  'profiles:delete': oneProfile,
  'profiles:add-app': profileApp,
  'profiles:remove-app': profileApp,
  'profiles:set-playlist': (input) => {
    const o = object(input, ['profileId', 'playlist'], ['name']);
    const name = o.name === undefined || o.name === null ? null : string(o.name, 'name', PLAYLIST_NAME_MAX);
    return { profileId: profileId(o.profileId), playlist: string(o.playlist, 'playlist', PLAYLIST_INPUT_MAX), name };
  },
  'profiles:set-quiet': (input) => {
    const o = object(input, ['profileId', 'quiet']);
    return { profileId: profileId(o.profileId), quiet: boolean(o.quiet, 'quiet') };
  },
  'settings:update': (input) => {
    const o = object(input, [], ['enterDwellSec', 'leaveDwellSec', 'overrideMin']);
    if (Object.keys(o).length === 0) fail('nothing to change.');
    const request: Request<'settings:update'> = {};
    // Wide ranges here; the exact bounds (D30) are checked by the settings service.
    if (o.enterDwellSec !== undefined) request.enterDwellSec = integer(o.enterDwellSec, 'enterDwellSec', 0, 100_000);
    if (o.leaveDwellSec !== undefined) request.leaveDwellSec = integer(o.leaveDwellSec, 'leaveDwellSec', 0, 100_000);
    if (o.overrideMin !== undefined) request.overrideMin = integer(o.overrideMin, 'overrideMin', 0, 100_000);
    return request;
  },
  'ignored:add': oneApp,
  'ignored:remove': oneApp,
  'playback:test': oneProfile,
};

/** Every channel, in one list: the main process registers exactly these. */
export const CHANNELS = Object.keys(VALIDATORS) as Channel[];
