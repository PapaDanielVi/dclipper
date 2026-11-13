const MIME_EXTENSIONS: Array<[string, string]> = [
  ['image/png', '.png'],
  ['image/apng', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/svg+xml', '.svg'],
  ['image/avif', '.avif'],
  ['image/bmp', '.bmp'],
  ['image/x-icon', '.ico'],
  ['image/vnd.microsoft.icon', '.ico'],
  ['image/tiff', '.tiff'],
];

const SVG_SNIFF_BYTES = 4096;

const SIGNATURES: Array<{ extension: string; bytes: number[] }> = [
  { extension: '.png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { extension: '.jpg', bytes: [0xff, 0xd8, 0xff] },
  { extension: '.gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  { extension: '.bmp', bytes: [0x42, 0x4d] },
  { extension: '.tiff', bytes: [0x49, 0x49, 0x2a, 0x00] },
  { extension: '.tiff', bytes: [0x4d, 0x4d, 0x00, 0x2a] },
  { extension: '.ico', bytes: [0x00, 0x00, 0x01, 0x00] },
];

/**
 * Returns the file extension for a MIME type, or null when it is not a known
 * image type. Only allowlisted image extensions are ever used for downloads.
 */
export function extensionForMime(mimeType: string): string | null {
  const normalized = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_EXTENSIONS.find(([mime]) => mime === normalized)?.[1] ?? null;
}

function startsWithBytes(bytes: Uint8Array, signature: number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((byte, index) => bytes[index] === byte);
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) return '';

  let text = '';
  for (let index = offset; index < offset + length; index += 1) {
    text += String.fromCharCode(bytes[index]);
  }
  return text;
}

function svgPrefix(bytes: Uint8Array): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, SVG_SNIFF_BYTES));
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(slice);
  } catch {
    return '';
  }
}

/**
 * Identifies an image format from its magic bytes. This is the authority for
 * the saved file extension, so a URL or a spoofed Content-Type cannot trick the
 * extension into writing an executable or HTML file into the archive.
 */
export function sniffImageExtension(bytes: Uint8Array): string | null {
  for (const signature of SIGNATURES) {
    if (startsWithBytes(bytes, signature.bytes)) return signature.extension;
  }

  if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') return '.webp';

  if (asciiAt(bytes, 4, 4) === 'ftyp') {
    const brand = asciiAt(bytes, 8, 4);
    if (brand === 'avif' || brand === 'avis') return '.avif';
  }

  if (/<svg[\s>]/i.test(svgPrefix(bytes))) return '.svg';

  return null;
}
