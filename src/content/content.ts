import Defuddle from 'defuddle/full';
import DOMPurify from 'dompurify';
import JSZip from 'jszip';

const INSPECT_CLASS = 'ai-clipper-inspect-overlay';
const TAG_BADGE_CLASS = 'ai-clipper-tag-badge';

let inspectTimeout: NodeJS.Timeout | null = null;
let hoveredElement: HTMLElement | null = null;
let lockedTarget: HTMLElement | null = null;
let isInspectMode = false;

function enterInspectMode(): void {
  if (isInspectMode) return;

  exitInspectMode(true);

  isInspectMode = true;

  const overlay = document.createElement('div');
  overlay.className = INSPECT_CLASS;
  overlay.style.cssText = `
    position: fixed;
    z-index: 2147483647;
    pointer-events: none;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.05);
  `;
  document.body.appendChild(overlay);

  const badge = document.createElement('div');
  badge.className = TAG_BADGE_CLASS;
  badge.style.cssText = `
    position: fixed;
    z-index: 2147483648;
    pointer-events: auto;
    background: #84cc16;
    color: #000;
    padding: 4px 8px;
    border-radius: 4px;
    font-size: 12px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    backdrop-filter: blur(4px);
    border: 1px solid #74b013;
    min-width: fit-content;
    white-space: nowrap;
  `;
  document.body.appendChild(badge);

  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('click', onInspectClick, { once: true });
}

function exitInspectMode(): void {
  if (!isInspectMode) return;

  isInspectMode = false;

  const overlay = document.getElementById(INSPECT_CLASS);
  if (overlay) overlay.remove();

  const badges = document.getElementsByClassName(TAG_BADGE_CLASS);
  while (badges.length > 0) badges[0].remove();

  hoveredElement = null;

  if (lockedTarget) {
    lockedTarget.removeAttribute('data-ai-clipper-target');
    lockedTarget = null;
  }
}

function onMouseMove(e: MouseEvent): void {
  const x = e.clientX + 12;
  const y = e.clientY + 12;
  const badge = document.getElementsByClassName(TAG_BADGE_CLASS)[0];
  if (badge) {
    badge.style.left = `${x}px`;
    badge.style.top = `${y}px`;
  }

  const element = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
  if (element) {
    hoveredElement = element;
    const text = element.innerText?.trim().slice(0, 40) || '';
    const words = element.innerText?.length || 0;
    badge.textContent = `${element.tagName.toLowerCase()}(${text} | ${words} words)`;
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    exitInspectMode();
    return;
  }
  if (e.key === 'ArrowDown' && hoveredElement) {
    const child = hoveredElement.firstElementChild as HTMLElement | null;
    if (child) {
      hoveredElement = child;
      const text = child.innerText?.trim().slice(0, 40) || '';
      const words = child.innerText?.length || 0;
      const badge = document.getElementsByClassName(TAG_BADGE_CLASS)[0];
      if (badge) badge.textContent = `${child.tagName.toLowerCase()}(${text} | ${words} words)`;
    }
  }
  if (e.key === 'ArrowUp' && hoveredElement) {
    const parent = hoveredElement.parentElement as HTMLElement | null;
    if (parent) {
      hoveredElement = parent;
      const text = parent.innerText?.trim().slice(0, 40) || '';
      const words = parent.innerText?.length || 0;
      const badge = document.getElementsByClassName(TAG_BADGE_CLASS)[0];
      if (badge) badge.textContent = `${parent.tagName.toLowerCase()}(${text} | ${words} words)`;
    }
  }
}

function onInspectClick(e: MouseEvent): void {
  const element = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
  if (!element) {
    exitInspectMode();
    return;
  }

  // Remove previous lock
  if (lockedTarget) {
    lockedTarget.removeAttribute('data-ai-clipper-target');
  }

  // Lock this element
  lockedTarget = element;
  lockedTarget.setAttribute('data-ai-clipper-target', 'true');

  // Exit inspect mode after locking target
  setTimeout(() => {
    exitInspectMode();
    // Auto-clip the selected container - use default settings
    browser.runtime.sendMessage({
      type: 'clip-selected',
      settings: {
        removeExternalLinks: true,
        removeAllLinks: false,
        bundleImagesAsZip: true,
        includeFrontmatter: true,
      },
    });
  }, 100);
}

