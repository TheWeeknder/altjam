import { GLASS_LEVELS, type GlassLevel, TEXT_SIZES, type TextSize } from '../../shared/ipc.js';
import { PROCESS_NAME_MAX } from '../../shared/limits.js';
import { h, inputValue, submit } from '../dom.js';
import { accountText, canSignIn, canSignOut, OTHER_ACCOUNT_NOTE, SETTING_FIELDS } from '../model.js';
import type { Actions, Ui } from '../ui.js';
import { clientIdForm } from './client-id.js';
import { card, checkboxRow, draftInput, errorFor, muted, pageTitle } from './common.js';

/** The Spotify account, start with Windows, notifications, text size, window glass, timings and the ignore list: one card each (D42). */
export function settingsPage(ui: Ui, act: Actions): HTMLElement {
  return h(
    'section',
    { class: 'page', 'data-key': 'page-settings' },
    pageTitle('Settings'),
    account(ui, act),
    startup(ui, act),
    notifications(ui, act),
    textSize(ui, act),
    glass(ui, act),
    timings(ui, act),
    ignoreList(ui, act),
  );
}

function timings(ui: Ui, act: Actions): HTMLElement {
  const current = ui.app.settings;
  return card(
    'Timings',
    'How long AltJam waits before it switches the music.',
    h(
      'form',
      // novalidate: AltJam's own messages, which stay on screen, instead of the browser's pop-up.
      { class: 'fields', novalidate: true, onsubmit: submit(() => act.saveSettings()) },
      SETTING_FIELDS.map((field) => {
        const error = ui.settingErrors[field.key];
        const helpId = `help-${field.key}`;
        const errorId = `error-${field.key}`;
        return h(
          'div',
          { class: 'field' },
          h(
            'label',
            {},
            h('span', {}, field.label),
            h('input', {
              type: 'number',
              'data-key': `setting-${field.key}`,
              min: field.min,
              max: field.max,
              step: 1,
              value: ui.settingDrafts[field.key] ?? String(current[field.key]),
              'aria-describedby': error === undefined ? helpId : `${errorId} ${helpId}`,
              'aria-invalid': error === undefined ? null : 'true',
              oninput: (e) => act.draftSetting(field.key, inputValue(e)),
            }),
            h('span', { class: 'muted' }, `${field.unit}s (${field.min}–${field.max})`),
          ),
          h('p', { class: 'muted', id: helpId }, field.help),
          error === undefined ? null : h('p', { class: 'error', role: 'alert', id: errorId }, error),
        );
      }),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'submit' }, 'Save timings'),
        h('span', { role: 'status' }, ui.settingsSaved ? 'Saved' : ''),
      ),
    ),
    errorFor(ui, 'settings'),
  );
}

function ignoreList(ui: Ui, act: Actions): HTMLElement {
  const { ignoredApps } = ui.app.settings;
  const { builtIn, explorerOverlays, ownProcess } = ui.app.neutral;
  return card(
    'Ignore list',
    'Switching to an ignored app never changes the music.',
    ignoredApps.length === 0
      ? muted('Your ignore list is empty.')
      : h(
          'ul',
          { class: 'list' },
          ignoredApps.map((app) =>
            h(
              'li',
              { 'data-key': app },
              h('span', {}, app),
              h('button', { type: 'button', 'aria-label': `Stop ignoring ${app}`, onclick: () => act.unignoreApp(app) }, 'Remove'),
            ),
          ),
        ),
    h(
      'form',
      { class: 'row', onsubmit: submit(() => act.ignoreApp()) },
      draftInput(ui, act, 'ignoreName', {
        'data-key': 'ignore-name',
        'aria-label': 'Program file name to ignore',
        placeholder: 'Program file, such as Discord.exe',
        maxlength: PROCESS_NAME_MAX,
      }),
      h('button', { type: 'submit' }, 'Ignore'),
    ),
    errorFor(ui, 'ignored'),
    h(
      'details',
      {},
      h('summary', {}, 'Always ignored'),
      muted('Parts of Windows and AltJam itself. These are built in and can’t be changed.'),
      h(
        'ul',
        { class: 'list' },
        builtIn.map((app) => h('li', {}, h('span', {}, app))),
        h('li', {}, h('span', {}, `explorer.exe, only these windows: ${explorerOverlays.join(', ')}`)),
        h('li', {}, h('span', {}, `${ownProcess} (AltJam itself)`)),
      ),
    ),
  );
}

