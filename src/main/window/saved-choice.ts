import type { MetaRepository } from '../data/repositories.js';
import { GLASS_LEVELS, type GlassLevel, TEXT_SIZES, type TextSize } from '../../shared/ipc.js';

/** A setting with a few fixed values, kept in the meta table. An unknown saved value reads as the fallback. */
export class SavedChoice<T extends string> {
  constructor(
    private readonly meta: MetaRepository,
    private readonly key: string,
    private readonly options: readonly T[],
    private readonly fallback: T,
  ) {}

  get(): T {
    const saved = this.meta.get(this.key);
    return this.options.find((option) => option === saved) ?? this.fallback;
  }

  set(value: T): T {
    this.meta.set(this.key, value);
    return value;
  }
}

/** "Window glass" (D47): Balanced unless the user picked another level. */
export const glassSetting = (meta: MetaRepository): SavedChoice<GlassLevel> => new SavedChoice(meta, 'windowGlass', GLASS_LEVELS, 'balanced');

/** "Text size" (D68): Normal unless the user picked a larger one. */
export const textSizeSetting = (meta: MetaRepository): SavedChoice<TextSize> => new SavedChoice(meta, 'textSize', TEXT_SIZES, 'normal');
