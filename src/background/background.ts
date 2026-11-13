import 'webextension-polyfill';
import JSZip from 'jszip';
import type {
  ClipForNotebookLmMessage,
  ClipForNotebookLmResponse,
  FetchImagesMessage,
  ForwardedMessage,
} from '../types/messages';
import { extensionForMime, sniffImageExtension } from '../shared/images';

const CONTENT_SCRIPT_FILES = ['content/content.js'];
const CONTENT_STYLE_FILES = ['content/inspector.css'];

const FORWARDED_TYPES = new Set(['enter-inspect-mode', 'exit-inspect-mode', 'clip-full-page']);

const MAX_IMAGES = 120;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;
const FETCH_CONCURRENCY = 6;

interface DownloadedImage {
  bytes: Uint8Array;
  extension: string;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Chrome serializes extension messages as JSON, so binary data has to travel
 * as base64 instead of an ArrayBuffer.
 */
function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }

  return btoa(binary);
}

async function bundleImages(urls: string[]): Promise<{ data: ArrayBuffer; paths: Record<string, string> }> {
  const zip = new JSZip();
  const paths: Record<string, string> = {};
  const unique = Array.from(new Set(urls)).filter(isHttpUrl).slice(0, MAX_IMAGES);

  let totalBytes = 0;

  await mapWithConcurrency(unique, FETCH_CONCURRENCY, async (url, index) => {
    const baseName = `img-${String(index + 1).padStart(3, '0')}`;
    const image = await downloadImage(url);
    if (!image) return;

    if (totalBytes + image.bytes.length > MAX_TOTAL_BYTES) {
      console.warn('[AI Clipper] Skipped image, total size limit reached:', url);
      return;
    }

    totalBytes += image.bytes.length;
    const path = `images/${baseName}${image.extension}`;
    zip.file(path, image.bytes);
    paths[url] = path;
  });

  if (Object.keys(paths).length === 0) {
    return { data: new ArrayBuffer(0), paths };
  }

  const data = await zip.generateAsync({ type: 'arraybuffer' });
  return { data, paths };
}

function isHttpUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Downloads one image with a timeout and hard size cap. The saved extension is
 * derived from the file's magic bytes, so a spoofed Content-Type or a URL that
 * ends in .exe can never place an executable in the archive.
 */
async function downloadImage(url: string): Promise<DownloadedImage | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, { credentials: 'include', signal: controller.signal });
    if (!response.ok) {
      console.warn('[AI Clipper] Skipped image, HTTP status', response.status, url);
      return null;
    }

    const declaredLength = Number(response.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
      console.warn('[AI Clipper] Skipped oversized image:', url);
      return null;
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) {
      console.warn('[AI Clipper] Skipped oversized image:', url);
      return null;
    }

    const extension = sniffImageExtension(bytes)
      ?? extensionForMime(response.headers.get('content-type') ?? '');

    if (!extension) {
      console.warn('[AI Clipper] Skipped non-image response:', url, response.headers.get('content-type'));
      return null;
    }

    return { bytes, extension };
  } catch (error) {
    console.warn('[AI Clipper] Failed to fetch image:', url, error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Runs async work over a list with a bounded number of parallel requests.
 */
async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let nextIndex = 0;

  const run = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      await worker(items[index], index);
    }
  };

  const runners = Array.from({ length: Math.min(limit, items.length) }, run);
  await Promise.allSettled(runners);
}

async function injectContentScript(tabId: number): Promise<void> {
  await browser.scripting.insertCSS({ target: { tabId }, files: CONTENT_STYLE_FILES });
  await browser.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPT_FILES });
}

async function forwardToActiveTab(message: ForwardedMessage): Promise<unknown> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('No active tab found.');

  const tabId = tab.id;
  const url = tab.url ?? '';

  try {
    return await browser.tabs.sendMessage(tabId, message);
  } catch (error) {
    if (url && !/^(https?|file):/i.test(url)) {
      throw new Error('This page does not allow extensions to run.');
    }
  }

  try {
    await injectContentScript(tabId);
    return await browser.tabs.sendMessage(tabId, message);
  } catch (error) {
    throw new Error(`Could not reach the page: ${errorMessage(error)}`);
  }
}

browser.runtime.onMessage.addListener(
  (message: { type?: string; urls?: string[] }, _sender: unknown, sendResponse: (response?: unknown) => void) => {
    const type = message?.type;
    if (!type) return false;

    if (type === 'fetch-images') {
      const fetchMessage = message as FetchImagesMessage;
      void bundleImages(fetchMessage.urls ?? [])
        .then((result) => {
          sendResponse({ type: 'images-fetched', data: toBase64(result.data), paths: result.paths });
        })
        .catch((error) => {
          console.error('[AI Clipper] Image bundling failed:', error);
          sendResponse({ type: 'images-fetched', paths: {} });
        });
      return true;
    }

    if (type === 'clip-for-notebook-lm') {
      void forwardToActiveTab(message as ClipForNotebookLmMessage)
        .then((response) => {
          const result = response as ClipForNotebookLmResponse | undefined;
          sendResponse(result ?? { ok: false, error: 'The page did not return any content.' });
        })
        .catch((error) => {
          console.error('[AI Clipper] NotebookLM clip failed:', error);
          sendResponse({ ok: false, error: errorMessage(error) });
        });
      return true;
    }

    if (FORWARDED_TYPES.has(type)) {
      void forwardToActiveTab(message as ForwardedMessage)
        .then(() => sendResponse({ ok: true }))
        .catch((error) => {
          console.error('[AI Clipper] Failed to reach content script:', error);
          sendResponse({ ok: false, error: errorMessage(error) });
        });
      return true;
    }

    return false;
  },
);
