export interface ClipSettings {
  removeExternalLinks: boolean;
  removeAllLinks: boolean;
  bundleImagesAsZip: boolean;
  includeFrontmatter: boolean;
}

export interface ClipResult {
  markdown: string;
  images: Array<{ path: string; mimeType: string; url: string }>;
}

export type PopupSettings = ClipSettings;

export interface FetchImagesMessage {
  type: 'fetch-images';
  urls: string[];
}

export interface ImagesFetchedResponse {
  type: 'images-fetched';
  /** Base64 encoded ZIP archive with the downloaded images. */
  data?: string;
  paths?: Record<string, string>;
}

export interface ActionResponse {
  ok: boolean;
  error?: string;
}

export interface ClipForNotebookLmMessage {
  type: 'clip-for-notebook-lm';
  settings?: Partial<ClipSettings>;
}

export interface ClipForNotebookLmResponse {
  ok: boolean;
  markdown?: string;
  error?: string;
}

export type ForwardedMessage =
  | { type: 'enter-inspect-mode'; settings?: Partial<ClipSettings> }
  | { type: 'exit-inspect-mode' }
  | { type: 'clip-full-page'; settings?: Partial<ClipSettings> }
  | ClipForNotebookLmMessage;