chrome.runtime.onMessage.addListener(
  (_message: { type: string; settings?: any; action?: string }, _sender, sendResponse) => {
    if (_message.type === 'enter-inspect-mode') {
      enterInspectMode();
      return true;
    }
    if (_message.type === 'exit-inspect-mode') {
      exitInspectMode();
      return true;
    }
    if (_message.type === 'clip-full-page') {
      runClipAuto(_message.settings);
      return true;
    }
    if (_message.type === 'clip-selected') {
      runClipSelected(_message.settings);
      return true;
    }
    if (_message.type === 'update-settings') {
      return true;
    }
    return false;
  }
);

function processClonedDocument(
  doc: Document,
  settings: {
    removeExternalLinks: boolean;
    removeAllLinks: boolean;
    bundleImagesAsZip: boolean;
    includeFrontmatter: boolean;
  }
): {
  markdown: string;
  imagePlaceholderMap: Map<string, string>;
} {
  const container = doc.querySelector('[data-ai-clipper-target="true"]') || doc.documentElement;

  if (!container) {
    return { markdown: '', imagePlaceholderMap: new Map() };
  }

  // Resolve lazy images before Defuddle
  const imgElements = container.querySelectorAll('img, source');
  imgElements.forEach((el) => {
    const img = el as HTMLImageElement;
    const srcAttrs = ['data-src', 'data-lazy-src', 'data-original', 'srcset'];
    for (const attr of srcAttrs) {
      const value = img.getAttribute(attr);
      if (value) {
        try {
          const absUrl = new URL(value, window.location.href).href;
          img.setAttribute('src', absUrl);
          img.removeAttribute(attr);
        } catch {}
      }
    }
  });

  // Link filtering
  const links = container.querySelectorAll('a');
  for (const link of links) {
    const linkEl = link as HTMLAnchorElement;
    if (settings.removeAllLinks) {
      const text = document.createTextNode(linkEl.textContent);
      linkEl.parentNode?.replaceChild(text, linkEl);
    } else if (settings.removeExternalLinks) {
      try {
        const hrefUrl = new URL(linkEl.href, window.location.href);
        if (hrefUrl.hostname !== window.location.hostname) {
          const text = document.createTextNode(linkEl.textContent);
          linkEl.parentNode?.replaceChild(text, linkEl);
        } else {
          linkEl.href = hrefUrl.href;
        }
      } catch {}
    }
  }

  // Image bundling placeholders
  const imagePlaceholderMap = new Map<string, string>();
  if (settings.bundleImagesAsZip) {
    const allImgs = container.querySelectorAll('img');
    let idx = 1;
    allImgs.forEach((imgEl) => {
      const imageEl = imgEl as HTMLImageElement;
      const src = imageEl.getAttribute('src');
      if (src && !src.startsWith('data:') && imageEl.width > 1 && imageEl.height > 1) {
        const ext = getExtensionFromMimeType(imageEl.src) || '.jpg';
        const placeholderName = `img-${String(idx).padStart(3, '0')}${ext}`;
        imagePlaceholderMap.set(src, placeholderName);
        imageEl.src = `./images/${placeholderName}`;
        imageEl.removeAttribute('srcset');
        idx++;
      }
    });
  }

  // Sanitize HTML with DOMPurify before Defuddle processing
  const sanitizedHTML = DOMPurify.sanitize(container.innerHTML);
  container.innerHTML = sanitizedHTML;

  // Run Defuddle
  const defuddle = new Defuddle(doc, {
    url: window.location.href,
    markdown: true,
    contentSelector: '[data-ai-clipper-target="true"]',
    removeExactSelectors: true,
    removePartialSelectors: true,
    removeHiddenElements: true,
    removeSmallImages: true,
    standardize: true,
  });

  const markdown = defuddle.parse();

  // Handle frontmatter
  let resultMarkdown = markdown;
  if (settings.includeFrontmatter) {
    const title = doc.querySelector('h1')?.innerText || document.title;
    const author = '';
    const published = '';
    const domain = new URL(window.location.href).hostname;
    const sourceUrl = window.location.href;
    const wordCount = markdown.split(/\s+/).length;

    const frontmatter = `---\ntitle: "${title}"\nauthor: "${author}"\npublished: "${published}"\ndomain: "${domain}"\nsource_url: "${sourceUrl}"\nword_count: ${word_count}\n---`;
    resultMarkdown = frontmatter + '\n\n' + markdown;
  }

  return { markdown: resultMarkdown, imagePlaceholderMap };
}

function getExtensionFromMimeType(src: string): string | null {
  if (src.endsWith('.png')) return '.png';
  if (src.endsWith('.gif')) return '.gif';
  if (src.endsWith('.webp')) return '.webp';
  if (src.endsWith('.svg')) return '.svg';
  return null;
}

