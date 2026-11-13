import 'webextension-polyfill';
import JSZip from 'jszip';

console.log('[Background] Service worker starting...');

interface FetchImagesMessage {
  type: 'fetch-images';
  urls: string[];
}

type BackgroundMessage = FetchImagesMessage | 
  { type: 'enter-inspect-mode' | 'exit-inspect-mode' | 'clip-full-page' | 'clip-selected' | 'update-settings'; settings?: any };

async function forwardToContentScript(message: BackgroundMessage): Promise<void> {
  console.log('[Background] Forwarding message:', message.type);
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  console.log('[Background] Active tabs:', tabs.map((t: { id?: number; url?: string }) => ({ id: t.id, url: t.url })));
  if (tabs[0]?.id) {
    try {
      await browser.tabs.sendMessage(tabs[0].id, message);
      console.log('[Background] Message sent successfully');
    } catch (e) {
      console.error('[Background] Failed to send message:', e);
    }
  } else {
    console.warn('[Background] No active tab found');
  }
}

browser.runtime.onMessage.addListener(
  (message: BackgroundMessage, _sender: any, sendResponse: (response?: any) => void) => {
    if (message.type === 'fetch-images') {
      const zip = new JSZip();

      // Sort URLs to ensure consistent ordering
      const sortedUrls = [...message.urls].sort();

      async function fetchAndAddImage(url: string, index: number): Promise<void> {
        try {
          const response = await fetch(url);
          if (response.ok) {
            const blob = await response.blob();
            const mimeType = response.headers.get('content-type') || 'application/octet-stream';
            let ext = '.jpg';
            if (mimeType.includes('png')) ext = '.png';
            if (mimeType.includes('gif')) ext = '.gif';
            if (mimeType.includes('webp')) ext = '.webp';

            const fileName = `img-${String(index + 1).padStart(3, '0')}${ext}`;
            zip.file(fileName, await blob.arrayBuffer(), { binary: true });
          }
        } catch (e) {
          console.error(`Failed to fetch image ${url}:`, e);
        }
      }

      // Fetch images in parallel with indexed names
      Promise.allSettled(sortedUrls.map((url, i) => fetchAndAddImage(url, i))).then(async () => {
        const zipData = await zip.generateAsync({ type: 'arraybuffer' });
        sendResponse({ type: 'images-fetched', data: zipData });
      });

      return true; // Keep message channel open for async response
    }

    // Forward UI messages to content script
    if (message.type === 'enter-inspect-mode' || 
        message.type === 'exit-inspect-mode' || 
        message.type === 'clip-full-page' || 
        message.type === 'clip-selected' || 
        message.type === 'update-settings') {
      forwardToContentScript(message);
      return true;
    }

    return false;
  }
);