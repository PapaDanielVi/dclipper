import 'webextension-polyfill';
import Defuddle, { createMarkdownContent } from 'defuddle/full';
import DOMPurify from 'dompurify';
import JSZip from 'jszip';
import type { ClipSettings, FetchImagesMessage, ImagesFetchedResponse } from '../types/messages';
import { normalizeSettings } from '../shared/settings';
import { extensionForMime } from '../shared/images';
import { convertHtmlToEnhancedMarkdown, normalizeTechnicalContent } from './technical';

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

const DATA_IMAGE_RE = /^data:(image\/[a-z0-9.+-]+)(;base64)?,([\s\S]+)$/i;
const MARKDOWN_IMAGE_RE = /!\[([^\]]*)\]\(\s*(<[^>]+>|[^)\s]+)((?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?)\s*\)/g;
const HTML_IMAGE_RE = /<img\b[^>]*>/gi;
const HTML_SRC_RE = /\bsrc\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i;

const EMBED_SELECTOR = 'iframe, frame, embed, object';
const ACTIVE_CONTENT_SELECTOR = 'script, style, noscript, template, base, link[rel="stylesheet"]';
const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

const DANGEROUS_PAIRED_TAGS = 'script|style|iframe|frame|frameset|object|embed|applet|form|noscript|template|svg|math';
const DANGEROUS_TAG_NAMES = `${DANGEROUS_PAIRED_TAGS}|link|meta|base|input|button|select|textarea`;
const DANGEROUS_PAIRED_RE = new RegExp(`<(${DANGEROUS_PAIRED_TAGS})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi');
const DANGEROUS_TAG_RE = new RegExp(`<\\/?(?:${DANGEROUS_TAG_NAMES})\\b[^>]*>`, 'gi');
const EVENT_HANDLER_ATTR_RE = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const UNSAFE_HTML_URL_RE = /(\b(?:href|src|xlink:href)\s*=\s*["']?)\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"'\s>]*/gi;
const UNSAFE_LINK_TARGET_RE = /(\]\(\s*<?\s*)(?:javascript|vbscript|data)\s*:[^)\s]*/gi;
const FENCED_CODE_RE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm;
const INLINE_CODE_RE = /(`+)[^\n]*?\1/g;

const EMPTY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>';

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

interface LocalImageFile {
  path: string;
  bytes: Uint8Array;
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
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      let weight = 0;

      if (descriptor) {
        const width = /^(\d+)w$/i.exec(descriptor);
        const density = /^(\d+(?:\.\d+)?)x$/i.exec(descriptor);
        if (width) weight = Number(width[1]);
        else if (density) weight = Number(density[1]) * 1000;
      }

      return { url, weight };
    })
    .filter((candidate) => Boolean(candidate.url));

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.weight - b.weight);
  return absolutizeUrl(candidates[candidates.length - 1].url);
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

    const srcsetValue = LAZY_SRCSET_ATTRS
      .map((attr) => img.getAttribute(attr))
      .find((value) => Boolean(value));

    if (srcsetValue) {
      const best = pickFromSrcset(srcsetValue);
      if (best) img.setAttribute('src', best);
    }

    for (const attr of LAZY_SRCSET_ATTRS) img.removeAttribute(attr);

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

/**
 * Removes elements that could execute or pull in more content. The clone is
 * detached, but the Markdown fallback path serializes body HTML, so anything
 * active is dropped before conversion.
 */
function stripActiveContent(root: ParentNode): void {
  root.querySelectorAll(ACTIVE_CONTENT_SELECTOR).forEach((node) => node.remove());
}

function embedMentionUrl(node: Element): string | null {
  const raw = node.getAttribute('src') ?? node.getAttribute('data');
  if (!raw) return null;

  const absolute = absolutizeUrl(raw);
  return absolute && /^https?:/i.test(absolute) ? absolute : null;
}

/**
 * Replaces iframes and other embeds with a plain text mention of their source.
 * Inline markup (srcdoc) and non-HTTP sources are never carried into the
 * Markdown, which keeps the output free of active embedded content.
 */