function startup(ui: Ui, act: Actions): HTMLElement {
  const { available, on } = ui.app.startup;
  return card(
    'Start with Windows',
    'So it’s ready before you open your first app.',
    checkboxRow('Start AltJam when I sign in to Windows', on, (value) => act.setStartup(value), !available),
    available ? null : muted('Only in the packaged app (npm run package).'),
    errorFor(ui, 'startup'),
  );
}

function account(ui: Ui, act: Actions): HTMLElement {
  const view = ui.app.account;
  const title = 'Spotify account';
  const lede = 'The account AltJam plays your playlists with.';
  if (view.status === 'noClientId') return card(title, lede, h('p', {}, accountText(view)), clientIdForm(ui, act));
  if (ui.changingId && view.canChangeId && view.status !== 'signingIn') {
    const note = 'Saving a Client ID signs you out of Spotify in AltJam. Your profiles stay.';
    return card(title, lede, h('p', {}, note), clientIdForm(ui, act, () => act.showClientId(false)));
  }
  return card(
    title,
    lede,
    h(
      'div',
      { class: 'row' },
      h('span', {}, accountText(view)),
      canSignIn(view) ? h('button', { type: 'button', class: 'primary', 'data-key': 'sign-in', onclick: () => act.signIn() }, 'Sign in to Spotify') : null,
      view.status === 'signingIn' ? h('button', { type: 'button', onclick: () => act.cancelSignIn() }, 'Cancel') : null,
      canSignOut(view) ? h('button', { type: 'button', onclick: () => act.signOut() }, 'Sign out') : null,
      view.canChangeId && view.status !== 'signingIn'
        ? h('button', { type: 'button', 'data-key': 'change-client-id', onclick: () => act.showClientId(true) }, 'Change Client ID')
        : null,
    ),
    view.mode === 'spotify' ? muted(OTHER_ACCOUNT_NOTE) : null,
    errorFor(ui, 'account'),
  );
}

function notifications(ui: Ui, act: Actions): HTMLElement {
  return card(
    'Notifications',
    'AltJam can tell you when it changes the music.',
    checkboxRow('Show a notification when AltJam switches or pauses', ui.app.notifications, (on) => act.setNotifications(on)),
    errorFor(ui, 'notifications'),
  );
}

const TEXT_SIZE_NAMES: Record<TextSize, string> = { normal: 'Normal', large: 'Large', extraLarge: 'Extra large' };
const GLASS_NAMES: Record<GlassLevel, string> = { clear: 'Clear', balanced: 'Balanced', solid: 'Solid' };

/** A few choices as buttons, with the current one marked. */
function choices<T extends string>(label: string, options: readonly T[], names: Record<T, string>, current: T, pick: (option: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'chips', role: 'group', 'aria-label': label },
    options.map((option) =>
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(option === current), onclick: () => pick(option) }, names[option]),
    ),
  );
}

function textSize(ui: Ui, act: Actions): HTMLElement {
  return card(
    'Text size',
    'Makes the text and buttons in this window larger.',
    choices('Text size', TEXT_SIZES, TEXT_SIZE_NAMES, ui.app.textSize, (size) => act.setTextSize(size)),
    errorFor(ui, 'textSize'),
  );
}

function glass(ui: Ui, act: Actions): HTMLElement {
  return card(
    'Window glass',
    'How much of your desktop shows through AltJam. Needs Windows 11 with Transparency effects on.',
    choices('Window glass', GLASS_LEVELS, GLASS_NAMES, ui.app.glass, (level) => act.setGlass(level)),
    errorFor(ui, 'glass'),
  );
}
