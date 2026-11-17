const CODE_CONTAINER_SELECTORS = [
  '.cm-editor',
  '.cm-content',
  '.CodeMirror',
  '.monaco-editor',
  '.ace_editor',
  'div[role="code"]',
  'div.w3-code',
  'div.sourceCode',
  'div.prism-code',
  'div.shiki',
  'div.astro-code',
  'div.expressive-code',
  'div[class*="prismjs"]',
  'div.syntaxhighlighter',
  'div.highlight',
  'div.highlight-source',
  'div.wp-block-syntaxhighlighter-code',
  'div.wp-block-code',
  'div.code-block',
  'div.codeblock',
  'div.code-snippet',
  'div.code-container',
  'div.code-wrapper',
  'div.code-example',
  'div.code-box',
  'div.code',
  'div.terminal',
  'div.console',
  'div[data-code]',
  'div[data-code-block]',
  'div[data-lang]',
  'div[data-language]',
  'div[class*="language-"]',
  'div[class*="lang-"]',
].join(', ');

const EXPLICIT_LINE_SELECTOR = '.line, [data-line], .ec-line, .cm-line, .view-line, .ace_line';
const ANY_LINE_SELECTOR = `${EXPLICIT_LINE_SELECTOR}, div[class*="line"], span[class*="line"]`;
const GUTTER_SELECTOR = [
  'span.lnt',
  'span.lineno',
  '.react-syntax-highlighter-line-number',
  '.rouge-gutter',
  '.hljs-ln-numbers',
  '.cm-gutters',
  '.line-numbers-rows',
  '.margin-view-overlays',
  '.ace_gutter',
  '.gutter',
  '.line-number',
].join(', ');

const UI_CHROME_SELECTOR = 'button, style, script, .hover-info, .hover-container, [class*="codeblock-button"], [class*="copy-button"], [class*="copy-btn"]';
const TOOLBAR_SELECTOR = '[class*="header"], [class*="toolbar"], [class*="titlebar"], [class*="title-bar"]';
const DISALLOWED_CODE_DESCENDANTS = 'h1, h2, h3, h4, h5, h6, article, main, section, nav, form, figure, video, audio, iframe';

const LANGUAGE_PATTERNS = [
  /^language-([a-z0-9_+-]+)$/i,
  /^lang-([a-z0-9_+-]+)$/i,
  /^highlight-source-([a-z0-9_+-]+)$/i,
  /^highlight-([a-z0-9_+-]+)$/i,
  /^syntax-([a-z0-9_+-]+)$/i,
  /^code-([a-z0-9_+-]+)$/i,
  /^prism-([a-z0-9_+-]+)$/i,
  /^([a-z0-9_+-]+)-code$/i,
  /^([a-z0-9_+-]+)-snippet$/i,
];

const KNOWN_CODE_LANGUAGES = new Set([
  'abap', 'actionscript', 'ada', 'adoc', 'agda', 'antlr4', 'apache', 'apex', 'applescript',
  'arduino', 'armasm', 'asciidoc', 'asm', 'aspnet', 'astro', 'atom', 'awk',
  'bash', 'batch', 'bicep', 'c', 'c++', 'clojure', 'cmake', 'cobol', 'coffeescript',
  'cpp', 'crystal', 'cs', 'csharp', 'css', 'csv', 'cuda', 'curl', 'cypher',
  'd', 'dart', 'diff', 'django', 'docker', 'dockerfile', 'dotnet',
  'elixir', 'elm', 'env', 'erb', 'erlang', 'f#', 'fish', 'fortran', 'fsharp',
  'gdscript', 'gherkin', 'git', 'gitignore', 'glsl', 'go', 'golang', 'gradle', 'graphql', 'groovy',
  'haml', 'handlebars', 'haskell', 'hcl', 'hlsl', 'hs', 'html', 'http',
  'idris', 'ini', 'java', 'javascript', 'jinja', 'js', 'jsdoc', 'json', 'json5', 'jsonc', 'jsonp', 'jsx', 'julia',
  'kotlin', 'kt', 'latex', 'lean', 'lean4', 'less', 'lisp', 'livescript', 'lua',
  'make', 'makefile', 'markdown', 'markup', 'masm', 'mathml', 'matlab', 'md', 'mdx', 'mermaid', 'mongodb', 'mysql',
  'nasm', 'nginx', 'nim', 'nix', 'objc', 'objectivec', 'ocaml',
  'pascal', 'perl', 'pgsql', 'php', 'plain', 'plaintext', 'plsql', 'postgresql', 'powershell', 'prisma', 'prolog', 'properties', 'proto', 'protobuf', 'ps1', 'pug', 'puppet', 'py', 'python',
  'r', 'rb', 'reason', 'regex', 'regexp', 'rest', 'rst', 'ruby', 'rust', 'rs',
  'sass', 'scala', 'scheme', 'scss', 'sh', 'shell', 'shellsession', 'solidity', 'sparql', 'sql', 'sqlite', 'ssml', 'svelte', 'svg', 'swift',
  'tcl', 'terraform', 'tex', 'text', 'tf', 'toml', 'ts', 'tsx', 'twig', 'txt', 'typescript',
  'vb', 'vbnet', 'verilog', 'vhdl', 'vim', 'vue',
  'wasm', 'wat', 'webassembly', 'xml', 'yaml', 'yml', 'zig', 'zsh',
]);

