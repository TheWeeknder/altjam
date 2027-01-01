import { h } from '../dom.js';
import { MOCK_NOTE, setupProfile, setupSteps, showSetup, type SetupStep } from '../model.js';
import type { Actions, Ui } from '../ui.js';
import { clientIdForm } from './client-id.js';
import { errorFor, muted, pageTitle } from './common.js';

/** Whether Get started takes the place of Now playing (D69): not when a song or a real problem has to show. */
export function setupLeads(ui: Ui): boolean {
  const view = ui.nowPlaying;
  const nothingToShow = view.kind === 'nothing' || (view.kind === 'unavailable' && (view.problem === 'signedOut' || view.problem === 'mock'));
  return showSetup(ui.app.profiles) && nothingToShow;
}

/** First-run steps (D35), until a profile is active. The next one has its button (D69). */
export function setupPanel(ui: Ui, act: Actions): HTMLElement | null {
  const { account, profiles } = ui.app;
  if (!showSetup(profiles)) return null;
  const steps = setupSteps(account, profiles);
  const next = steps.find((step) => !step.done);
  return h(
    'section',
    { class: 'page now empty', 'data-key': 'page-setup' },
    setupLeads(ui) ? pageTitle('Get started') : h('h2', {}, 'Get started'),
    h('p', { class: 'lede' }, `AltJam plays the right playlist for the app you’re using. Set it up in ${steps.length === 5 ? 'five' : 'four'} steps.`),
    h('ol', { class: 'card setup' }, steps.map((step) => setupStep(ui, step, step === next, act))),
    account.mode === 'mock' ? muted(`Mock mode: ${MOCK_NOTE}`) : null,
  );
}

function setupStep(ui: Ui, step: SetupStep, isNext: boolean, act: Actions): HTMLElement {
  const started = step.action === 'newProfile' && ui.creating; // its name field is open in the sidebar
  return h(
    'li',
    { class: step.done ? 'done' : isNext ? 'next' : null },
    h('span', { class: 'mark', 'aria-hidden': 'true' }, step.done ? '✓' : '○'),
    h(
      'span',
      { class: 'step' },
      h('span', {}, step.done ? h('span', { class: 'sr' }, 'Done: ') : null, step.label),
      isNext ? h('span', { class: 'muted' }, step.help) : null,
      isNext && (step.action === 'signIn' || step.action === 'cancelSignIn') ? errorFor(ui, 'account') : null,
    ),
    step.done && step.action === 'connect' && ui.app.account.canChangeId && ui.app.account.status !== 'signingIn'
      ? h('button', { type: 'button', onclick: () => act.showClientId(true) }, 'Change Client ID')
      : null,
    isNext && step.button !== null && !started
      ? h('button', { type: 'button', class: step.action === 'cancelSignIn' ? null : 'primary', 'data-key': 'setup-next', onclick: () => start(ui, step, act) }, step.button)
      : null,
    isNext && step.action === 'connect' ? clientIdForm(ui, act) : null,
  );
}

function start(ui: Ui, step: SetupStep, act: Actions): void {
  if (step.action === 'signIn') return act.signIn();
  if (step.action === 'cancelSignIn') return act.cancelSignIn();
  if (step.action === 'newProfile') return act.showCreate(true);
  act.open(setupProfile(ui.app.profiles)?.id ?? null);
  if (step.action === 'addApps') act.showAppPicker(true);
  else act.showPicker(true);
}
