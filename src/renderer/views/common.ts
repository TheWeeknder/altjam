import { type Child, h, inputValue } from '../dom.js';
import { monogram } from '../model.js';
import type { Actions, Drafts, Scope, Ui } from '../ui.js';

/** The last error from the main process, if it belongs here. */
export function errorFor(ui: Ui, scope: Scope): HTMLElement | null {
  return ui.error?.scope === scope ? h('p', { class: 'error', role: 'alert' }, ui.error.message) : null;
}

export function muted(text: string): HTMLElement {
  return h('p', { class: 'muted' }, text);
}

/** A page's heading. It can take the focus when a new page opens (D66). */
export function pageTitle(text: string): HTMLElement {
  return h('h1', { tabindex: -1 }, text);
}

/** A titled box with one line about what it's for (D42). */
export function card(title: string, lede: string, ...children: (Child | Child[])[]): HTMLElement {
  return h('section', { class: 'card' }, h('h2', {}, title), h('p', { class: 'lede' }, lede), ...children);
}

/** A text field that keeps what's typed in `ui.drafts`; `rerender` for a live filter. */
export function draftInput(
  ui: Ui,
  act: Actions,
  draft: keyof Drafts,
  props: Record<string, string | number>,
  rerender = false,
): HTMLElement {
  return h('input', {
    type: 'text',
    ...props,
    value: ui.drafts[draft],
    oninput: (e) => act.draft(draft, inputValue(e), rerender),
  });
}

export function checkboxRow(label: string, checked: boolean, onchange: (on: boolean) => void, disabled = false): HTMLElement {
  return h(
    'label',
    { class: 'row' },
    h('input', {
      type: 'checkbox',
      checked,
      disabled,
      onchange: (e) => onchange(e.target instanceof HTMLInputElement && e.target.checked),
    }),
    h('span', {}, label),
  );
}

/** Three bars that move while music plays and stand still when it's paused (D42). Decoration only. */
export function equalizer(moving: boolean): HTMLElement {
  return h('span', { class: moving ? 'eq' : 'eq still', 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('i', {}));
}

/**
 * A cover, unaltered and uncropped (Spotify's design guidelines), or the profile's first letter
 * when there's none. `size`: the CSS class that sets its size and corners.
 */
export function art(dataUrl: string | null | undefined, size: 'thumb' | 'tile' | 'hero', name: string): HTMLElement {
  if (typeof dataUrl === 'string') return h('img', { class: `art ${size}`, src: dataUrl, alt: '' });
  const { letter, tone } = monogram(name);
  return h('span', { class: `art ${size} mono tone-${tone}`, 'aria-hidden': 'true' }, letter);
}

/** Spotify's full logo, credited next to its covers and songs (D41): unaltered, white on the dark window. */
export function spotifyLogo(): HTMLElement {
  return h('img', { class: 'spotify-logo', src: 'spotify-logo-white.svg', alt: 'Spotify' });
}