const HUMAN_LOCALE_RE = /^(?:en|fr|de|es|it|pt|nl|ru|ja|ko|zh|ar|hi|tr|pl|sv|da|no|fi|cs|el|he|id|ms|th|vi|uk|ro|hu|ltr|rtl)(?:-[a-z]{2,4})?$/i;
const CALLOUT_TYPES = new Set(['note', 'tip', 'warning', 'caution', 'important', 'danger', 'info', 'hint', 'alert']);
const CLUTTER_CLASS_RE = /(?:^|[\s_-])(?:sidebar|nav|navigation|menu|share|social|related|advert|ad|promo|newsletter|toc|author|bio|comment|footer)(?:$|[\s_-])/i;
const BLOCK_CODE_CHILD_TAGS = new Set(['DIV', 'P', 'LI', 'TR']);

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1;
}

function isTextNode(node: Node): node is Text {
  return node.nodeType === 3;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function extractLanguageFromElement(el: Element): string {
  const attrLang = el.getAttribute('data-lang')
    || el.getAttribute('data-language')
    || el.getAttribute('data-code-lang')
    || el.getAttribute('data-prismjs-lang')
    || el.getAttribute('language');

  if (attrLang && !HUMAN_LOCALE_RE.test(attrLang.trim())) {
    return attrLang.trim().toLowerCase();
  }

  const classNames = Array.from(el.classList || []);
  for (const className of classNames) {
    if (className === 'htmlHigh' || className === 'cssHigh' || className === 'jsHigh') {
      return className.replace(/High$/, '').toLowerCase();
    }
  }

  for (const className of classNames) {
    for (const pattern of LANGUAGE_PATTERNS) {
      const match = pattern.exec(className);
      if (!match?.[1]) continue;
      const candidate = match[1].toLowerCase();
      if (HUMAN_LOCALE_RE.test(candidate)) continue;
      if (KNOWN_CODE_LANGUAGES.has(candidate)) return candidate;
    }
  }

  return '';
}

function detectCodeLanguage(el: Element): string {
  const direct = extractLanguageFromElement(el);
  if (direct) return direct;

  const langChild = el.querySelector('code[data-lang], code[data-language], code[class*="language-"], code[class*="lang-"], [data-lang], [data-language]')
    || el.querySelector('code');
  if (langChild) {
    const childLang = extractLanguageFromElement(langChild);
    if (childLang) return childLang;
  }

  let current = el.parentElement;
  for (let depth = 0; depth < 2 && current; depth += 1) {
    if (current.tagName === 'BODY' || current.tagName === 'ARTICLE' || current.tagName === 'MAIN') break;
    const parentLang = extractLanguageFromElement(current);
    if (parentLang) return parentLang;
    current = current.parentElement;
  }

  return '';
}

function isInsidePreOrCode(node: Element): boolean {
  return node.closest('pre, code') !== null;
}

function isHighlighterTable(table: Element): boolean {
  if (table.closest('.syntaxhighlighter, .highlight, .highlight-source, .code-block, .sourceCode')) {
    return true;
  }
  return Boolean(table.querySelector('.rouge-gutter, .rouge-code, .hljs-ln-numbers, .hljs-ln-code, .lntd, .code .container'));
}

function hasDisallowedCodeContent(el: Element): boolean {
  if (el.querySelector(DISALLOWED_CODE_DESCENDANTS)) return true;
  if (el.querySelectorAll('p').length >= 2) return true;

  for (const img of Array.from(el.querySelectorAll('img'))) {
    if (!img.closest('button')) return true;
  }

  // Wrapper divs like .code-container or .code-example that wrap an inner dedicated
  // code block (optionally with a caption/header) should defer to the inner block.
  if (
    el.matches('.code-container, .code-wrapper, .code-example, .code-box')
    && el.querySelector('.cm-editor, .CodeMirror, .monaco-editor, .ace_editor, .code-block, .codeblock, .highlight, .prism-code, .shiki, .sourceCode')
  ) {
    return true;
  }

  for (const table of Array.from(el.querySelectorAll('table'))) {
    if (!isHighlighterTable(table)) return true;
  }

  for (const list of Array.from(el.querySelectorAll('ul, ol'))) {
    if (!(list.tagName === 'OL' && list.classList.contains('linenums'))) return true;
  }

  return false;
}

function hasNumericGutterSiblingPattern(el: Element): boolean {
  const parent = el.parentElement;
  if (!parent) return false;
  let numericRows = 0;

  for (const sibling of Array.from(parent.children)) {
    if (sibling.children.length === 2 && /^\d+$/.test((sibling.children[0].textContent || '').trim())) {
      numericRows += 1;
      if (numericRows >= 2) return true;
    }
  }

  const first = el.children[0];
  const firstClass = first.getAttribute('class') || '';
  return first.getAttribute('aria-hidden') === 'true' || /gutter|line-?num|lineno/i.test(firstClass);
}

function isLeafCodeLine(el: Element): boolean {
  if (el.matches(ANY_LINE_SELECTOR)) return true;
  if (!BLOCK_CODE_CHILD_TAGS.has(el.tagName)) return false;

  // A wrapper div containing nested div/p/li/tr/line elements delegates newlines to its children.
  for (const child of Array.from(el.children)) {
    if (BLOCK_CODE_CHILD_TAGS.has(child.tagName) || child.matches(ANY_LINE_SELECTOR)) {
      return false;
    }
  }
  return true;
}

function dedentCode(text: string): string {
  const lines = text.split('\n');
  let minIndent = Infinity;

  for (const line of lines) {
    const firstNonSpace = line.search(/\S/);
    if (firstNonSpace > -1) {
      minIndent = Math.min(minIndent, firstNonSpace);
    }
  }

  if (minIndent > 0 && minIndent !== Infinity) {
    return lines.map((line) => line.slice(minIndent)).join('\n');
  }

  return text;
}

function extractCodeBlockText(root: Element, isPreformatted: boolean): string {
  const working = root.cloneNode(true) as Element;

  working.querySelectorAll(UI_CHROME_SELECTOR).forEach((el) => el.remove());

  working.querySelectorAll(TOOLBAR_SELECTOR).forEach((el) => {
    if (el === working) return;
    if (el.tagName !== 'DIV' && el.tagName !== 'SPAN') return;
    if (el.closest(EXPLICIT_LINE_SELECTOR) || el.querySelector(`${EXPLICIT_LINE_SELECTOR}, pre, code`)) return;
    if (countWords(el.textContent || '') <= 5) {
      el.remove();
    }
  });

  const hasBlockLines = Boolean(working.querySelector(`${ANY_LINE_SELECTOR}, div, p, li, tr`));
  const hasBrElements = Boolean(working.querySelector('br'));

  const walk = (node: Node): string => {
    if (isTextNode(node)) {
      const raw = node.textContent || '';
      const parent = node.parentElement;

      if (!isPreformatted && hasBlockLines && parent?.querySelector(`${ANY_LINE_SELECTOR}, div, p, li, tr`) && !raw.trim()) {
        return '';
      }

      if (!isPreformatted && hasBrElements && !hasBlockLines) {
        return raw.replace(/\r?\n[ \t]*/g, ' ');
      }

      return raw;
    }

    if (!isElementNode(node)) return '';
    if (node !== working && node.matches(GUTTER_SELECTOR)) return '';

    if (node.tagName === 'BR') {
      const prev = node.previousElementSibling;
      if (prev && (prev.matches(ANY_LINE_SELECTOR) || BLOCK_CODE_CHILD_TAGS.has(prev.tagName))) {
        return '';
      }
      return '\n';
    }

    if (node !== working && (node.tagName === 'DIV' || node.tagName === 'SPAN') && node.children.length === 2) {
      const firstText = (node.children[0].textContent || '').trim();
      if (/^\d+$/.test(firstText) && hasNumericGutterSiblingPattern(node)) {
        return `${walk(node.children[1]).replace(/\n$/, '')}\n`;
      }
    }

    if (node !== working && isLeafCodeLine(node)) {
      if (node.matches(ANY_LINE_SELECTOR)) {
        const codeContainer = node.querySelector('.code:not(.token), .content:not(.token), .hljs-ln-code, .rouge-code');
        if (codeContainer) {
          return `${walk(codeContainer).replace(/\n$/, '')}\n`;
        }
      }

      let lineText = '';
      node.childNodes.forEach((child) => {
        lineText += walk(child);
      });
      return `${lineText.replace(/\n$/, '')}\n`;
    }

    let text = '';
    node.childNodes.forEach((child) => {
      text += walk(child);
    });
    return text;
  };

  let extracted = walk(working)
    .replace(/\u00a0/g, ' ')
    .replace(/\t/g, '    ');

  extracted = dedentCode(extracted);
  return extracted.replace(/^\n+|\n+$/g, '');
}

function replaceWithPreCode(el: Element, codeText: string, language: string): void {
  const doc = el.ownerDocument;
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');

  if (language) {
    code.setAttribute('data-lang', language);
    code.setAttribute('class', `language-${language}`);
  }

  code.textContent = codeText;
  pre.appendChild(code);
  el.replaceWith(pre);
}

function isPreformattedStyle(el: Element): boolean {
  const style = el.getAttribute('style') || '';
  const className = el.getAttribute('class') || '';
  return /white-space\s*:\s*pre/i.test(style) || /\bwhitespace-pre(?:-wrap)?\b/.test(className);
}

function isValidCodeBlockCandidate(el: Element): boolean {
  if (!el.parentNode) return false;
  if (el.tagName === 'BODY' || el.tagName === 'HTML' || el.tagName === 'MAIN' || el.tagName === 'ARTICLE') return false;
  if (el.closest('pre')) return false;
  if (el.querySelector('pre')) return false;
  if (hasDisallowedCodeContent(el)) return false;

  const className = el.getAttribute('class') || '';
  if (/\blang(?:uage)?-[a-z-]+\b/i.test(className) && !extractLanguageFromElement(el)) {
    const hasCodeSignals = Boolean(el.querySelector(`code, ${EXPLICIT_LINE_SELECTOR}, br`)) || isPreformattedStyle(el);
    if (!hasCodeSignals) return false;
  }

  return (el.textContent || '').trim().length > 0;
}

function collectStructuralDivCandidates(root: HTMLElement): Element[] {
  const candidates: Element[] = [];
  const lineParents = new Set<Element>();

  root.querySelectorAll(EXPLICIT_LINE_SELECTOR).forEach((line) => {
    if (line.closest('pre')) return;
    const parent = line.parentElement;
    if (parent && (parent.tagName === 'DIV' || parent.tagName === 'CODE')) {
      lineParents.add(parent);
    }
  });

  for (const parent of lineParents) {
    candidates.push(parent);
  }

  root.querySelectorAll('div').forEach((div) => {
    if (div.closest('pre') || div.querySelector('pre')) return;

    if (isPreformattedStyle(div)) {
      candidates.push(div);
      return;
    }

    const className = div.getAttribute('class') || '';
    if (/\bfont-mono\b/.test(className) && (div.querySelector('code, br, div') || (div.textContent || '').includes('\n'))) {
      candidates.push(div);
      return;
    }

    // Standalone <div><code>...</code></div> blocks.
    const nonEmptyChildren = Array.from(div.childNodes).filter((node) => {
      if (isTextNode(node)) return Boolean((node.textContent || '').trim());
      return isElementNode(node);
    });

    if (nonEmptyChildren.length === 1 && isElementNode(nonEmptyChildren[0]) && nonEmptyChildren[0].tagName === 'CODE') {
      const code = nonEmptyChildren[0];
      const hasBlockMarkers = Boolean(code.querySelector(`br, div, p, ${ANY_LINE_SELECTOR}`))
        || (code.textContent || '').includes('\n')
        || isPreformattedStyle(code)
        || Boolean(extractLanguageFromElement(code))
        || Boolean(extractLanguageFromElement(div));
      const inInlineContext = Boolean(div.closest('p, td, th, a, h1, h2, h3, h4, h5, h6, span'));

      if (hasBlockMarkers || !inInlineContext) {
        candidates.push(div);
      }
    }
  });

  // Standalone block <code> outside <pre>.
  root.querySelectorAll('code').forEach((code) => {
    if (code.closest('pre')) return;
    const hasBlockMarkers = Boolean(code.querySelector(`br, div, p, ${ANY_LINE_SELECTOR}`))
      || isPreformattedStyle(code)
      || ((code.textContent || '').includes('\n') && Boolean(extractLanguageFromElement(code)));

    if (hasBlockMarkers) {
      candidates.push(code);
    }
  });

  return candidates;
}

function propagateLanguageToNestedPre(root: HTMLElement): void {
  root.querySelectorAll('pre').forEach((pre) => {
    const existing = extractLanguageFromElement(pre)
      || (pre.querySelector('code') ? extractLanguageFromElement(pre.querySelector('code')!) : '');
    if (existing) return;

    const inherited = detectCodeLanguage(pre);
    if (!inherited) return;

    const code = pre.querySelector('code');
    if (code) {
      code.setAttribute('data-lang', inherited);
      if (!code.className) code.setAttribute('class', `language-${inherited}`);
    } else {
      pre.setAttribute('data-lang', inherited);
    }
  });
}

function normalizePreWithBlockChildren(root: HTMLElement): void {
  root.querySelectorAll('pre').forEach((pre) => {
    if (!pre.querySelector('div, p, li, tr')) return;
    const language = detectCodeLanguage(pre);
    const codeText = extractCodeBlockText(pre, true);
    if (!codeText) return;

    const doc = pre.ownerDocument;
    const code = doc.createElement('code');
    if (language) {
      code.setAttribute('data-lang', language);
      code.setAttribute('class', `language-${language}`);
    }
    code.textContent = codeText;
    pre.replaceChildren(code);
  });
}

function normalizeDivCodeBlocks(root: HTMLElement): void {
  propagateLanguageToNestedPre(root);
  normalizePreWithBlockChildren(root);

  const rawCandidates = [
    ...Array.from(root.querySelectorAll(CODE_CONTAINER_SELECTORS)),
    ...collectStructuralDivCandidates(root),
  ];

  const uniqueValid = Array.from(new Set(rawCandidates)).filter(isValidCodeBlockCandidate);
  const candidateSet = new Set(uniqueValid);

  // Keep only outermost valid candidates so nested containers like .cm-content inside .cm-editor aren't double-processed.
  const outermost = uniqueValid.filter((el) => {
    let parent = el.parentElement;
    while (parent) {
      if (candidateSet.has(parent)) return false;
      parent = parent.parentElement;
    }
    return true;
  });

  for (const candidate of outermost) {
    const language = detectCodeLanguage(candidate);
    const isPreformatted = isPreformattedStyle(candidate)
      || Boolean(candidate.querySelector('code[style*="white-space: pre"], code[style*="white-space:pre"]'));
    const codeText = extractCodeBlockText(candidate, isPreformatted);
    if (!codeText) continue;
    replaceWithPreCode(candidate, codeText, language);
  }
}

function buildCalloutElement(doc: Document, type: string, title: string, source: Element): HTMLElement {
  const callout = doc.createElement('div');
  callout.setAttribute('data-callout', type);
  callout.className = 'callout';

  const titleDiv = doc.createElement('div');
  titleDiv.className = 'callout-title';
  const titleInner = doc.createElement('div');
  titleInner.className = 'callout-title-inner';
  titleInner.textContent = title;
  titleDiv.appendChild(titleInner);
  callout.appendChild(titleDiv);

  const contentDiv = doc.createElement('div');
  contentDiv.className = 'callout-content';
  while (source.firstChild) {
    contentDiv.appendChild(source.firstChild);
  }
  callout.appendChild(contentDiv);

  return callout;
}

function detectCalloutType(el: Element): string | null {
  for (const token of Array.from(el.classList || [])) {
    const lower = token.toLowerCase();
    if (CALLOUT_TYPES.has(lower)) return lower;
  }
  if (el.getAttribute('role')?.toLowerCase() === 'note') return 'note';
  return null;
}

function unhideElement(el: Element): void {
  el.removeAttribute('hidden');
  if (el.getAttribute('aria-hidden') === 'true') {
    el.removeAttribute('aria-hidden');
  }
  el.classList.remove('hidden', 'invisible');

  const style = el.getAttribute('style');
  if (style) {
    const cleaned = style
      .replace(/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?=;|$)/gi, '')
      .replace(/^;+|;+$/g, '')
      .trim();
    if (cleaned) el.setAttribute('style', cleaned);
    else el.removeAttribute('style');
  }
}