function replaceEmbedsWithMentions(root: ParentNode): void {
  root.querySelectorAll(EMBED_SELECTOR).forEach((node) => {
    const url = embedMentionUrl(node);
    const doc = node.ownerDocument;
    const mention = doc.createElement('p');

    mention.append(doc.createTextNode(url ? 'Embedded content: ' : 'Embedded content removed.'));

    if (url) {
      const link = doc.createElement('a');
      link.setAttribute('href', url);
      link.textContent = url;
      mention.append(link);
    }

    node.replaceWith(mention);
  });
}

/**
 * Always-on safety pass: links with executable schemes are unwrapped and inline
 * event handlers are removed, regardless of the link settings.
 */
function neutralizeUnsafeLinks(root: ParentNode): void {
  root.querySelectorAll('a').forEach((node) => {
    const link = node as HTMLAnchorElement;
    const href = link.getAttribute('href');
    if (!href) return;

    const absolute = absolutizeUrl(href);
    if (!absolute) {
      unwrap(link);
      return;
    }

    try {
      if (!SAFE_LINK_PROTOCOLS.has(new URL(absolute).protocol)) unwrap(link);
    } catch {
      unwrap(link);
    }
  });

  root.querySelectorAll('img').forEach((node) => {
    const src = (node as HTMLImageElement).getAttribute('src');
    if (!src) return;

    const absolute = absolutizeUrl(src);
    if (!absolute) return;

    try {
      const protocol = new URL(absolute).protocol;
      if (protocol === 'javascript:' || protocol === 'vbscript:') node.remove();
    } catch {
      node.remove();
    }
  });

  root.querySelectorAll('*').forEach((node) => {
    for (const attribute of Array.from(node.attributes)) {
      if (/^on/i.test(attribute.name)) node.removeAttribute(attribute.name);
    }
  });
}

/**
 * Strips raw HTML that could execute or load active content, while leaving
 * fenced code blocks and inline code untouched.
 */
function sanitizeText(text: string): string {
  return text
    .replace(DANGEROUS_PAIRED_RE, '')
    .replace(DANGEROUS_TAG_RE, '')
    .replace(EVENT_HANDLER_ATTR_RE, '')
    .replace(UNSAFE_HTML_URL_RE, '$1')
    .replace(UNSAFE_LINK_TARGET_RE, '$1');
}

function sanitizeProse(text: string): string {
  let result = '';
  let lastIndex = 0;
  INLINE_CODE_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = INLINE_CODE_RE.exec(text)) !== null) {
    result += sanitizeText(text.slice(lastIndex, match.index));
    result += match[0];
    lastIndex = match.index + match[0].length;
  }

  result += sanitizeText(text.slice(lastIndex));
  return result;
}

function sanitizeMarkdown(markdown: string): string {
  let result = '';
  let lastIndex = 0;
  FENCED_CODE_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = FENCED_CODE_RE.exec(markdown)) !== null) {
    result += sanitizeProse(markdown.slice(lastIndex, match.index));
    result += match[0];
    lastIndex = match.index + match[0].length;
  }

  result += sanitizeProse(markdown.slice(lastIndex));
  return result;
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

    if (response?.type === 'images-fetched') {
      const paths = response.paths ?? {};
      logMissingImages(urls, paths);

      if (!response.data || Object.keys(paths).length === 0) return { zipData: null, paths };

      const zipData = fromBase64(response.data);
      return { zipData, paths };
    }
  } catch (error) {
    console.warn('[AI Clipper] Image download failed, keeping remote URLs:', error);
  }

  return { zipData: null, paths: {} };
}

