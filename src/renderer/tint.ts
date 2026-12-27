import { setVariable } from './dom.js';
import { averageColour } from './model.js';

let tintedArt: string | null = null;

/** Tints the background with the album cover's average colour (D42); the cover itself is untouched. */
export function tint(art: string | null): void {
  if (art === tintedArt) return;
  tintedArt = art;
  if (art === null) {
    setVariable('--tint', null);
    return;
  }
  const image = new Image();
  image.onload = () => {
    if (tintedArt !== art) return;
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const context = canvas.getContext('2d');
    if (context === null) return;
    context.drawImage(image, 0, 0, 16, 16);
    const colour = averageColour(context.getImageData(0, 0, 16, 16).data);
    if (colour !== null) setVariable('--tint', `rgb(${colour.r} ${colour.g} ${colour.b})`);
  };
  image.src = art;
}
