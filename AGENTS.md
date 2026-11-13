# AGENTS.md - AI Markdown Clipper Extension

## Project Overview

Chrome Extension (Manifest V3) that clips web content as clean Markdown with embedded images, powered by Defuddle, DOMPurify, and JSZip.

## Architecture

```
src/
├── manifest.json           # Extension manifest (MV3)
├── background/background.ts   # Service worker - handles image fetching & ZIP creation
├── content/content.ts         # Content script - element inspection, clipping, Defuddle processing
├── popup/
│   ├── popup.html           # Popup UI
│   ├── popup.ts             # Popup logic - settings, button handlers
│   └── popup.css            # Popup styles
├── content/inspector.css    # Element picker overlay styles
└── types/
    ├── messages.ts          # Shared type definitions
    └── global.d.ts          # Global type declarations (browser API)
```

## Key Technologies

- **Defuddle** - Content extraction & Markdown conversion
- **DOMPurify** - HTML sanitization before processing
- **JSZip** - Image bundling as ZIP archive
- **webextension-polyfill** - Cross-browser `browser.*` API support (required for Chrome)
- **esbuild** - Bundling (no TypeScript compilation step)

## Build Commands

```bash
make build          # Full clean build to dist/
make clean          # Remove dist/
```

## Critical Implementation Details

### 1. WebExtension Polyfill (MUST import first)

Every entry point **must** import the polyfill before any `browser.*` usage:

```typescript
import 'webextension-polyfill';
// ... other imports
```

This provides `browser.runtime`, `browser.tabs`, `browser.storage`, `browser.scripting` in Chrome.

### 2. Message Passing Patterns

**Popup → Background/Content:**
```typescript
browser.runtime.sendMessage({ type: 'clip-full-page', settings })
```

**Content → Background (async):**
```typescript
const response = await browser.runtime.sendMessage({ type: 'fetch-images', urls });
if (response?.type === 'images-fetched' && response.data) { ... }
```

**Background listener:**
```typescript
browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'fetch-images') {
    // async work...
    Promise.all(...).then(async () => {
      sendResponse({ type: 'images-fetched', data: await zip.generateAsync({ type: 'arraybuffer' }) });
    });
    return true; // keep channel open
  }
});
```

### 3. executeScript with args

Pass settings via `args` to avoid closure issues:

```typescript
const results = await browser.scripting.executeScript({
  target: { tabId },
  func: (settings: Settings) => { /* ... */ },
  args: [settings],
});
const data = results[0]?.result;
```

### 4. Defuddle Usage

Always request separate Markdown output:

```typescript
const defuddle = new Defuddle(doc, {
  url: window.location.href,
  markdown: true,
  separateMarkdown: true,  // REQUIRED for contentMarkdown
  // ... other options
});
const result = defuddle.parse();
const markdown = result.contentMarkdown || result.content || '';
```

### 5. JSZip in Background

Use `generateAsync` (returns Promise):

```typescript
const zipData = await zip.generateAsync({ type: 'arraybuffer' });
sendResponse({ type: 'images-fetched', data: zipData });
```

### 6. TypeScript Configuration

- `tsconfig.json` uses `"moduleResolution": "bundler"` for esbuild compatibility
- Global types in `src/types/global.d.ts` declare `browser` namespace
- No `tsc` emit - esbuild handles transpilation

## Common Issues & Fixes

| Issue | Cause | Fix |
|-------|-------|-----|
| `browser is undefined` | Missing polyfill import | Add `import 'webextension-polyfill'` at top of entry point |
| `sendResponse not working` | Didn't return `true` from listener | Return `true` to keep message channel open |
| `executeScript func can't access outer vars` | Isolated world | Use `args: [settings]` parameter |
| `Defuddle returns object, not string` | Missing `separateMarkdown: true` | Add option, access `result.contentMarkdown` |
| `zip.generateAsync not awaited` | Returns Promise | `await zip.generateAsync(...)` |

## Testing the Extension

1. Run `make build`
2. Open `chrome://extensions/`
3. Enable "Developer mode"
4. Click "Load unpacked" → select `dist/` folder
5. Click extension icon → test "Clip Full Page" or "Select Content Box"

## File Naming Conventions

- Entry points: `background.ts`, `content.ts`, `popup.ts`
- Styles: `*.css` (copied as-is, not bundled)
- Types: `types/*.ts` (shared interfaces)

## Extension Permissions (manifest.json)

- `activeTab` - Access current tab on user action
- `storage` - Persist user settings
- `scripting` - Inject content scripts programmatically
- `host_permissions: ["<all_urls>"]` - Fetch images from any origin for ZIP bundling