function preserveSemanticContainers(root: HTMLElement): void {
  const doc = root.ownerDocument;

  // Keep <footer> attributions inside <blockquote> before Defuddle strips all <footer> tags.
  root.querySelectorAll('blockquote footer').forEach((footer) => {
    const p = doc.createElement('p');
    const text = (footer.textContent || '').trim();
    if (text && !/^[—–-]/.test(text)) {
      p.appendChild(doc.createTextNode('— '));
    }
    while (footer.firstChild) {
      p.appendChild(footer.firstChild);
    }
    footer.replaceWith(p);
  });

  // Preserve <header> inside <article> / <section> when it carries section headings or <time>.
  root.querySelectorAll('article header, section header').forEach((header) => {
    if (header.closest('nav') || header.querySelector('nav')) return;
    if (!header.querySelector('h1, h2, h3, h4, h5, h6, time')) return;
    const classAndId = `${header.getAttribute('class') || ''} ${header.id || ''}`;
    if (/\b(?:site-header|page-header|navbar)\b/i.test(classAndId)) return;

    const div = doc.createElement('div');
    while (header.firstChild) {
      div.appendChild(header.firstChild);
    }
    header.replaceWith(div);
  });

  // Preserve meaningful <aside> blocks (notes/callouts/technical sidebars) inside content.
  root.querySelectorAll('aside').forEach((aside) => {
    if (aside.closest('pre, code')) return;
    const className = aside.getAttribute('class') || '';
    if (/\bcallout/i.test(className)) return;

    const classAndId = `${className} ${aside.id || ''}`;
    if (CLUTTER_CLASS_RE.test(classAndId) || aside.querySelector('nav')) return;

    const words = countWords(aside.textContent || '');
    const hasRichContent = Boolean(aside.querySelector('pre, code, table, ul, ol'));
    if (words < 4 && !hasRichContent) return;

    const calloutType = detectCalloutType(aside);
    if (calloutType) {
      const title = calloutType.charAt(0).toUpperCase() + calloutType.slice(1);
      aside.replaceWith(buildCalloutElement(doc, calloutType, title, aside));
      return;
    }

    if (aside.closest('article, main, section') || aside.parentElement === root) {
      const blockquote = doc.createElement('blockquote');
      while (aside.firstChild) {
        blockquote.appendChild(aside.firstChild);
      }
      aside.replaceWith(blockquote);
    }
  });

  // Standardize callout/admonition divs whose classes aren't matched by Defuddle's callouts.ts.
  root.querySelectorAll('div[role="note"], div.note, div.tip, div.warning, div.caution, div.important, div.danger, div.info, div.hint, div.alert').forEach((el) => {
    if (el.closest('pre, code, .callout, .admonition, .markdown-alert')) return;
    if (el.classList.contains('callout') || el.classList.contains('admonition') || el.classList.contains('markdown-alert')) return;
    if (el.classList.contains('footnote') || el.classList.contains('footnotes')) return;
    if (el.querySelector('article, main, section, h1')) return;
    if (Array.from(el.classList).some((c) => c.startsWith('alert-'))) return;

    const type = detectCalloutType(el) ?? 'note';
    const title = type.charAt(0).toUpperCase() + type.slice(1);
    el.replaceWith(buildCalloutElement(doc, type, title, el));
  });

  // Unhide code/table tab panels so all language tabs are exported.
  root.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
    if (panel.querySelector('pre, code, table, .code-block, .highlight, .cm-editor')) {
      unhideElement(panel);
    }
  });

  // Unhide content inside <details> if hidden via inline style or utility class.
  root.querySelectorAll('details').forEach((details) => {
    details.setAttribute('open', '');
    Array.from(details.children).forEach((child) => {
      if (child.tagName !== 'SUMMARY') unhideElement(child);
    });
  });

  // Populate empty <time datetime="..."> before Defuddle's removeEmptyElements drops it.
  root.querySelectorAll('time[datetime]').forEach((timeEl) => {
    if (isInsidePreOrCode(timeEl)) return;
    if (!(timeEl.textContent || '').trim()) {
      timeEl.textContent = timeEl.getAttribute('datetime') ?? '';
    }
  });

  // Convert legacy raw-HTML code tags (<xmp>, <listing>) to <pre><code>.
  root.querySelectorAll('xmp, listing').forEach((rawEl) => {
    const text = (rawEl.textContent || '').replace(/^\n+|\n+$/g, '');
    if (text) replaceWithPreCode(rawEl, text, '');
  });
}

