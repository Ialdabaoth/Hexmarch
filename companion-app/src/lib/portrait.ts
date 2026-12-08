// Turns a picture into a square portrait at its own resolution, for crisp printed sheets.
// Pictures live in the device's picture store and the campaign's art file, not in the sheet's
// JSON, so they no longer need shrinking (Heph 2026-12-08). Only a picture past MAX_SIDE, the
// biggest canvas every phone browser can draw, comes down to it.
// Pictures with see-through areas stay PNG so the card shows through them; the rest
// become JPEG at high quality, which is far smaller than PNG.
export const MAX_SIDE = 4096;

export async function portraitFromFile(file: File, max = MAX_SIDE): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const size = portraitSide(bitmap.width, bitmap.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  // Centre crop to a square.
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  return hasTransparency(ctx, size) ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
}

// The portrait's side: the picture's shorter side, never past max.
export function portraitSide(width: number, height: number, max = MAX_SIDE): number {
  return Math.max(1, Math.min(Math.round(Math.min(width, height)), max));
}

function hasTransparency(ctx: CanvasRenderingContext2D, size: number): boolean {
  const pixels = ctx.getImageData(0, 0, size, size).data;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return true;
  return false;
}
