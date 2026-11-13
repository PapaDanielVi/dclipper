import 'webextension-polyfill';
import Defuddle, { createMarkdownContent } from 'defuddle/full';
import JSZip from 'jszip';
import type { ClipSettings, FetchImagesMessage, ImagesFetchedResponse } from '../types/messages';
import { normalizeSettings } from '../shared/settings';

const OVERLAY_ID = 'ai-clipper-inspect-overlay';
const HIGHLIGHT_ID = 'ai-clipper-highlight-box';
const BADGE_ID = 'ai-clipper-tag-badge';
const STATUS_ID = 'ai-clipper-status-bar';

const OVERLAY_CLASS = 'ai-clipper-inspect-overlay';
const HIGHLIGHT_CLASS = 'ai-clipper-selected-overlay';
const BADGE_CLASS = 'ai-clipper-tag-badge';
const STATUS_CLASS = 'ai-clipper-status-bar';

const LAZY_SRC_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-zoom-src', 'data-actualsrc'];
const LAZY_SRCSET_ATTRS = ['data-srcset', 'srcset'];

const STATUS_TIMEOUT_MS = 6000;
const DOWNLOAD_REVOKE_MS = 30000;

/**
 * Placeholder origin for bundled images. Defuddle resolves relative image
 * sources against the page URL while converting to Markdown, so bundled images
 * carry this marker and the Markdown step rewrites it back to a relative path.
 */
const BUNDLE_URL_PREFIX = 'https://ai-clipper.invalid/';
const BUNDLE_URL_REPLACEMENT = './';

interface InspectState {
  hovered: HTMLElement | null;
  settings: ClipSettings;
  cleanup: () => void;
}

interface ClipMetadata {
  title: string;
  author: string;
  published: string;
  domain: string;
  wordCount: number;
}

interface ImageBundle {
  zipData: Uint8Array | null;
  paths: Record<string, string>;
}

let inspectState: InspectState | null = null;
let statusTimer: ReturnType<typeof setTimeout> | null = null;

function createUiElement(id: string, className: string): HTMLElement {
  const element = document.createElement('div');
  element.id = id;
  element.className = className;
  return element;
}

function rootContainer(): HTMLElement {
  return document.body ?? document.documentElement;
}

function isClipperNode(node: Element | null): boolean {
  if (!node) return false;
  return node.closest(`#${OVERLAY_ID}, #${HIGHLIGHT_ID}, #${BADGE_ID}, #${STATUS_ID}`) !== null;
}

function removeClipperNodes(root: ParentNode): void {
  const selector = `#${OVERLAY_ID}, #${HIGHLIGHT_ID}, #${BADGE_ID}, #${STATUS_ID}`;
  root.querySelectorAll(selector).forEach((node) => node.remove());
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function showStatus(text: string, isError = false): void {
  let bar = document.getElementById(STATUS_ID);
  if (!bar) {
    bar = createUiElement(STATUS_ID, STATUS_CLASS);
    rootContainer().appendChild(bar);
  }

  bar.textContent = text;
  bar.classList.toggle('is-error', isError);

  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    hideStatus();
  }, STATUS_TIMEOUT_MS);
}

function hideStatus(): void {
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  document.getElementById(STATUS_ID)?.remove();
}

