import 'webextension-polyfill';
import type { ClipSettings, ActionResponse } from '../types/messages';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, normalizeSettings } from '../shared/settings';

const STATUS_HIDE_MS = 6000;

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
  })();
});
