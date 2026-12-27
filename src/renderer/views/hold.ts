import {
  clockTime,
  HOLD_CHOICES,
  HOLD_NAME,
  holdChoiceLabel,
  holdText,
  PAUSE_NAME,
  pauseText,
  RELEASE_LABEL,
  RESUME_LABEL,
} from '../../shared/hold.js';
import { h } from '../dom.js';
import type { Actions, Ui } from '../ui.js';
import { errorFor } from './common.js';

/**
 * "Keep current music" (D31) as its own card in the sidebar; accent-coloured while it's on (D42).
 * While switching is paused ("Paused by you"), the card shows that pause and Resume switching (D50).
 */
export function holdCard(ui: Ui, act: Actions): HTMLElement {
  const text = holdText(ui.app.hold, clockTime);
  if (text !== null) return onCard(ui, act, HOLD_NAME, text, RELEASE_LABEL);
  const { pausedUntil } = ui.app;
  if (pausedUntil !== null) return onCard(ui, act, PAUSE_NAME, pauseText(pausedUntil, clockTime), RESUME_LABEL);
  return h(
    'section',
    { class: 'hold', 'aria-label': HOLD_NAME },
    h('h2', {}, HOLD_NAME),
    h('p', { class: 'caption' }, "playapp won't switch playlists while this is on."),
    h(
      'div',
      { class: 'chips' },
      HOLD_CHOICES.map((minutes) => h('button', { type: 'button', class: 'chip', onclick: () => act.startHold(minutes) }, holdChoiceLabel(minutes))),
    ),
    errorFor(ui, 'hold'),
  );
}

/** The amber card while playapp isn't switching, with the button that ends it. */
function onCard(ui: Ui, act: Actions, name: string, text: string, button: string): HTMLElement {
  return h(
    'section',
    { class: 'hold on', 'aria-label': name },
    h('h2', {}, name),
    h('p', { role: 'status' }, text),
    h('button', { type: 'button', class: 'primary', onclick: () => act.releaseHold() }, button),
    errorFor(ui, 'hold'),
  );
}
