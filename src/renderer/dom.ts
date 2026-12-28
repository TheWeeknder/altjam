import { reuse } from './model.js';

export type Child = Node | string | null | false | undefined;
type Handler = (event: Event) => void;
type Prop = string | number | boolean | null | undefined | Handler;

/** Each element's event handlers, by property name, so `patch` can hand them to the element it keeps. */
const handlers = new WeakMap<Element, Record<string, Handler>>();

/**
 * Creates an element. Strings become text nodes, never HTML, so names typed by the user or
 * coming from Spotify can't inject markup. Props: `onclick`/`oninput`/`onsubmit`... set the
 * handler (no inline handlers, which the CSP blocks anyway), `value` sets the property,
 * `true` sets an empty attribute and `false`/null/undefined leave it out.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, Prop> = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  const own: Record<string, Handler> = {};
  handlers.set(element, own);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') {
      own[name] = value;
      Reflect.set(element, name, value);
    } else if (name === 'value' && element instanceof HTMLInputElement) element.value = String(value);
    else element.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== false && child !== undefined) element.append(child);
  return element;
}

/**
 * Makes the content of `root` look like `nodes`, changing the elements that are already there (D66).
 * So an update keeps the focus, the cursor, the scroll positions and running animations. If the
 * control with the focus is gone, the one that took its place gets it.
 */
export function patch(root: HTMLElement, ...nodes: Element[]): void {
  const controls = () => [...root.querySelectorAll<HTMLElement>('button:enabled, input:enabled, summary')];
  const before = controls();
  const at = before.findIndex((control) => control === document.activeElement);
  updateChildren(root, nodes);
  const focused = before[at];
  if (focused === undefined || (focused.isConnected && !focused.matches(':disabled'))) return;
  const now = controls();
  now[Math.min(at, now.length - 1)]?.focus();
}

/**
 * Two nodes with the same tag and key are the same thing on screen. The key is the `data-key`; without
 * one, a button's label, so it never turns into another button while it has the focus; or the first class.
 */
function keyOf(node: Node): string {
  if (!(node instanceof HTMLElement)) return node.nodeName;
  const label = node instanceof HTMLButtonElement ? (node.getAttribute('aria-label') ?? node.textContent) : undefined;
  return `${node.nodeName} ${node.dataset['key'] ?? label ?? node.classList[0] ?? ''}`;
}

function updateChildren(parent: Element, next: readonly Node[]): void {
  const old = [...parent.childNodes];
  const reused = reuse(old.map(keyOf), next.map(keyOf));
  old.forEach((node, index) => {
    if (!reused.includes(index)) node.remove();
  });
  next.forEach((node, index) => {
    const from = reused[index];
    const kept = typeof from === 'number' ? old[from] : undefined;
    if (kept === undefined) parent.insertBefore(node, parent.childNodes[index] ?? null);
    else update(kept, node);
  });
}

/** Gives a kept node the text, or the attributes, handlers, state and children, of the new one. */
function update(kept: Node, next: Node): void {
  if (!(kept instanceof HTMLElement) || !(next instanceof HTMLElement)) {
    if (kept.nodeValue !== next.nodeValue) kept.nodeValue = next.nodeValue;
    return;
  }
  // `open`: whether a <details> is unfolded is up to the user.
  for (const name of kept.getAttributeNames()) if (!next.hasAttribute(name) && name !== 'open') kept.removeAttribute(name);
  for (const name of next.getAttributeNames()) {
    const value = next.getAttribute(name) ?? '';
    if (kept.getAttribute(name) !== value) kept.setAttribute(name, value);
  }
  const own = handlers.get(next) ?? {};
  for (const name of Object.keys({ ...handlers.get(kept), ...own })) Reflect.set(kept, name, own[name] ?? null);
  handlers.set(kept, own);
  if (kept instanceof HTMLInputElement && next instanceof HTMLInputElement) {
    if (kept.value !== next.value) kept.value = next.value; // only then: setting it moves the cursor
    kept.checked = next.checked;
  }
  updateChildren(kept, [...next.childNodes]);
}

/** Sets a CSS variable on the page, or removes it. CSSOM, not a style attribute: the CSP allows it. */
export function setVariable(name: string, value: string | null): void {
  const { style } = document.documentElement;
  if (value === null) style.removeProperty(name);
  else style.setProperty(name, value);
}

export function inputValue(event: Event): string {
  return event.target instanceof HTMLInputElement ? event.target.value : '';
}

/** An onsubmit handler that stays on the page. */
export function submit(action: () => void): (event: Event) => void {
  return (event) => {
    event.preventDefault();
    action();
  };
}

/** An onkeydown handler that closes something with Esc. */
export function onEscape(close: () => void): (event: Event) => void {
  return (event) => {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return;
    event.preventDefault();
    close();
  };
}
