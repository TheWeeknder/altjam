import { describe, expect, it } from 'vitest';
import { glassSetting, textSizeSetting } from '../../src/main/window/saved-choice.js';

function meta(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return { get: (key: string) => values.get(key) ?? null, set: (key: string, value: string) => void values.set(key, value) };
}

describe('glassSetting (D47)', () => {
  it('is Balanced until a level is picked, and keeps the pick', () => {
    const store = meta();
    expect(glassSetting(store).get()).toBe('balanced');
    expect(glassSetting(store).set('clear')).toBe('clear');
    expect(glassSetting(store).get()).toBe('clear');
  });

  it('falls back to Balanced when the saved value is unknown', () => {
    expect(glassSetting(meta({ windowGlass: 'see-through' })).get()).toBe('balanced');
  });
});

describe('textSizeSetting (D68)', () => {
  it('is Normal until a size is picked, keeps the pick, and is saved apart from the glass', () => {
    const store = meta({ windowGlass: 'solid' });
    expect(textSizeSetting(store).get()).toBe('normal');
    textSizeSetting(store).set('large');
    expect(textSizeSetting(store).get()).toBe('large');
    expect(glassSetting(store).get()).toBe('solid');
    expect(textSizeSetting(meta({ textSize: 'huge' })).get()).toBe('normal');
  });
});