/**
 * Normalizes div-based code blocks, pre blocks with div/p/li line wrappers,
 * and semantic technical containers before Defuddle runs extraction and scoring.
 */
export function normalizeTechnicalContent(root: HTMLElement): void {
  preserveSemanticContainers(root);
  normalizeDivCodeBlocks(root);
}

function convertDefinitionLists(body: HTMLElement, doc: Document): void {
  const lists = Array.from(body.querySelectorAll('dl')).reverse();

  for (const dl of lists) {
    if (isInsidePreOrCode(dl)) continue;

    // Flatten optional <div> groups inside <dl> into direct dt/dd stream.
    const entries: Element[] = [];
    for (const child of Array.from(dl.children)) {
      if (child.tagName === 'DIV') {
        entries.push(...Array.from(child.children));
      } else {
        entries.push(child);
      }
    }

    const ul = doc.createElement('ul');
    let currentTerms: Element[] = [];
    let currentDefs: Element[] = [];

    const flushGroup = (): void => {
      if (currentTerms.length === 0 && currentDefs.length === 0) return;
      const li = doc.createElement('li');

      const termEl = doc.createElement('strong');
      currentTerms.forEach((dt, index) => {
        if (index > 0) termEl.appendChild(doc.createTextNode(', '));
        while (dt.firstChild) termEl.appendChild(dt.firstChild);
      });

      const hasBlockDef = currentDefs.length > 1 || currentDefs.some((dd) => {
        const blockChildren = Array.from(dd.children);
        return blockChildren.some((c) => !['A', 'CODE', 'STRONG', 'EM', 'B', 'I', 'SPAN', 'SUB', 'SUP', 'DEL', 'MARK'].includes(c.tagName))
          && !(blockChildren.length === 1 && blockChildren[0].tagName === 'P');
      });

      if (!hasBlockDef && currentDefs.length === 1) {
        const dd = currentDefs[0];
        if (currentTerms.length > 0) {
          li.appendChild(termEl);
          li.appendChild(doc.createTextNode(': '));
        }
        const source = dd.children.length === 1 && dd.firstElementChild?.tagName === 'P'
          ? dd.firstElementChild
          : dd;
        while (source.firstChild) li.appendChild(source.firstChild);
      } else {
        if (currentTerms.length > 0) {
          const termP = doc.createElement('p');
          termP.appendChild(termEl);
          li.appendChild(termP);
        }
        for (const dd of currentDefs) {
          while (dd.firstChild) li.appendChild(dd.firstChild);
        }
      }

      ul.appendChild(li);
      currentTerms = [];
      currentDefs = [];
    };

    for (const entry of entries) {
      if (entry.tagName === 'DT') {
        if (currentDefs.length > 0) flushGroup();
        currentTerms.push(entry);
      } else if (entry.tagName === 'DD') {
        currentDefs.push(entry);
      }
    }
    flushGroup();

    if (ul.children.length > 0) {
      dl.replaceWith(ul);
    }
  }
}

