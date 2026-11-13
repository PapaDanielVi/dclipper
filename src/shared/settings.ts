import type { ClipSettings } from '../types/messages';

export const SETTINGS_STORAGE_KEY = 'ai-clipper-popup-settings';

export const DEFAULT_SETTINGS: ClipSettings = {
  removeExternalLinks: true,
  removeAllLinks: false,
  bundleImagesAsZip: true,
  includeFrontmatter: true,
};

/**
 * Normalizes an untrusted settings payload into a complete ClipSettings object.
 */
export function normalizeSettings(value: unknown): ClipSettings {
  const input = (value ?? {}) as Partial<ClipSettings> & Record<string, unknown>;

  return {
    removeExternalLinks: typeof input.removeExternalLinks === 'boolean'
      ? input.removeExternalLinks
      : DEFAULT_SETTINGS.removeExternalLinks,
    removeAllLinks: typeof input.removeAllLinks === 'boolean'
      ? input.removeAllLinks
      : DEFAULT_SETTINGS.removeAllLinks,
    bundleImagesAsZip: typeof input.bundleImagesAsZip === 'boolean'
      ? input.bundleImagesAsZip
      : DEFAULT_SETTINGS.bundleImagesAsZip,
    includeFrontmatter: typeof input.includeFrontmatter === 'boolean'
      ? input.includeFrontmatter
      : DEFAULT_SETTINGS.includeFrontmatter,
  };
}
