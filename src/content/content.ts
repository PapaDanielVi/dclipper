import 'webextension-polyfill';
import Defuddle from 'defuddle/full';
import JSZip from 'jszip';

const INSPECT_CLASS = 'ai-clipper-inspect-overlay';
const TAG_BADGE_CLASS = 'ai-clipper-tag-badge';

let hoveredElement: HTMLElement | null = null;
let lockedTarget: HTMLElement | null = null;
let isInspectMode = false;

function enterInspectMode(): void {
  if (isInspectMode) return;

  exitInspectMode();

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
  const badge = document.getElementsByClassName(TAG_BADGE_CLASS)[0] as HTMLElement | undefined;
  if (badge) {
    badge.style.left = `${x}px`;
    badge.style.top = `${y}px`;
  }

  const element = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
  if (element) {
    hoveredElement = element;
    const text = element.innerText?.trim().slice(0, 40) || '';
    const words = element.innerText?.length || 0;
    if (badge) badge.textContent = `${element.tagName.toLowerCase()}(${text} | ${words} words)`;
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
      const badge = document.getElementsByClassName(TAG_BADGE_CLASS)[0] as HTMLElement | undefined;
      if (badge) badge.textContent = `${child.tagName.toLowerCase()}(${text} | ${words} words)`;
    }
  }
  if (e.key === 'ArrowUp' && hoveredElement) {
    const parent = hoveredElement.parentElement as HTMLElement | null;
    if (parent) {
      hoveredElement = parent;
      const text = parent.innerText?.trim().slice(0, 40) || '';
      const words = parent.innerText?.length || 0;
      const badge = document.getElementsByClassName(TAG_BADGE_CLASS)[0] as HTMLElement | undefined;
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

browser.runtime.onMessage.addListener(
  (message: { type: string; settings?: any; action?: string }, _sender: any, _sendResponse: (response?: any) => void) => {
    console.log('[Content] Received message:', message.type);
    if (message.type === 'enter-inspect-mode') {
      enterInspectMode();
      return true;
    }
    if (message.type === 'exit-inspect-mode') {
      exitInspectMode();
      return true;
    }
    if (message.type === 'clip-full-page') {
      runClipAuto(message.settings);
      return true;
    }
    if (message.type === 'clip-selected') {
      runClipSelected(message.settings);
      return true;
    }
    if (message.type === 'update-settings') {
      return true;
    }
    return false;
  }
);

async function runClipAuto(settings: any): Promise<void> {
  console.log('[Content] runClipAuto started');
  // Content script runs in the page - work directly with document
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

  // Collect image URLs for background fetching
  const allImgs = doc.querySelectorAll('img');
  const imageUrls: string[] = [];
  allImgs.forEach((imgEl) => {
    const imageEl = imgEl as HTMLImageElement;
    const src = imageEl.getAttribute('src');
    if (src && !src.startsWith('data:') && imageEl.width > 1 && imageEl.height > 1) {
      imageUrls.push(src);
    }
  });

  // Fetch images via background if needed
  let zipData: ArrayBuffer | null = null;
  if (settings.bundleImagesAsZip && imageUrls.length > 0) {
    console.log('[Content] Fetching images via background:', imageUrls.length);
    const response = await browser.runtime.sendMessage({
      type: 'fetch-images',
      urls: imageUrls,
    });

    if (response && response.type === 'images-fetched' && response.data) {
      zipData = response.data;
    }
  }

  // Parse the cloned document and run Defuddle
  const parser = new DOMParser();
  const clonedDoc = parser.parseFromString(doc.documentElement.outerHTML, 'text/html');

  // Replace image srcs with zip paths if we have zip data
  if (zipData) {
    const zip = new JSZip();
    await zip.loadAsync(zipData);
    const imageFiles = Object.keys(zip.files).filter((f) => f.startsWith('img-')).sort();
    const imgs = clonedDoc.querySelectorAll('img');
    let imgIdx = 0;
    imgs.forEach((imgEl) => {
      const src = imgEl.getAttribute('src');
      if (src && !src.startsWith('data:') && imgEl.width > 1 && imgEl.height > 1 && imgIdx < imageFiles.length) {
        imgEl.src = `./images/${imageFiles[imgIdx]}`;
        imgEl.removeAttribute('srcset');
        imgIdx++;
      }
    });
  }

  const defuddle = new Defuddle(clonedDoc, {
    url: window.location.href,
    markdown: true,
    separateMarkdown: true,
    contentSelector: undefined,
    removeExactSelectors: true,
    removePartialSelectors: true,
    removeHiddenElements: true,
    removeSmallImages: true,
    standardize: true,
  });

  const result = defuddle.parse();
  const markdown = result.contentMarkdown || result.content || '';

  // Handle frontmatter
  let resultMarkdown = markdown;
  if (settings.includeFrontmatter) {
    const title = clonedDoc.querySelector('h1')?.innerText || document.title;
    const author = '';
    const published = '';
    const domain = new URL(window.location.href).hostname;
    const sourceUrl = window.location.href;
    const wordCount = markdown.split(/\s+/).length;

    const frontmatter = `---\ntitle: "${title}"\nauthor: "${author}"\npublished: "${published}"\ndomain: "${domain}"\nsource_url: "${sourceUrl}"\nword_count: ${wordCount}\n---`;
    resultMarkdown = frontmatter + '\n\n' + markdown;
  }

  console.log('[Content] Sending clip-result');
  browser.runtime.sendMessage({
    type: 'clip-result',
    markdown: resultMarkdown,
    bundleImagesAsZip: settings.bundleImagesAsZip,
  });
}

async function runClipSelected(settings: any): Promise<void> {
  console.log('[Content] runClipSelected started');
  // First, enter inspect mode and wait for user to click
  await browser.runtime.sendMessage({ type: 'enter-inspect-mode' });

  // Set up a polling loop for when the user clicks and locks a target
  const checkForTarget = setInterval(async () => {
    const elements = document.querySelectorAll('[data-ai-clipper-target="true"]');
    if (elements.length > 0) {
      clearInterval(checkForTarget);
      await runClipWithSelectedTarget(settings);
    }
  }, 200);
}

async function runClipWithSelectedTarget(settings: any): Promise<void> {
  console.log('[Content] runClipWithSelectedTarget started');
  const elements = document.querySelectorAll('[data-ai-clipper-target="true"]');
  if (elements.length === 0) {
    browser.runtime.sendMessage({ type: 'clip-error', error: 'No selected container found' });
    return;
  }

  const selectedEl = elements[0] as HTMLElement;

  // Clean up - remove the temporary attribute from the live element
  selectedEl.removeAttribute('data-ai-clipper-target');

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

  // Collect image URLs for background fetching
  const allImgs = container.querySelectorAll('img');
  const imageUrls: string[] = [];
  allImgs.forEach((imgEl) => {
    const imageEl = imgEl as HTMLImageElement;
    const src = imageEl.getAttribute('src');
    if (src && !src.startsWith('data:') && imageEl.width > 1 && imageEl.height > 1) {
      imageUrls.push(src);
    }
  });

  // Fetch images via background if needed
  let zipData: ArrayBuffer | null = null;
  if (settings.bundleImagesAsZip && imageUrls.length > 0) {
    console.log('[Content] Fetching images via background:', imageUrls.length);
    const response = await browser.runtime.sendMessage({
      type: 'fetch-images',
      urls: imageUrls,
    });

    if (response && response.type === 'images-fetched' && response.data) {
      zipData = response.data;
    }
  }

  // Parse the cloned container and run Defuddle
  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(container.outerHTML, 'text/html');
  const containerEl = containerDoc.documentElement;

  // Replace image srcs with zip paths if we have zip data
  if (zipData) {
    const zip = new JSZip();
    await zip.loadAsync(zipData);
    const imageFiles = Object.keys(zip.files).filter((f) => f.startsWith('img-')).sort();
    const imgs = containerEl.querySelectorAll('img');
    let imgIdx = 0;
    imgs.forEach((imgEl) => {
      const src = imgEl.getAttribute('src');
      if (src && !src.startsWith('data:') && imgEl.width > 1 && imgEl.height > 1 && imgIdx < imageFiles.length) {
        imgEl.src = `./images/${imageFiles[imgIdx]}`;
        imgEl.removeAttribute('srcset');
        imgIdx++;
      }
    });
  }

  // Create a document with the container as content
  const doc = document.implementation.createHTMLDocument('');
  doc.documentElement.appendChild(containerEl.cloneNode(true));

  const defuddle = new Defuddle(doc, {
    url: window.location.href,
    markdown: true,
    separateMarkdown: true,
    contentSelector: undefined,
    removeExactSelectors: true,
    removePartialSelectors: true,
    removeHiddenElements: true,
    removeSmallImages: true,
    standardize: true,
  });

  const defuddleResult = defuddle.parse();
  const markdown = defuddleResult.contentMarkdown || defuddleResult.content || '';

  // Handle frontmatter
  let resultMarkdown = markdown;
  if (settings.includeFrontmatter) {
    const title = doc.querySelector('h1')?.innerText || document.title;
    const author = '';
    const published = '';
    const domain = new URL(window.location.href).hostname;
    const sourceUrl = window.location.href;
    const wordCount = markdown.split(/\s+/).length;

    const frontmatter = `---\ntitle: "${title}"\nauthor: "${author}"\npublished: "${published}"\ndomain: "${domain}"\nsource_url: "${sourceUrl}"\nword_count: ${wordCount}\n---`;
    resultMarkdown = frontmatter + '\n\n' + markdown;
  }

  console.log('[Content] Sending clip-result');
  browser.runtime.sendMessage({
    type: 'clip-result',
    markdown: resultMarkdown,
    bundleImagesAsZip: settings.bundleImagesAsZip,
  });
}