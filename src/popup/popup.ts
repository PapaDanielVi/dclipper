import 'webextension-polyfill';
import type {
  ClipSettings,
  ActionResponse,
  ClipForNotebookLmMessage,
  ClipForNotebookLmResponse,
} from '../types/messages';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, normalizeSettings } from '../shared/settings';

const STATUS_HIDE_MS = 6000;
const COPY_CLOSE_MS = 1500;

interface FormInputs {
  removeExternalLinks: HTMLInputElement;
  removeAllLinks: HTMLInputElement;
  bundleImagesAsZip: HTMLInputElement;
  includeFrontmatter: HTMLInputElement;
}

let statusTimer: ReturnType<typeof setTimeout> | null = null;

function getInputs(): FormInputs {
  return {
    removeExternalLinks: document.getElementById('removeExternalLinks') as HTMLInputElement,
    removeAllLinks: document.getElementById('removeAllLinks') as HTMLInputElement,
    bundleImagesAsZip: document.getElementById('bundleImagesAsZip') as HTMLInputElement,
    includeFrontmatter: document.getElementById('includeFrontmatter') as HTMLInputElement,
  };
}

function setStatus(text: string, isError = false): void {
  const element = document.getElementById('popupStatus');
  if (!element) return;

  element.textContent = text;
  element.hidden = !text;
  element.classList.toggle('is-error', isError);

  if (statusTimer) clearTimeout(statusTimer);
  if (text) {
    statusTimer = setTimeout(() => {
      element.hidden = true;
    }, STATUS_HIDE_MS);
  }
}

function readForm(inputs: FormInputs): ClipSettings {
  return {
    removeExternalLinks: inputs.removeExternalLinks.checked,
    removeAllLinks: inputs.removeAllLinks.checked,
    bundleImagesAsZip: inputs.bundleImagesAsZip.checked,
    includeFrontmatter: inputs.includeFrontmatter.checked,
  };
}

function renderSettings(inputs: FormInputs, settings: ClipSettings): void {
  inputs.removeExternalLinks.checked = settings.removeExternalLinks;
  inputs.removeAllLinks.checked = settings.removeAllLinks;
  inputs.bundleImagesAsZip.checked = settings.bundleImagesAsZip;
  inputs.includeFrontmatter.checked = settings.includeFrontmatter;
}

async function loadSettings(): Promise<ClipSettings> {
  try {
    const stored = await browser.storage.local.get(SETTINGS_STORAGE_KEY) as Record<string, unknown>;
    return normalizeSettings(stored?.[SETTINGS_STORAGE_KEY]);
  } catch (error) {
    console.warn('[AI Clipper] Could not load settings:', error);
    return { ...DEFAULT_SETTINGS };
  }
}

async function saveSettings(settings: ClipSettings): Promise<void> {
  try {
    await browser.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
  } catch (error) {
    console.warn('[AI Clipper] Could not save settings:', error);
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

async function sendAction(
  button: HTMLButtonElement,
  message: { type: 'enter-inspect-mode' | 'clip-full-page'; settings: ClipSettings },
  pendingLabel: string,
): Promise<void> {
  button.disabled = true;
  setStatus(pendingLabel);

  try {
    const response = await browser.runtime.sendMessage(message) as ActionResponse | undefined;

    if (response && response.ok === false) {
      throw new Error(response.error ?? 'The page did not respond.');
    }

    window.close();
  } catch (error) {
    setStatus(errorMessage(error), true);
    button.disabled = false;
  }
}

/**
 * Writes text to the clipboard, falling back to a hidden textarea because the
 * async clipboard API can reject when the popup lost focus mid-request.
 */
async function writeClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch (error) {
    console.warn('[AI Clipper] Clipboard API failed, trying execCommand:', error);
  }

  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);

  const copied = document.execCommand('copy');
  area.remove();

  if (!copied) throw new Error('Could not write to the clipboard.');
}

async function sendNotebookLmAction(
  button: HTMLButtonElement,
  settings: ClipSettings,
): Promise<void> {
  button.disabled = true;
  setStatus('Preparing Markdown for NotebookLM...');

  try {
    const message: ClipForNotebookLmMessage = { type: 'clip-for-notebook-lm', settings };
    const response = await browser.runtime.sendMessage(message) as ClipForNotebookLmResponse | undefined;

    if (!response || response.ok === false) {
      throw new Error(response?.error ?? 'The page did not respond.');
    }

    if (!response.markdown) {
      throw new Error('The page did not return any content.');
    }

    await writeClipboard(response.markdown);
    setStatus('Copied. Paste it into NotebookLM as a new source.');
    setTimeout(() => window.close(), COPY_CLOSE_MS);
  } catch (error) {
    setStatus(errorMessage(error), true);
    button.disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  void (async () => {
    const inputs = getInputs();
    renderSettings(inputs, await loadSettings());

    Object.values(inputs).forEach((input) => {
      input.addEventListener('change', () => {
        void saveSettings(readForm(inputs));
      });
    });

    const inspectBtn = document.getElementById('inspectBtn') as HTMLButtonElement;
    const clipBtn = document.getElementById('clipBtn') as HTMLButtonElement;
    const notebookLmBtn = document.getElementById('notebookLmBtn') as HTMLButtonElement;

    inspectBtn.addEventListener('click', () => {
      void sendAction(
        inspectBtn,
        { type: 'enter-inspect-mode', settings: readForm(inputs) },
        'Opening picker...',
      );
    });

    clipBtn.addEventListener('click', () => {
      void sendAction(
        clipBtn,
        { type: 'clip-full-page', settings: readForm(inputs) },
        'Clipping page...',
      );
    });

    notebookLmBtn.addEventListener('click', () => {
      void sendNotebookLmAction(notebookLmBtn, readForm(inputs));
    });
  })();
});
