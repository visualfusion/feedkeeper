export interface ImageFocus { x: number; y: number }

const clamp = (value: number) => Math.min(1, Math.max(0, Math.round(value * 1000) / 1000));

/**
 * The point of a picture that must stay in view when it is cropped, as fractions of its width and height, when the
 * address says so: `fp-x`/`fp-y` (imgix, 0 to 1) or `_fpx44_fpy50` in the file name (percent). Null otherwise.
 */
export function imageFocus(raw: string | null | undefined): ImageFocus | null {
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  const x = Number(url.searchParams.get("fp-x"));
  const y = Number(url.searchParams.get("fp-y"));
  if (url.searchParams.has("fp-x") && url.searchParams.has("fp-y") && Number.isFinite(x) && Number.isFinite(y)) return { x: clamp(x), y: clamp(y) };
  const named = /_fpx(\d{1,3}(?:\.\d+)?)_fpy(\d{1,3}(?:\.\d+)?)(?=[_.]|$)/i.exec(url.pathname);
  return named ? { x: clamp(Number(named[1]) / 100), y: clamp(Number(named[2]) / 100) } : null;
}