function logMissingImages(urls: string[], paths: Record<string, string>): void {
  const missing = urls.filter((url) => !paths[url]);
  if (missing.length === 0) return;

  console.warn(`[AI Clipper] Could not download ${missing.length} image(s):`, missing);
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

/**
 * Drops `<picture>` wrappers so only the resolved `<img>` reaches Markdown and
 * no `<source srcset>` with remote URLs survives.
 */
function unwrapPictures(root: ParentNode): void {
  root.querySelectorAll('picture').forEach((picture) => {
    const img = picture.querySelector('img');
    if (img) {
      picture.replaceWith(img);
      return;
    }
    picture.remove();
  });
}

function decodeDataImage(value: string): { bytes: Uint8Array; extension: string } | null {
  const match = DATA_IMAGE_RE.exec(value);
  if (!match) return null;

  try {
    const isBase64 = Boolean(match[2]);
    const payload = match[3];
    const bytes = isBase64
      ? fromBase64(payload.replace(/\s/g, ''))
      : new TextEncoder().encode(decodeURIComponent(payload));

    return { bytes, extension: extensionForMime(match[1]) ?? '.img' };
  } catch {
    return null;
  }
}

async function decodeBlobImage(value: string): Promise<{ bytes: Uint8Array; extension: string } | null> {
  if (!/^blob:/i.test(value)) return null;

  try {
    const response = await fetch(value);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const mime = response.headers.get('content-type') ?? '';
    return { bytes, extension: extensionForMime(mime) ?? '.img' };
  } catch {
    return null;
  }
}

/**
 * Moves inline `data:` and `blob:` images into the ZIP as real files so the
 * Markdown only ever references the local images folder.
 */
async function extractLocalImages(root: ParentNode): Promise<LocalImageFile[]> {
  const files: LocalImageFile[] = [];
  const seen = new Map<string, string>();
  const images = Array.from(root.querySelectorAll('img'));

  for (const node of images) {
    const img = node as HTMLImageElement;
    const src = img.getAttribute('src');
    if (!src) continue;

    const existing = seen.get(src);
    if (existing) {
      img.setAttribute('src', `${BUNDLE_URL_PREFIX}${existing}`);
      img.removeAttribute('srcset');
      continue;
    }

    const decoded = decodeDataImage(src) ?? await decodeBlobImage(src);
    if (!decoded) continue;

    const path = `images/embedded-${String(files.length + 1).padStart(3, '0')}${decoded.extension}`;
    files.push({ path, bytes: decoded.bytes });
    seen.set(src, path);
    img.setAttribute('src', `${BUNDLE_URL_PREFIX}${path}`);
    img.removeAttribute('srcset');
  }

  return files;
}

/**
 * Normalizes a URL so it can be matched against the bundle map.
 */
function bundledPathFor(url: string, paths: Record<string, string>): string | undefined {
  if (!url) return undefined;
  if (url.startsWith(BUNDLE_URL_PREFIX)) return url.slice(BUNDLE_URL_PREFIX.length);

  const absolute = absolutizeUrl(url);
  return absolute ? paths[absolute] : undefined;
}

function isRemoteImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || /^data:/i.test(trimmed)) return false;
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed);
}

/**
 * Rewrites every image reference in the Markdown to a relative path inside the
 * bundle. Images that could not be downloaded are removed instead of leaving an
 * external URL that the rendered document would request.
 */
function localizeImageUrls(markdown: string, paths: Record<string, string>): { markdown: string; removedImages: number } {
  let removedImages = 0;
  let result = markdown.split(BUNDLE_URL_PREFIX).join(BUNDLE_URL_REPLACEMENT);

  result = result.replace(MARKDOWN_IMAGE_RE, (match, alt: string, rawUrl: string, title: string | undefined) => {
    const url = rawUrl.trim().replace(/^<(.*)>$/, '$1');
    const bundled = bundledPathFor(url, paths);
    if (bundled) return `![${alt}](${BUNDLE_URL_REPLACEMENT}${bundled}${title ?? ''})`;
    if (!isRemoteImageUrl(url)) return match;

    removedImages += 1;
    return '';
  });

  result = result.replace(HTML_IMAGE_RE, (tag) => {
    const srcMatch = HTML_SRC_RE.exec(tag);
    if (!srcMatch) return tag;

    const url = (srcMatch[2] ?? srcMatch[3] ?? srcMatch[4] ?? '').trim();
    const bundled = bundledPathFor(url, paths);
    if (bundled) return tag.replace(url, `${BUNDLE_URL_REPLACEMENT}${bundled}`);
    if (!isRemoteImageUrl(url)) return tag;

    removedImages += 1;
    return '';
  });

  return { markdown: result, removedImages };
}

