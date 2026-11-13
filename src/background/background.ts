import 'webextension-polyfill';
import JSZip from 'jszip';
import type { FetchImagesMessage, ForwardedMessage } from '../types/messages';
import { extensionFor } from '../shared/images';

const CONTENT_SCRIPT_FILES = ['content/content.js'];
const CONTENT_STYLE_FILES = ['content/inspector.css'];

const FORWARDED_TYPES = new Set(['enter-inspect-mode', 'exit-inspect-mode', 'clip-full-page']);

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
  const unique = Array.from(new Set(urls)).filter((url) => /^https?:/i.test(url));

  await Promise.allSettled(unique.map(async (url, index) => {
    const baseName = `img-${String(index + 1).padStart(3, '0')}`;

    try {
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const blob = await response.blob();
      const path = `images/${baseName}${extensionFor(blob.type, url)}`;
      zip.file(path, await blob.arrayBuffer());
      paths[url] = path;
    } catch (error) {
      console.warn('[AI Clipper] Failed to fetch image:', url, error);
    }
  }));

  if (Object.keys(paths).length === 0) {
    return { data: new ArrayBuffer(0), paths };
  }

  const data = await zip.generateAsync({ type: 'arraybuffer' });
  return { data, paths };
}

async function injectContentScript(tabId: number): Promise<void> {
  await browser.scripting.insertCSS({ target: { tabId }, files: CONTENT_STYLE_FILES });
  await browser.scripting.executeScript({ target: { tabId }, files: CONTENT_SCRIPT_FILES });
}

async function forwardToActiveTab(message: ForwardedMessage): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('No active tab found.');

  const tabId = tab.id;
  const url = tab.url ?? '';

  try {
    await browser.tabs.sendMessage(tabId, message);
    return;
  } catch (error) {
    if (url && !/^(https?|file):/i.test(url)) {
      throw new Error('This page does not allow extensions to run.');
    }
  }

  try {
    await injectContentScript(tabId);
    await browser.tabs.sendMessage(tabId, message);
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