function describeElement(element: HTMLElement): string {
  const tag = element.tagName.toLowerCase();
  const text = (element.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const words = countWords(element.innerText ?? '');
  const suffix = text ? ` · ${text}` : '';
  return `${tag} · ${words} word${words === 1 ? '' : 's'}${suffix}`;
}

function placeHighlight(highlight: HTMLElement, element: HTMLElement): void {
  const rect = element.getBoundingClientRect();
  highlight.style.top = `${rect.top}px`;
  highlight.style.left = `${rect.left}px`;
  highlight.style.width = `${rect.width}px`;
  highlight.style.height = `${rect.height}px`;
  highlight.style.display = 'block';
}

function enterInspectMode(settings: ClipSettings): void {
  exitInspectMode();

  const overlay = createUiElement(OVERLAY_ID, OVERLAY_CLASS);
  const highlight = createUiElement(HIGHLIGHT_ID, HIGHLIGHT_CLASS);
  const badge = createUiElement(BADGE_ID, BADGE_CLASS);

  highlight.style.display = 'none';
  rootContainer().append(overlay, highlight, badge);

  const state: InspectState = {
    hovered: null,
    settings,
    cleanup: () => {},
  };
  inspectState = state;

  let keyboardTarget: HTMLElement | null = null;

  const select = (element: HTMLElement | null): void => {
    if (!element || isClipperNode(element) || element === document.documentElement) return;
    state.hovered = element;
    placeHighlight(highlight, element);
    badge.textContent = describeElement(element);
  };

  const onMouseMove = (event: MouseEvent): void => {
    badge.style.left = `${event.clientX + 14}px`;
    badge.style.top = `${event.clientY + 14}px`;

    keyboardTarget = null;

    const element = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
    select(element);
  };

  const onScroll = (): void => {
    if (state.hovered && state.hovered.isConnected) {
      placeHighlight(highlight, state.hovered);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      exitInspectMode();
      showStatus('Selection cancelled.');
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (!state.hovered) return;

    event.preventDefault();
    event.stopPropagation();

    const next = event.key === 'ArrowDown'
      ? (state.hovered.firstElementChild as HTMLElement | null)
      : (state.hovered.parentElement as HTMLElement | null);

    keyboardTarget = next;
    select(next);
  };

  const swallow = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
  };

  const onClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();

    const pointTarget = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
    const target = keyboardTarget ?? pointTarget ?? state.hovered;

    if (!target || isClipperNode(target)) {
      showStatus('Nothing to select here.', true);
      return;
    }

    const selectedSettings = state.settings;
    exitInspectMode();
    void clipElement(target, selectedSettings);
  };

  state.cleanup = () => {
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('scroll', onScroll, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('mousedown', swallow, true);
    document.removeEventListener('pointerdown', swallow, true);
    document.removeEventListener('click', onClick, true);

    overlay.remove();
    highlight.remove();
    badge.remove();
    document.getElementById(OVERLAY_ID)?.remove();
    document.getElementById(HIGHLIGHT_ID)?.remove();
    document.getElementById(BADGE_ID)?.remove();
  };

  document.addEventListener('mousemove', onMouseMove, true);
  document.addEventListener('scroll', onScroll, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('mousedown', swallow, true);
  document.addEventListener('pointerdown', swallow, true);
  document.addEventListener('click', onClick, true);

  showStatus('Click an element to clip it. Esc to cancel.');
}

function exitInspectMode(): void {
  const state = inspectState;
  inspectState = null;

  if (state) state.cleanup();

  document.getElementById(OVERLAY_ID)?.remove();
  document.getElementById(HIGHLIGHT_ID)?.remove();
  document.getElementById(BADGE_ID)?.remove();
}

function absolutizeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value, document.baseURI).href;
  } catch {
    return null;
  }
}

function pickFromSrcset(value: string): string | null {
  const candidates = value
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);

  const best = candidates[candidates.length - 1];
  return best ? absolutizeUrl(best) : null;
}

function resolveLazyImages(root: ParentNode): void {
  root.querySelectorAll('img').forEach((node) => {
    const img = node as HTMLImageElement;
    const current = img.getAttribute('src');
    const placeholder = !current || current.startsWith('data:');

    if (placeholder) {
      for (const attr of LAZY_SRC_ATTRS) {
        const candidate = absolutizeUrl(img.getAttribute(attr));
        if (candidate) {
          img.setAttribute('src', candidate);
          break;
        }
      }
    } else {
      const absolute = absolutizeUrl(current);
      if (absolute) img.setAttribute('src', absolute);
    }

    for (const attr of LAZY_SRCSET_ATTRS) {
      const value = img.getAttribute(attr);
      if (!value) continue;
      const best = pickFromSrcset(value);
      if (best && !img.getAttribute('src')) img.setAttribute('src', best);
      img.removeAttribute(attr);
    }

    if (!img.getAttribute('src') && img.parentElement?.tagName === 'PICTURE') {
      const source = img.parentElement.querySelector('source');
      const best = source ? pickFromSrcset(source.getAttribute('srcset') ?? '') : null;
      if (best) img.setAttribute('src', best);
    }

    for (const attr of LAZY_SRC_ATTRS) img.removeAttribute(attr);
  });

  root.querySelectorAll('source').forEach((node) => {
    const source = node as HTMLSourceElement;
    for (const attr of LAZY_SRC_ATTRS) {
      const candidate = absolutizeUrl(source.getAttribute(attr));
      if (candidate) source.setAttribute('srcset', candidate);
      source.removeAttribute(attr);
    }
    const value = source.getAttribute('srcset');
    if (!value) return;
    const absolute = absolutizeUrl(value.split(/\s+/)[0] ?? null);
    if (absolute) source.setAttribute('srcset', absolute);
  });
}

function unwrap(element: Element): void {
  const parent = element.parentNode;
  if (!parent) return;
  const text = element.ownerDocument.createTextNode(element.textContent ?? '');
  parent.replaceChild(text, element);
}