function runDefuddle(doc: Document, isSelectedElement = false): { markdown: string; metadata: ClipMetadata } {
  const url = window.location.href;
  const selectedRoot = isSelectedElement ? doc.body?.firstElementChild : null;
  if (selectedRoot) {
    selectedRoot.setAttribute('data-ai-clipper-root', 'true');
  }

  const defuddle = new Defuddle(doc, {
    url,
    markdown: false,
    removeExactSelectors: !isSelectedElement,
    removePartialSelectors: !isSelectedElement,
    removeHiddenElements: true,
    removeLowScoring: !isSelectedElement,
    removeContentPatterns: !isSelectedElement,
    removeSmallImages: true,
    standardize: true,
    ...(selectedRoot ? { contentSelector: '[data-ai-clipper-root="true"]' } : {}),
  });

  const result = defuddle.parse();
  const html = (result.content || doc.body?.innerHTML || '').trim();
  const markdown = html
    ? convertHtmlToEnhancedMarkdown(html, url, createMarkdownContent).trim()
    : '';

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

function stripRemoteSvgUrls(markup: string): string {
  return markup
    .replace(/\s(?:xlink:href|href)\s*=\s*("[^"]*"|'[^']*')/gi, (match, value: string) => {
      const url = value.slice(1, -1).trim();
      return /^(?:https?:)?\/\//i.test(url) ? '' : match;
    })
    .replace(/url\(\s*(["']?)([^)"']*)\1\s*\)/gi, (match, _quote: string, url: string) => {
      return /^(?:https?:)?\/\//i.test(url.trim()) ? 'url()' : match;
    });
}

/**
 * SVG is active content: opening a bundled file directly can execute scripts.
 * Every SVG is parsed and sanitized before it goes into the archive, and any
 * remote reference is stripped so the file cannot phone home either.
 */
function sanitizeSvg(source: string): string {
  try {
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
    if (parsed.querySelector('parsererror')) return EMPTY_SVG;

    const clean = DOMPurify.sanitize(parsed.documentElement.outerHTML, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['script', 'foreignObject'],
    });

    return stripRemoteSvgUrls(clean) || EMPTY_SVG;
  } catch {
    return EMPTY_SVG;
  }
}

async function sanitizeSvgEntries(zip: JSZip): Promise<void> {
  const entries = Object.keys(zip.files).filter((name) => /\.svg$/i.test(name) && !zip.files[name].dir);

  for (const name of entries) {
    const file = zip.file(name);
    if (!file) continue;

    zip.file(name, sanitizeSvg(await file.async('string')));
  }
}

async function saveClip(
  markdown: string,
  metadata: ClipMetadata,
  settings: ClipSettings,
  zipData: Uint8Array | null,
  localFiles: LocalImageFile[],
): Promise<string> {
  const slug = slugify(metadata.title);
  const body = markdown.endsWith('\n') ? markdown : `${markdown}\n`;
  const payload = settings.includeFrontmatter
    ? `${buildFrontmatter(metadata)}\n\n${body}`
    : body;

  const hasBundle = settings.bundleImagesAsZip && (zipData !== null || localFiles.length > 0);

  if (hasBundle) {
    const zip = zipData ? await JSZip.loadAsync(zipData) : new JSZip();
    for (const file of localFiles) {
      zip.file(file.path, file.bytes);
    }
    await sanitizeSvgEntries(zip);
    zip.file(`${slug}.md`, payload);

    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    const fileName = `${slug}.zip`;
    downloadBlob(blob, fileName);
    return fileName;
  }

  const fileName = `${slug}.md`;
  downloadBlob(new Blob([payload], { type: 'text/markdown;charset=utf-8' }), fileName);
  return fileName;
}

function cloneForClipping(source: HTMLElement): HTMLElement {
  const root = source.cloneNode(true) as HTMLElement;
  removeClipperNodes(root);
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

interface PreparedClip {
  bundle: ImageBundle;
  localFiles: LocalImageFile[];
}

/**
 * Resolves lazy images, applies the link policy, and pulls every referenced
 * image into the bundle before Markdown conversion.
 */
async function prepareForConversion(root: HTMLElement, settings: ClipSettings): Promise<PreparedClip> {
  resolveLazyImages(root);
  unwrapPictures(root);
  stripActiveContent(root);
  replaceEmbedsWithMentions(root);
  neutralizeUnsafeLinks(root);
  applyLinkPolicy(root, settings);
  normalizeTechnicalContent(root);

  if (!settings.bundleImagesAsZip) {
    return { bundle: { zipData: null, paths: {} }, localFiles: [] };
  }

  const imageUrls = collectImageUrls(root);
  const bundle = await fetchImages(imageUrls);
  const localFiles = await extractLocalImages(root);

  rewriteImageSources(root, bundle.paths);

  return { bundle, localFiles };
}

async function convertPrepared(
  doc: Document,
  settings: ClipSettings,
  prepared: PreparedClip,
  emptyMessage: string,
  isSelectedElement = false,
): Promise<void> {
  const { markdown, metadata } = runDefuddle(doc, isSelectedElement);

  if (!markdown) {
    throw new Error(emptyMessage);
  }

  const sanitized = sanitizeMarkdown(markdown);
  let finalMarkdown = sanitized;
  let removedImages = 0;

  if (settings.bundleImagesAsZip) {
    const localized = localizeImageUrls(sanitized, prepared.bundle.paths);
    finalMarkdown = localized.markdown;
    removedImages = localized.removedImages;
  }

  const fileName = await saveClip(
    finalMarkdown,
    metadata,
    settings,
    prepared.bundle.zipData,
    prepared.localFiles,
  );

  const skipped = removedImages > 0
    ? ` (${removedImages} image${removedImages === 1 ? '' : 's'} skipped)`
    : '';
  showStatus(`Saved ${fileName}${skipped}`);
}

async function clipElement(target: HTMLElement, settings: ClipSettings): Promise<void> {
  try {
    showStatus('Building Markdown...');

    const root = cloneForClipping(target);
    const doc = createDocumentFrom(root);
    const prepared = await prepareForConversion(doc.body, settings);

    await convertPrepared(doc, settings, prepared, 'The selected element has no readable content.', true);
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
    const prepared = await prepareForConversion(doc.documentElement, settings);

    await convertPrepared(doc, settings, prepared, 'No readable content found on this page.');
  } catch (error) {
    console.error('[AI Clipper] Full page clip failed:', error);
    showStatus(`Clip failed: ${errorMessage(error)}`, true);
  }
}

/**
 * Builds the Markdown for NotebookLM's "Copied text" source. NotebookLM only
 * accepts text, so the image bundle is skipped and remote image URLs stay in
 * the Markdown instead of being downloaded into a ZIP.
 */
async function buildNotebookLmText(settings: ClipSettings): Promise<string> {
  const textSettings: ClipSettings = { ...settings, bundleImagesAsZip: false };
  const doc = createPageDocument();
  await prepareForConversion(doc.documentElement, textSettings);

  const { markdown, metadata } = runDefuddle(doc);

  if (!markdown) {
    throw new Error('No readable content found on this page.');
  }

  const sanitized = sanitizeMarkdown(markdown);
  const body = sanitized.endsWith('\n') ? sanitized : `${sanitized}\n`;

  return textSettings.includeFrontmatter
    ? `${buildFrontmatter(metadata)}\n\n${body}`
    : body;
}

async function clipForNotebookLm(settings: ClipSettings): Promise<string> {
  try {
    showStatus('Building text for NotebookLM...');
    const markdown = await buildNotebookLmText(settings);
    showStatus('Text ready. Paste it into NotebookLM.');
    return markdown;
  } catch (error) {
    console.error('[AI Clipper] NotebookLM clip failed:', error);
    showStatus(`Clip failed: ${errorMessage(error)}`, true);
    throw error;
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

        case 'clip-for-notebook-lm':
          void (async () => {
            try {
              const markdown = await clipForNotebookLm(normalizeSettings(message.settings));
              sendResponse({ ok: true, markdown });
            } catch (error) {
              sendResponse({ ok: false, error: errorMessage(error) });
            }
          })();
          return true;

        default:
          return false;
      }
    },
  );
}
