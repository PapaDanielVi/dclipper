import JSZip from 'jszip';

chrome.runtime.onMessage.addListener(
  (_message: { type: string; urls: string[] }, _sender, sendResponse) => {
    if (_message.type === 'fetch-images') {
      const zip = new JSZip();

      // Sort URLs to ensure consistent ordering
      const sortedUrls = [..._message.urls].sort();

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
      Promise.allSettled(sortedUrls.map((url, i) => fetchAndAddImage(url, i))).then(() => {
        const zipData = zip.generate({ type: 'arraybuffer' });
        sendResponse({ type: 'images-fetched', data: zipData });
      });

      return true; // Keep message channel open for async response
    }
    return false;
  }
);