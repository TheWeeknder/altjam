import { REDIRECT_URI } from '../../shared/ipc.js';
import { CLIENT_ID_INPUT_MAX } from '../../shared/limits.js';
import { h, onEscape, submit } from '../dom.js';
import type { Actions, Ui } from '../ui.js';
import { draftInput, errorFor } from './common.js';

/**
 * How to make your own Spotify app, and the field for its Client ID (D72), in Get started and
 * Settings. `onCancel`: when there is an ID already, so the form can be closed again.
 */
export function clientIdForm(ui: Ui, act: Actions, onCancel?: () => void): HTMLElement {
  const link = (label: string, page: Parameters<Actions['openWeb']>[0]) =>
    h('button', { type: 'button', class: 'link', onclick: () => act.openWeb(page) }, label);
  return h(
    'form',
    { class: 'client-id', onsubmit: submit(() => act.saveClientId()), onkeydown: onCancel === undefined ? null : onEscape(onCancel) },
    h(
      'ol',
      {},
      h(
        'li',
        {},
        'Open the Spotify dashboard, sign in and click Create app.',
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => act.openWeb('dashboard') }, 'Open Spotify dashboard')),
      ),
      h('li', {}, 'Give the app any name, such as My AltJam, and any description.'),
      h(
        'li',
        {},
        'Paste this under Redirect URIs and click Add:',
        h(
          'div',
          { class: 'row' },
          h('code', {}, REDIRECT_URI),
          h('button', { type: 'button', 'aria-label': 'Copy the Redirect URI', onclick: () => act.copyRedirectUri() }, 'Copy'),
          h('span', { role: 'status' }, ui.redirectCopied ? 'Copied' : ''),
        ),
      ),
      h('li', {}, 'Agree to Spotify’s terms and click Save.'),
      h('li', {}, 'Copy the Client ID that Spotify shows and paste it here:'),
    ),
    h(
      'div',
      { class: 'row' },
      draftInput(ui, act, 'clientId', {
        'data-key': 'client-id',
        'aria-label': 'Client ID',
        'aria-describedby': 'client-id-note',
        placeholder: 'Client ID',
        maxlength: CLIENT_ID_INPUT_MAX,
        autocomplete: 'off',
        spellcheck: 'false',
      }),
      h('button', { type: 'submit', class: 'primary' }, 'Agree and save'),
      onCancel === undefined ? null : h('button', { type: 'button', onclick: onCancel }, 'Cancel'),
    ),
    errorFor(ui, 'clientId'),
    h(
      'p',
      { class: 'muted', id: 'client-id-note' },
      'With “Agree and save” you agree to AltJam’s ',
      link('user agreement', 'terms'),
      '. The ',
      link('privacy policy', 'privacy'),
      ' says what AltJam keeps on this PC.',
    ),
  );
}
