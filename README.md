# DClipper

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/manifest-v3-brightgreen.svg)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Local only](https://img.shields.io/badge/privacy-no%20tracking-success.svg)](#privacy)

Chrome extension that turns a whole page, or a single element on it, into clean Markdown with the
images downloaded next to the document. Built for pasting webpages into LLMs, note apps, or a
static site.

Extraction runs through [Defuddle](https://github.com/kepano/defuddle), the converter behind
Obsidian Web Clipper. Images are fetched by the extension, verified by magic bytes, and rewritten
to relative paths. Nothing is sent to a server.

<p align="center">
  <img src="screenshots/popup.png" alt="DClipper popup showing clip actions and output settings" width="340" />
</p>

## Features

- **Two clip modes.** Auto-detect the main article, or pick exactly one element with a hover
  picker (arrow keys move the target, `Esc` cancels, click clips).
- **NotebookLM handoff.** One click copies the page as Markdown to the clipboard, ready to paste
  into NotebookLM (Gemini Notebook) as a new text source.
- **Readable Markdown.** Defuddle strips nav, ads, sharing bars and cookie banners, then converts
  the content to Markdown instead of dumping raw HTML.
- **Images travel with the file.** Bundled mode produces a `.zip` holding the Markdown and an
  `images/` folder (`img-001.webp`, `img-002.png`, ...). Every reference is rewritten to
  `./images/...`, so the Markdown stays portable and has no remote URLs.
- **Lazy images resolved.** `data-src`, `data-srcset`, `srcset` and `<picture>` are unwrapped and
  the largest candidate wins.
- **Frontmatter on demand.** Title, author, published date, domain, `source_url` and word count as
  YAML.
- **Link cleanup.** Strip links that leave the current site, or remove anchors entirely and keep
  the text.
- **System theme.** The popup follows light and dark mode.
- **Sanitized by default.** Clipped pages are untrusted input. Scripts, styles, embeds, event
  handlers and non-HTTP link schemes are removed before conversion, and every bundled SVG goes
  through a DOMPurify SVG profile.

## Install

The extension is not on the Chrome Web Store yet, so build it from source.

```bash
git clone https://github.com/PapaDanielVi/dclipper.git
cd dclipper
npm install
make build
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the
generated `dist/` folder. Reload the extension from that page after every rebuild.

Works in any Chromium browser with Manifest V3 support (Chrome 88+, Edge, Brave, Arc, and
friends).

## Usage

Click the toolbar icon and pick one of the three actions.

| Action                  | What it does                                                                                     | Output          |
| ----------------------- | ------------------------------------------------------------------------------------------------ | --------------- |
| **Select content**      | Starts the picker. The element under the cursor gets highlighted with a badge. Click to clip it. | `.md` or `.zip` |
| **Clip full page**      | Runs Defuddle on the document and keeps the main article.                                        | `.md` or `.zip` |
| **Copy for NotebookLM** | Runs the same extraction and copies the Markdown to the clipboard.                               | Clipboard       |

A `.zip` is produced when **Bundle images** is on and at least one image could be downloaded.
Otherwise you get a plain `.md` file. The file is named after the page title, slugified
(`getting-started-with-rust.md`).

**Copy for NotebookLM** skips the image bundle because NotebookLM only accepts text. Image
references stay in the Markdown as remote URLs, and the clipboard holds the same Markdown that a
plain `.md` download would contain. Paste it into NotebookLM with **Add source → Copied text**.

While the picker is active, the badge follows the cursor and shows the hovered tag, its word
count, and a snippet of its text. `↓` steps into the highlighted element's first child, `↑` steps
out to its parent, and `Esc` cancels.

### Settings

Settings persist in `chrome.storage` under the `ai-clipper-popup-settings` key.

| Setting              | Default | Effect                                                                    |
| -------------------- | ------- | ------------------------------------------------------------------------- |
| Strip external links | On      | Keeps only links that stay on the current site                            |
| Remove all links     | Off     | Drops `<a>` tags, keeps the text                                          |
| Bundle images        | On      | Downloads images into a ZIP and rewrites references                       |
| Add frontmatter      | On      | Prepends title, author, published date, domain, source URL and word count |

## Example output

```markdown
---
title: "The Garbage Collector Handbook"
author: "Jane Doe"
published: "2026-03-14"
domain: "example.com"
source_url: "https://example.com/blog/gc-handbook"
word_count: 1840
---

## Chapter 1

A short intro with a bundled screenshot.

![Heap layout](./images/img-001.webp)
```

## How it works

```
popup
  |
  v
background service worker  --message-->  content script
  ^                                          |
  |                                          +--> Defuddle extraction
  |                                          +--> sanitize untrusted HTML
  +---- fetch-images ------------------------+--> rewrite image paths
                                             |
                                             v
                                     .md or .zip download
```

The popup sends `enter-inspect-mode`, `clip-full-page` or `clip-for-notebook-lm` to the background
worker, which forwards it to the active tab. If the content script does not answer, the worker
injects it and retries. The download actions acknowledge immediately and do the work
asynchronously, because the popup closes as soon as the message lands. The copy action waits for
the Markdown response so the popup itself can write the clipboard.

For images, the content script posts `fetch-images` to the worker. The worker downloads with six
concurrent requests and a 15 second timeout, accepts a response only when its magic bytes match a
known image format (or the Content-Type is an allowlisted image type), and derives the saved
extension from the bytes rather than the URL. A `.jpg` URL serving an HTML error page is dropped
instead of being written to disk.

`dist/` is generated. Do not edit it by hand.

## Limitations

- At most 120 images, 8 MB per image, 20 MB total. Anything beyond that is skipped and the status
  bar reports how many.
- `blob:` and `data:` images are extracted inline, remote SVG is sanitized, and anything that
  fails inspection is dropped rather than linked back to the network.
- Pages rendered entirely client side, inside a cross-origin iframe, or behind a paywall clip only
  what the DOM actually contains.
- No cloud sync, no history, no account. Deliberate.

## Privacy

The extension has no analytics, no backend, and no telemetry. Page content never leaves the
browser. The only network traffic is the image downloads you implicitly asked for when bundling
images, plus whatever the page itself loads.

Permissions are limited to `activeTab`, `storage`, `scripting` and `clipboardWrite`, with
`<all_urls>` host access so images can be fetched from any origin. Files are saved through a Blob
anchor, so the `downloads` permission is not requested.

## Development

```bash
make build       # clean build into dist/
make clean       # remove dist/
npx tsc --noEmit # type check
```

Project layout:

```
src/
├── background/background.ts  # image download, ZIP assembly, message routing
├── content/content.ts        # picker, extraction, conversion, download
├── content/inspector.css     # picker overlay, highlight, badge, status bar
├── popup/                    # popup UI and settings persistence
├── shared/                   # settings defaults, image sniffing
└── types/                    # message and global types
```

esbuild bundles the entry points and transpiles TypeScript. `tsc` is only used for type checking.
[AGENTS.md](AGENTS.md) documents the message flow and the safety rules in more depth.

## Contributing

Issues and pull requests are welcome. Keep the safety pipeline intact: clipped pages are untrusted,
and any new code path that touches HTML, SVG or URLs needs to preserve the sanitization described
in AGENTS.md. Run `make build` and `npx tsc --noEmit` before opening a PR.

## License

[MIT](LICENSE) © PapaDanielVi
