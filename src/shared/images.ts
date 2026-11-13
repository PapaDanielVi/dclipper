const MIME_EXTENSIONS: Array<[string, string]> = [
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/svg+xml', '.svg'],
  ['image/avif', '.avif'],
  ['image/bmp', '.bmp'],
  ['image/x-icon', '.ico'],
  ['image/tiff', '.tiff'],
];

/**
 * Returns the file extension for a MIME type, or null when it is unknown.
 */
export function extensionForMime(mimeType: string): string | null {
  const normalized = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_EXTENSIONS.find(([mime]) => mime === normalized)?.[1] ?? null;
}

/**
 * Returns the file extension taken from the URL path, or null when absent.
 */
export function extensionFromUrl(url: string): string | null {
  try {
    const match = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i);
    return match ? `.${match[1].toLowerCase()}` : null;
  } catch {
    return null;
  }
}

/**
 * Picks an extension from the response MIME type, the URL, or a generic suffix.
 */
export function extensionFor(mimeType: string, url: string): string {
  return extensionForMime(mimeType) ?? extensionFromUrl(url) ?? '.img';
}
