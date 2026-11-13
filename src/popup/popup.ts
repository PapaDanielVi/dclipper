import 'webextension-polyfill';
import { PopupSettings } from '../types/messages';

const popupSettingsStorageKey = 'ai-clipper-popup-settings';
const INSPECT_MODE_CLASS = 'ai-clipper-inspect-overlay';
const TAG_BADGE_CLASS = 'ai-clipper-tag-badge';

let inspectTimeout: ReturnType<typeof setTimeout> | null = null;

function loadSettings(): Promise<PopupSettings> {
  return browser.storage.local.get(popupSettingsStorageKey).then((result: { removeExternalLinks?: boolean; removeAllLinks?: boolean; bundleImagesAsZip?: boolean; includeFrontmatter?: boolean }) => {
    const defaults: PopupSettings = {
      removeExternalLinks: true,
      removeAllLinks: false,
      bundleImagesAsZip: true,
      includeFrontmatter: true,
    };
    return {
      removeExternalLinks: result.removeExternalLinks ?? defaults.removeExternalLinks,
      removeAllLinks: result.removeAllLinks ?? defaults.removeAllLinks,
      bundleImagesAsZip: result.bundleImagesAsZip ?? defaults.bundleImagesAsZip,
      includeFrontmatter: result.includeFrontmatter ?? defaults.includeFrontmatter,
    };
  });
}

function saveSettings(settings: PopupSettings): void {
  browser.storage.local.set({ [popupSettingsStorageKey]: settings });
}

function renderSettings(settings: PopupSettings): void {
  (document.getElementById('removeExternalLinks') as HTMLInputElement).checked = settings.removeExternalLinks;
  (document.getElementById('removeAllLinks') as HTMLInputElement).checked = settings.removeAllLinks;
  (document.getElementById('bundleImagesAsZip') as HTMLInputElement).checked = settings.bundleImagesAsZip;
  (document.getElementById('includeFrontmatter') as HTMLInputElement).checked = settings.includeFrontmatter;
}

function exitInspectMode(): void {
  if (inspectTimeout) {
    clearTimeout(inspectTimeout);
    inspectTimeout = null;
  }
  const overlay = document.getElementById(INSPECT_MODE_CLASS);
  if (overlay) overlay.remove();
  const badges = document.getElementsByClassName(TAG_BADGE_CLASS);
  while (badges.length > 0) badges[0].remove();
}

function enterInspectMode(): void {
  exitInspectMode();

  const overlay = document.createElement('div');
  overlay.id = INSPECT_MODE_CLASS;
  overlay.style.cssText = `
    position: fixed;
    z-index: 2147483647;
    pointer-events: none;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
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

  let hoveredElement: HTMLElement | null = null;

  const updateBadge = (element: HTMLElement) => {
    const text = element.innerText?.trim().slice(0, 40) || '';
    const words = element.innerText?.length || 0;
    badge.textContent = `${element.tagName.toLowerCase()}(${text} | ${words} words)`;
  };

  document.addEventListener('mousemove', (e) => {
    const x = e.clientX + 12;
    const y = e.clientY + 12;
    badge.style.left = `${x}px`;
    badge.style.top = `${y}px`;

    const element = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    if (element) {
      hoveredElement = element;
      updateBadge(element);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      exitInspectMode();
      return;
    }
    if (e.key === 'ArrowDown' && hoveredElement) {
      const parent = hoveredElement.parentElement as HTMLElement | null;
      if (parent) {
        hoveredElement = parent;
        updateBadge(parent);
      }
    }
    if (e.key === 'ArrowUp' && hoveredElement) {
      const parent = hoveredElement.parentElement as HTMLElement | null;
      if (parent) {
        hoveredElement = parent;
        updateBadge(parent);
      }
    }
  });

  inspectTimeout = setTimeout(() => {
    // Auto-exit after 5 minutes of inactivity
    exitInspectMode();
  }, 300000);
}

browser.runtime.onMessage.addListener((message: { type: string; settings?: any }, _sender: any, _sendResponse: (response?: any) => void) => {
  if (message.type === 'enter-inspect-mode') {
    enterInspectMode();
    return true;
  }
  if (message.type === 'exit-inspect-mode') {
    exitInspectMode();
    return true;
  }
  if (message.type === 'update-settings') {
    saveSettings(message.settings);
    renderSettings(message.settings);
    return true;
  }
  return false;
});

document.addEventListener('DOMContentLoaded', async () => {
  console.log('[Popup] DOMContentLoaded - popup loaded');
  const settings = await loadSettings();
  renderSettings(settings);

  const removeExternalLinksInput = document.getElementById('removeExternalLinks') as HTMLInputElement;
  const removeAllLinksInput = document.getElementById('removeAllLinks') as HTMLInputElement;
  const bundleImagesAsZipInput = document.getElementById('bundleImagesAsZip') as HTMLInputElement;
  const includeFrontmatterInput = document.getElementById('includeFrontmatter') as HTMLInputElement;

  removeExternalLinksInput.addEventListener('change', () => {
    saveSettings({
      removeExternalLinks: removeExternalLinksInput.checked,
      removeAllLinks: removeAllLinksInput.checked,
      bundleImagesAsZip: bundleImagesAsZipInput.checked,
      includeFrontmatter: includeFrontmatterInput.checked,
    });
  });

  removeAllLinksInput.addEventListener('change', () => {
    saveSettings({
      removeExternalLinks: removeExternalLinksInput.checked,
      removeAllLinks: removeAllLinksInput.checked,
      bundleImagesAsZip: bundleImagesAsZipInput.checked,
      includeFrontmatter: includeFrontmatterInput.checked,
    });
  });

  bundleImagesAsZipInput.addEventListener('change', () => {
    saveSettings({
      removeExternalLinks: removeExternalLinksInput.checked,
      removeAllLinks: removeAllLinksInput.checked,
      bundleImagesAsZip: bundleImagesAsZipInput.checked,
      includeFrontmatter: includeFrontmatterInput.checked,
    });
  });

  includeFrontmatterInput.addEventListener('change', () => {
    saveSettings({
      removeExternalLinks: removeExternalLinksInput.checked,
      removeAllLinks: removeAllLinksInput.checked,
      bundleImagesAsZip: bundleImagesAsZipInput.checked,
      includeFrontmatter: includeFrontmatterInput.checked,
    });
  });

  const inspectBtn = document.getElementById('inspectBtn') as HTMLButtonElement;
  const clipBtn = document.getElementById('clipBtn') as HTMLButtonElement;

  inspectBtn.addEventListener('click', () => {
    console.log('[Popup] Inspect button clicked');
    browser.runtime.sendMessage({ type: 'enter-inspect-mode' })
      .then(() => console.log('[Popup] enter-inspect-mode sent'))
      .catch((error: Error) => console.error('[Popup] Inspect mode error:', error.message));
    window.close();
  });

  clipBtn.addEventListener('click', async () => {
    console.log('[Popup] Clip button clicked');
    const currentSettings = await loadSettings();
    console.log('[Popup] Sending clip-full-page with settings:', currentSettings);
    browser.runtime.sendMessage({ type: 'clip-full-page', settings: currentSettings })
      .then(() => console.log('[Popup] clip-full-page sent'))
      .catch((error: Error) => console.error('[Popup] Clip error:', error.message));
    window.close();
  });
});