async function runClipAuto(settings: any): Promise<void> {
  browser.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0] || !tabs[0].id) return;

    browser.scripting.executeScript({
      target: { tabId: tabs[0].id },
      func: async () => {
        const doc = document.documentElement.cloneNode(true) as Document;

        // Resolve lazy images
        const imgElements = doc.querySelectorAll('img, source');
        imgElements.forEach((el) => {
          const img = el as HTMLImageElement;
          const srcAttrs = ['data-src', 'data-lazy-src', 'data-original', 'srcset'];
          for (const attr of srcAttrs) {
            const value = img.getAttribute(attr);
            if (value) {
              try {
                const absUrl = new URL(value, window.location.href).href;
                img.setAttribute('src', absUrl);
                img.removeAttribute(attr);
              } catch {}
            }
          }
        });

        // Link filtering
        const links = doc.querySelectorAll('a');
        for (const link of links) {
          const linkEl = link as HTMLAnchorElement;
          if (settings.removeAllLinks) {
            const text = document.createTextNode(linkEl.textContent);
            linkEl.parentNode?.replaceChild(text, linkEl);
          } else if (settings.removeExternalLinks) {
            try {
              const hrefUrl = new URL(linkEl.href, window.location.href);
              if (hrefUrl.hostname !== window.location.hostname) {
                const text = document.createTextNode(linkEl.textContent);
                linkEl.parentNode?.replaceChild(text, linkEl);
              } else {
                linkEl.href = hrefUrl.href;
              }
            } catch {}
          }
        }

        // Bundle images if enabled - fetch via background
        if (settings.bundleImagesAsZip) {
          const allImgs = doc.querySelectorAll('img');
          const imageUrls: string[] = [];
          const imageElements: HTMLImageElement[] = [];

          allImgs.forEach((imgEl) => {
            const imageEl = imgEl as HTMLImageElement;
            const src = imageEl.getAttribute('src');
            if (src && !src.startsWith('data:') && imageEl.width > 1 && imageEl.height > 1) {
              imageUrls.push(src);
              imageElements.push(imageEl);
            }
          });

          if (imageUrls.length > 0) {
            const response = await browser.runtime.sendMessage({
              type: 'fetch-images',
              urls: imageUrls,
            });

            if (response && typeof response === 'object' && !Array.isArray(response)) {
              const zipEntries: Record<string, ArrayBuffer> = {};
              for (const [key, data] of Object.entries(response)) {
                if (key.startsWith('img-')) {
                  zipEntries[key] = data;
                }
              }

              const zip = new JSZip();
              for (const [path, data] of Object.entries(zipEntries)) {
                zip.file(path, data, { binary: true });
              }

              // Replace src attributes with zip paths
              imageElements.forEach((el, i) => {
                const placeholder = `img-${String(i + 1).padStart(3, '0')}.jpg`;
                el.src = `./images/${placeholder}`;
                el.removeAttribute('srcset');
              });
            }
          }
        }

        // Run Defuddle
        const defuddle = new Defuddle(doc, {
          url: window.location.href,
          markdown: true,
          contentSelector: undefined,
          removeExactSelectors: true,
          removePartialSelectors: true,
          removeHiddenElements: true,
          removeSmallImages: true,
          standardize: true,
        });

        const markdown = defuddle.parse();

        // Handle frontmatter
        let resultMarkdown = markdown;
        if (settings.includeFrontmatter) {
          const title = doc.querySelector('h1')?.innerText || document.title;
          const author = '';
          const published = '';
          const domain = new URL(window.location.href).hostname;
          const sourceUrl = window.location.href;
          const wordCount = markdown.split(/\s+/).length;

          const frontmatter = `---\ntitle: "${title}"\nauthor: "${author}"\npublished: "${published}"\ndomain: "${domain}"\nsource_url: "${sourceUrl}"\nword_count: ${word_count}\n---`;
          resultMarkdown = frontmatter + '\n\n' + markdown;
        }

        chrome.runtime.sendMessage({
          type: 'clip-result',
          markdown: resultMarkdown,
          bundleImagesAsZip: settings.bundleImagesAsZip,
        });
      },
    });
  });
}

async function runClipSelected(settings: any): Promise<void> {
  browser.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0] || !tabs[0].id) return;

    // First, enter inspect mode and wait for user to click
    browser.runtime.sendMessage({ type: 'enter-inspect-mode' });

    // Set up a polling loop for when the user clicks and locks a target
    const checkForTarget = setInterval(() => {
      browser.scripting.executeScript(
        {
          target: { tabId: tabs[0].id },
          func: () => {
            const elements = document.querySelectorAll('[data-ai-clipper-target="true"]');
            return elements.length > 0
              ? [Array.from(elements).map((e: Element) => e.outerHTML)]
              : [];
          },
        },
        (results: any) => {
          if (results[0] && results[0][0]) {
            clearInterval(checkForTarget);
            runClipWithSelectedTarget(tabs[0].id, settings);
          }
        }
      );
    }, 200);
  });
}