function parseHtmlFragment(html: string): Document {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(html, 'text/html');
  }
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = html;
  return doc;
}

/**
 * Enhances standardized HTML before Turndown runs so technical tags such as
 * <details>, <summary>, <dl>, <kbd>, <samp>, <var>, <abbr>, <q>, <ins>,
 * <caption>, and non-image <figcaption> export cleanly to Markdown.
 */
export function convertHtmlToEnhancedMarkdown(
  html: string,
  url: string,
  convert: (sourceHtml: string, sourceUrl: string) => string,
): string {
  const doc = parseHtmlFragment(html);
  const body = doc.body;
  if (!body) return convert(html, url);

  // Move table <caption> above the table so Turndown's table rule doesn't drop it.
  body.querySelectorAll('table').forEach((table) => {
    if (isInsidePreOrCode(table)) return;
    const caption = Array.from(table.children).find((c) => c.tagName === 'CAPTION');
    if (!caption || !(caption.textContent || '').trim()) return;

    const p = doc.createElement('p');
    const strong = doc.createElement('strong');
    while (caption.firstChild) strong.appendChild(caption.firstChild);
    p.appendChild(strong);
    caption.remove();
    table.parentNode?.insertBefore(p, table);
  });

  // Preserve <figcaption> for figures without images (code listings, tables, blockquotes).
  body.querySelectorAll('figure').forEach((figure) => {
    if (figure.querySelector('img')) return;
    const figcaption = figure.querySelector('figcaption');
    if (!figcaption || figcaption.closest('figure') !== figure || !(figcaption.textContent || '').trim()) return;

    const p = doc.createElement('p');
    const em = doc.createElement('em');
    while (figcaption.firstChild) em.appendChild(figcaption.firstChild);
    p.appendChild(em);
    figcaption.replaceWith(p);
  });

  convertDefinitionLists(body, doc);

  body.querySelectorAll('abbr[title], dfn[title]').forEach((el) => {
    if (isInsidePreOrCode(el)) return;
    const title = (el.getAttribute('title') || '').trim();
    const text = (el.textContent || '').trim();
    if (title && text && !text.includes(title)) {
      el.appendChild(doc.createTextNode(` (${title})`));
    }
  });

  body.querySelectorAll('q').forEach((qEl) => {
    if (isInsidePreOrCode(qEl)) return;
    const fragment = doc.createDocumentFragment();
    fragment.appendChild(doc.createTextNode('"'));
    while (qEl.firstChild) fragment.appendChild(qEl.firstChild);
    fragment.appendChild(doc.createTextNode('"'));
    qEl.replaceWith(fragment);
  });

  body.querySelectorAll('samp, var').forEach((el) => {
    if (isInsidePreOrCode(el)) return;
    const code = doc.createElement('code');
    code.textContent = el.textContent || '';
    el.replaceWith(code);
  });

  const placeholders = new Map<string, string>();
  const addPlaceholder = (replacement: string): string => {
    const token = `AICLIPPERPLACEHOLDER${placeholders.size}TOKEN`;
    placeholders.set(token, replacement);
    return token;
  };

  // Preserve leaf <kbd> tags and unwrap outer <kbd> wrappers (e.g. <kbd><kbd>Ctrl</kbd>+<kbd>C</kbd></kbd>).
  // Iterate outermost-first so outer wrappers unwrap before inner <kbd> tags are tokenized.
  Array.from(body.querySelectorAll('kbd')).forEach((kbd) => {
    if (!kbd.isConnected || isInsidePreOrCode(kbd)) return;
    if (kbd.querySelector('kbd')) {
      const fragment = doc.createDocumentFragment();
      while (kbd.firstChild) fragment.appendChild(kbd.firstChild);
      kbd.replaceWith(fragment);
      return;
    }

    const text = (kbd.textContent || '').trim();
    if (!text) return;
    const token = addPlaceholder(`<kbd>${escapeHtmlText(text)}</kbd>`);
    kbd.replaceWith(doc.createTextNode(token));
  });

  // Preserve <ins> diffs alongside Defuddle's <del> -> ~~...~~ rule.
  Array.from(body.querySelectorAll('ins')).reverse().forEach((ins) => {
    if (isInsidePreOrCode(ins)) return;
    const innerMd = convert(ins.innerHTML, url).trim();
    if (!innerMd) return;
    const token = addPlaceholder(`<ins>${innerMd}</ins>`);
    ins.replaceWith(doc.createTextNode(token));
  });

  // Preserve <details>/<summary> blocks (deepest-first for nested details).
  Array.from(body.querySelectorAll('details')).reverse().forEach((details) => {
    if (isInsidePreOrCode(details)) return;
    const summaryEl = Array.from(details.children).find((c) => c.tagName === 'SUMMARY');
    const summaryText = (summaryEl?.textContent || '').trim() || 'Details';
    summaryEl?.remove();

    const innerMd = convert(details.innerHTML, url).trim();
    const block = innerMd
      ? `<details>\n<summary>${escapeHtmlText(summaryText)}</summary>\n\n${innerMd}\n\n</details>`
      : `<details>\n<summary>${escapeHtmlText(summaryText)}</summary>\n</details>`;
    const token = addPlaceholder(block);
    const p = doc.createElement('p');
    p.textContent = token;
    details.replaceWith(p);
  });

  let markdown = convert(body.innerHTML, url).trim();

  // Restore tokens (reverse order resolves tokens nested inside <details>/<ins>).
  for (const [token, value] of Array.from(placeholders.entries()).reverse()) {
    markdown = markdown.split(token).join(value);
  }

  return markdown;
}