function applyLinkPolicy(root: ParentNode, settings: ClipSettings): void {
  if (!settings.removeExternalLinks && !settings.removeAllLinks) return;

  root.querySelectorAll('a').forEach((node) => {
    const link = node as HTMLAnchorElement;

    if (settings.removeAllLinks) {
      unwrap(link);
      return;
    }

    const href = link.getAttribute('href');
    const absolute = absolutizeUrl(href);

    if (!absolute) {
      unwrap(link);
      return;
    }

    try {
      if (new URL(absolute).hostname !== window.location.hostname) {
        unwrap(link);
        return;
      }
    } catch {
      unwrap(link);
      return;
    }

    link.setAttribute('href', absolute);
  });
}

function collectImageUrls(root: ParentNode): string[] {
  const urls = new Set<string>();

  root.querySelectorAll('img').forEach((node) => {
    const img = node as HTMLImageElement;
    const src = img.getAttribute('src');
    if (!src || src.startsWith('data:') || src.startsWith('blob:')) return;

    const width = img.getAttribute('width');
    const height = img.getAttribute('height');
    if (width === '0' || width === '1' || height === '0' || height === '1') return;

    const absolute = absolutizeUrl(src);
    if (absolute && /^https?:/i.test(absolute)) urls.add(absolute);
  });

  return Array.from(urls);
}

async function fetchImages(urls: string[]): Promise<ImageBundle> {
  if (urls.length === 0) return { zipData: null, paths: {} };

  showStatus(`Downloading ${urls.length} image${urls.length === 1 ? '' : 's'}...`);

  try {
    const message: FetchImagesMessage = { type: 'fetch-images', urls };
    const response = await browser.runtime.sendMessage(message) as ImagesFetchedResponse | undefined;

    if (response?.type === 'images-fetched' && response.data) {
      const paths = response.paths ?? {};
      if (Object.keys(paths).length === 0) return { zipData: null, paths };

      const zipData = fromBase64(response.data);
      return { zipData, paths };
    }
  } catch (error) {
    console.warn('[AI Clipper] Image download failed, keeping remote URLs:', error);
  }

  return { zipData: null, paths: {} };
}

function rewriteImageSources(root: ParentNode, paths: Record<string, string>): void {
  if (Object.keys(paths).length === 0) return;

  root.querySelectorAll('img').forEach((node) => {
    const img = node as HTMLImageElement;
    const absolute = absolutizeUrl(img.getAttribute('src'));
    const localPath = absolute ? paths[absolute] : undefined;
    if (!localPath) return;

    img.setAttribute('src', `${BUNDLE_URL_PREFIX}${localPath}`);
    img.removeAttribute('srcset');
  });
}

function runDefuddle(doc: Document): { markdown: string; metadata: ClipMetadata } {
  const url = window.location.href;

  const defuddle = new Defuddle(doc, {
    url,
    markdown: true,
    removeExactSelectors: true,
    removePartialSelectors: true,
    removeHiddenElements: true,
    removeSmallImages: true,
    standardize: true,
  });

  const result = defuddle.parse();
  // With markdown enabled Defuddle puts the converted Markdown in `content`.
  let markdown = (result.contentMarkdown ?? result.content ?? '').trim();

  if (markdown.includes(BUNDLE_URL_PREFIX)) {
    markdown = markdown.split(BUNDLE_URL_PREFIX).join(BUNDLE_URL_REPLACEMENT);
  }

  if (!markdown) {
    const html = doc.body?.innerHTML ?? '';
    markdown = createMarkdownContent(html, url).trim();
  }

  const metadata: ClipMetadata = {
    title: result.title || doc.title || 'Untitled',
    author: result.author || '',
    published: result.published || '',
    domain: result.domain || window.location.hostname,
    wordCount: result.wordCount || countWords(markdown),
  };

  return { markdown, metadata };
}

function yamlString(value: string): string {
  return JSON.stringify(value ?? '');
}

function buildFrontmatter(metadata: ClipMetadata): string {
  return [
    '---',
    `title: ${yamlString(metadata.title)}`,
    `author: ${yamlString(metadata.author)}`,
    `published: ${yamlString(metadata.published)}`,
    `domain: ${yamlString(metadata.domain)}`,
    `source_url: ${yamlString(window.location.href)}`,
    `word_count: ${metadata.wordCount}`,
    '---',
  ].join('\n');
}

function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

  return slug || 'clip';
}

function downloadBlob(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.style.display = 'none';
  rootContainer().appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), DOWNLOAD_REVOKE_MS);
}

