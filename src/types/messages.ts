export interface ClipOptions {
  removeExternalLinks: boolean;
  removeAllLinks: boolean;
  bundleImagesAsZip: boolean;
  includeFrontmatter: boolean;
}

export interface ClipResult {
  markdown: string;
  images: Array<{ path: string; mimeType: string; url: string }>;
}

export interface PopupSettings {
  removeExternalLinks: boolean;
  removeAllLinks: boolean;
  bundleImagesAsZip: boolean;
  includeFrontmatter: boolean;
}