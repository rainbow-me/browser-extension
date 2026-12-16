import {
  getPixelSizeForLayoutSize,
  maybeSignUri,
} from '~/entries/popup/handlers/imgix';

export const ICON_SIZE = 16;

/**
 * Uses the same CDN dimensions for preloading and display.
 */
export function iconSource(url: string): string | undefined {
  const size = getPixelSizeForLayoutSize(ICON_SIZE);
  return maybeSignUri(url, { w: size, h: size });
}

/**
 * Resolves once the thumbnail can be painted, or returns false if it did not load.
 */
export async function prepareIcon(
  url: string,
  signal: AbortSignal,
): Promise<boolean> {
  const src = iconSource(url);
  if (!src || signal.aborted) return false;

  const image = new Image();
  const cancel = () => image.removeAttribute('src');
  signal.addEventListener('abort', cancel, { once: true });

  try {
    image.src = src;
    await image.decode();
    return true;
  } catch {
    return false;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