async function saveClip(
  markdown: string,
  metadata: ClipMetadata,
  settings: ClipSettings,
  zipData: Uint8Array | null,
): Promise<void> {
  const slug = slugify(metadata.title);
  const body = markdown.endsWith('\n') ? markdown : `${markdown}\n`;
  const payload = settings.includeFrontmatter
    ? `${buildFrontmatter(metadata)}\n\n${body}`
    : body;

  if (settings.bundleImagesAsZip && zipData) {
    const zip = await JSZip.loadAsync(zipData);
    zip.file(`${slug}.md`, payload);
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    downloadBlob(blob, `${slug}.zip`);
    showStatus(`Saved ${slug}.zip`);
    return;
  }

  downloadBlob(new Blob([payload], { type: 'text/markdown;charset=utf-8' }), `${slug}.md`);
  showStatus(`Saved ${slug}.md`);
}

function cloneForClipping(source: HTMLElement, settings: ClipSettings): HTMLElement {
  const root = source.cloneNode(true) as HTMLElement;
  removeClipperNodes(root);
  resolveLazyImages(root);
  applyLinkPolicy(root, settings);
  return root;
}

function createDocumentFrom(root: HTMLElement): Document {
  const doc = document.implementation.createHTMLDocument(document.title || 'Clip');
  copyPageMetadata(doc);
  doc.body.appendChild(root);
  return doc;
}

/**
 * Copies the page's meta tags so frontmatter still gets author and date
 * information when only a fragment of the page is clipped.
 */
function copyPageMetadata(doc: Document): void {
  document.head?.querySelectorAll('meta, link[rel="canonical"]').forEach((node) => {
    doc.head.appendChild(node.cloneNode(true));
  });
}

async function clipElement(target: HTMLElement, settings: ClipSettings): Promise<void> {
  try {
    showStatus('Building Markdown...');

    const root = cloneForClipping(target, settings);
    const imageUrls = collectImageUrls(root);
    const bundle = settings.bundleImagesAsZip
      ? await fetchImages(imageUrls)
      : { zipData: null, paths: {} };

    rewriteImageSources(root, bundle.paths);

    const doc = createDocumentFrom(root);
    const { markdown, metadata } = runDefuddle(doc);

    if (!markdown) {
      throw new Error('The selected element has no readable content.');
    }

    await saveClip(markdown, metadata, settings, bundle.zipData);
  } catch (error) {
    console.error('[AI Clipper] Selected clip failed:', error);
    showStatus(`Clip failed: ${errorMessage(error)}`, true);
  }
}

function createPageDocument(): Document {
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  removeClipperNodes(clone);

  const doc = document.implementation.createHTMLDocument(document.title || 'Clip');
  const adopted = doc.adoptNode(clone);
  doc.replaceChild(adopted, doc.documentElement);
  return doc;
}

async function clipFullPage(settings: ClipSettings): Promise<void> {
  try {
    showStatus('Clipping full page...');

    const doc = createPageDocument();
    const root = doc.documentElement;

    resolveLazyImages(root);
    applyLinkPolicy(root, settings);

    const imageUrls = collectImageUrls(root);
    const bundle = settings.bundleImagesAsZip
      ? await fetchImages(imageUrls)
      : { zipData: null, paths: {} };

    rewriteImageSources(root, bundle.paths);

    const { markdown, metadata } = runDefuddle(doc);

    if (!markdown) {
      throw new Error('No readable content found on this page.');
    }

    await saveClip(markdown, metadata, settings, bundle.zipData);
  } catch (error) {
    console.error('[AI Clipper] Full page clip failed:', error);
    showStatus(`Clip failed: ${errorMessage(error)}`, true);
  }
}

interface IncomingMessage {
  type?: string;
  settings?: unknown;
}

const INSTALL_FLAG = '__aiClipperContentInstalled';
const contentGlobal = globalThis as unknown as Record<string, unknown>;

// The background worker may inject this script again if the declared content
// script did not answer, so only register the listener once per page.
if (!contentGlobal[INSTALL_FLAG]) {
  contentGlobal[INSTALL_FLAG] = true;

  browser.runtime.onMessage.addListener(
    (message: IncomingMessage, _sender: unknown, sendResponse: (response?: unknown) => void) => {
      switch (message?.type) {
        case 'enter-inspect-mode':
          enterInspectMode(normalizeSettings(message.settings));
          sendResponse({ ok: true });
          return false;

        case 'exit-inspect-mode':
          exitInspectMode();
          hideStatus();
          sendResponse({ ok: true });
          return false;

        case 'clip-full-page':
          void clipFullPage(normalizeSettings(message.settings));
          sendResponse({ ok: true });
          return false;

        default:
          return false;
      }
    },
  );
}