function runClipWithSelectedTarget(tabId: number, settings: any): Promise<void> {
  return browser.scripting.executeScript(
    {
      target: { tabId },
      func: async () => {
        const elements = document.querySelectorAll('[data-ai-clipper-target="true"]');
        if (elements.length === 0) {
          chrome.runtime.sendMessage({ type: 'clip-error', error: 'No selected container found' });
          return;
        }

        const selectedEl = elements[0] as HTMLElement;

        // Clean up - remove the temporary attribute from the live element
        selectedEl.removeAttribute('data-ai-clipper-target');
        lockedTarget = null;

        // Clone the selected element and its children
        const container = selectedEl.cloneNode(true) as HTMLElement;

        // Resolve lazy images
        const imgElements = container.querySelectorAll('img, source');
        imgElements.forEach((el) => {
          const img = el as HTMLImageElement;
          const srcAttrs = ['data-src', 'data-lazy-src', 'data-original', 'srcset'];
          for (const attr of srcAttrs) {
            const value = img.getAttribute(attr);
            if (value) {
              try {
                const absUrl = new URL(value, window.location.href).href;
                img.setAttribute('src', absUrl);
                img.removeAttribute(attr);
              } catch {}
            }
          }
        });

        // Link filtering
        const links = container.querySelectorAll('a');
        for (const link of links) {
          const linkEl = link as HTMLAnchorElement;
          if (settings.removeAllLinks) {
            const text = document.createTextNode(linkEl.textContent);
            linkEl.parentNode?.replaceChild(text, linkEl);
          } else if (settings.removeExternalLinks) {
            try {
              const hrefUrl = new URL(linkEl.href, window.location.href);
              if (hrefUrl.hostname !== window.location.hostname) {
                const text = document.createTextNode(linkEl.textContent);
                linkEl.parentNode?.replaceChild(text, linkEl);
              } else {
                linkEl.href = hrefUrl.href;
              }
            } catch {}
          }
        }

        // Bundle images if enabled
        const imagePlaceholderMap = new Map<string, string>();
        if (settings.bundleImagesAsZip) {
          const allImgs = container.querySelectorAll('img');
          let idx = 1;
          allImgs.forEach((imgEl) => {
            const imageEl = imgEl as HTMLImageElement;
            const src = imageEl.getAttribute('src');
            if (src && !src.startsWith('data:') && imageEl.width > 1 && imageEl.height > 1) {
              const ext = getExtensionFromMimeType(imageEl.src) || '.jpg';
              const placeholderName = `img-${String(idx).padStart(3, '0')}${ext}`;
              imagePlaceholderMap.set(src || '', placeholderName);
              imageEl.src = `./images/${placeholderName}`;
              imageEl.removeAttribute('srcset');
              idx++;
            }
          });
        }

        // Run Defuddle
        const doc = document.implementation.createHTMLDocument('') as Document;
        doc.documentElement.appendChild(container);

        const defuddle = new Defuddle(doc, {
          url: window.location.href,
          markdown: true,
          contentSelector: '[data-ai-clipper-target="true"]',
          removeExactSelectors: true,
          removePartialSelectors: true,
          removeHiddenElements: true,
          removeSmallImages: true,
          standardize: true,
        });

        const markdown = defuddle.parse();

        // Handle frontmatter
        let resultMarkdown = markdown;
        if (settings.includeFrontmatter) {
          const title = doc.querySelector('h1')?.innerText || document.title;
          const author = '';
          const published = '';
          const domain = new URL(window.location.href).hostname;
          const sourceUrl = window.location.href;
          const wordCount = markdown.split(/\s+/).length;

          const frontmatter = `---\ntitle: "${title}"\nauthor: "${author}"\npublished: "${published}"\ndomain: "${domain}"\nsource_url: "${sourceUrl}"\nword_count: ${word_count}\n---`;
          resultMarkdown = frontmatter + '\n\n' + markdown;
        }

        chrome.runtime.sendMessage({
          type: 'clip-result',
          markdown: resultMarkdown,
          imagePlaceholderMap,
          bundleImagesAsZip: settings.bundleImagesAsZip,
        });
      },
    }
  );
}