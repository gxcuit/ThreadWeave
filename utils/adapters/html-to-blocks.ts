import TurndownService from 'turndown';
import { gfm } from '@joplin/turndown-plugin-gfm';
import type { BlockType, ContentBlock } from '../core/models';
import { computeFingerprint } from '../core/text-fingerprint';

interface TokenMap {
  [token: string]: string;
}

const UI_HEADER_NOISE = new Set([
  'copy',
  'copy code',
  'copied',
  'copied!',
  'edit',
  'run',
  'wrap',
  '复制',
  '复制代码',
  '已复制',
  '编辑',
  '运行',
  'use code with caution',
  'use code with caution.',
]);

// Cache only host DOM roots, not curated documents. Any text, structural or
// attribute mutation (including streaming output and math/link changes) invalidates the entry.
const parsedAnswers = new WeakMap<Element, { blocks: ContentBlock[]; observer: MutationObserver }>();
export function readAnswerBlocks(element: Element): readonly ContentBlock[] {
  const cached = parsedAnswers.get(element);
  if (cached && cached.observer.takeRecords().length === 0) return cached.blocks;
  cached?.observer.disconnect();
  const blocks = htmlElementToContentBlocks(element, 'answer');
  const observer = new MutationObserver(() => {
    observer.disconnect();
    parsedAnswers.delete(element);
  });
  observer.observe(element, { subtree: true, attributes: true, childList: true, characterData: true });
  parsedAnswers.set(element, { blocks, observer });
  return blocks;
}

function detectCodeLanguage(preOrWrapper: Element): string {
  const codeEl = preOrWrapper.querySelector('code');
  if (codeEl) {
    const classAttr = codeEl.getAttribute('class') ?? '';
    const langMatch = classAttr.match(/(?:language-|lang-)([a-zA-Z0-9+#._-]+)/);
    if (langMatch?.[1]) {
      return langMatch[1].toLowerCase();
    }
  }

  const dataLang =
    preOrWrapper.getAttribute('data-language') ??
    codeEl?.getAttribute('data-language');
  if (dataLang) return dataLang.trim().toLowerCase();

  // 检查代码块顶栏的小标签文本（如 ChatGPT / Gemini 顶栏显示 python / typescript）
  const headerCandidates = preOrWrapper.querySelectorAll(
    'span, div.flex > span, .code-block-decoration span'
  );
  for (const cand of Array.from(headerCandidates)) {
    if (codeEl && codeEl.contains(cand)) continue;
    const txt = (cand.textContent ?? '').trim().toLowerCase();
    if (
      txt &&
      !UI_HEADER_NOISE.has(txt) &&
      /^[a-z0-9+#._-]{1,18}$/i.test(txt)
    ) {
      return txt;
    }
  }

  return '';
}

function buildFencedCode(code: string, lang: string): string {
  const trimmed = code.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const maxBackticks = (trimmed.match(/`+/g) ?? []).reduce(
    (max, s) => Math.max(max, s.length),
    2
  );
  const fence = '`'.repeat(Math.max(3, maxBackticks + 1));
  return `${fence}${lang}\n${trimmed}\n${fence}`;
}

/**
 * 克隆并净化宿主 DOM：将数学公式与代码块提前替换为安全占位符，防止 Turndown 转义下划线/反斜杠或混入按钮文字
 */
function cloneAndTokenizeContainer(sourceEl: Element): {
  root: HTMLElement;
  tokens: TokenMap;
} {
  const clone = sourceEl.cloneNode(true) as HTMLElement;
  const tokens: TokenMap = {};
  let seq = 0;

  const allocToken = (kind: 'MATHB' | 'MATHI' | 'CODEB', value: string): string => {
    const key = `CCTOKEN${kind}${seq++}ENDTOKEN`;
    tokens[key] = value;
    return key;
  };

  // 1. 移除明确的噪音元素（按钮、思考折叠区、引用角标、SVG 图标、水印、新版 ChatGPT 排除标记）
  const noiseSelectors = [
    'model-thoughts',
    '[data-markdown-copy="exclude"]',
    '[data-code-block-controls]',
    '[data-block-actions]',
    '[data-d-component="popover-trigger"]',
    '[data-d-component="favicon"]',
    '[data-d-component="icon"]',
    '[data-cc-ignore]',
    '[hidden]',
    '[data-testid="webpage-citation-pill"]',
    '[data-testid*="citation"]',
    '.citation-marker',
    'source-footnote',
    'sources-carousel-inline',
    'response-container-footer',
    'message-actions',
    'button',
    'svg',
    'script',
    'style',
    'noscript',
    // 屏幕阅读器专用的隐藏角色标签（Gemini 的 "Gemini said" / ChatGPT 的 "ChatGPT said:" 等）
    '.cdk-visually-hidden',
    '.screen-reader-only',
    '.sr-only',
    '[class*="sr-only"]',
    '[class*="visually-hidden"]',
  ];
  clone.querySelectorAll(noiseSelectors.join(',')).forEach((el) => el.remove());

  // 1.5 净化新版 ChatGPT DIL 表格单元格内嵌套的单层 <p>，避免 GFM 表格插件插入多余换行
  clone
    .querySelectorAll('th > p:only-child, td > p:only-child')
    .forEach((p) => {
      p.replaceWith(...Array.from(p.childNodes));
    });

  // 2. 提取块级公式（KaTeX display / Gemini data-math block）
  const blockMathNodes = Array.from(
    clone.querySelectorAll(
      '.katex-display, .math-block, [data-math][class*="block"]'
    )
  );
  for (const node of blockMathNodes) {
    if (!clone.contains(node)) continue;
    const tex =
      node.querySelector('annotation[encoding="application/x-tex"]')
        ?.textContent ?? node.getAttribute('data-math');
    if (tex && tex.trim()) {
      const token = allocToken('MATHB', `$$\n${tex.trim()}\n$$`);
      const p = clone.ownerDocument.createElement('p');
      p.setAttribute('data-cc-block-kind', 'math');
      p.textContent = token;
      node.replaceWith(p);
    }
  }

  // 3. 提取行内公式（KaTeX inline / Gemini data-math）
  const inlineMathNodes = Array.from(
    clone.querySelectorAll('.katex, .math-inline, [data-math]')
  );
  for (const node of inlineMathNodes) {
    if (!clone.contains(node)) continue;
    const tex =
      node.querySelector('annotation[encoding="application/x-tex"]')
        ?.textContent ?? node.getAttribute('data-math');
    if (tex && tex.trim()) {
      const token = allocToken('MATHI', `$${tex.trim()}$`);
      const span = clone.ownerDocument.createElement('span');
      span.textContent = token;
      node.replaceWith(span);
    }
  }

  // 4. 提取代码块（兼容 Gemini <code-block>、新版 ChatGPT [data-code-block] 与标准 <pre>）
  const codeWrappers = Array.from(
    clone.querySelectorAll('code-block, [data-code-block], pre')
  );
  for (const wrapper of codeWrappers) {
    if (!clone.contains(wrapper)) continue;
    const codeEl = wrapper.querySelector('code') ?? wrapper;
    const lang = detectCodeLanguage(wrapper);
    const rawCode = codeEl.textContent ?? '';
    const token = allocToken('CODEB', buildFencedCode(rawCode, lang));
    const holder = clone.ownerDocument.createElement('div');
    holder.setAttribute('data-cc-block-kind', 'code');
    holder.textContent = token;
    wrapper.replaceWith(holder);
  }

  return { root: clone, tokens };
}

function createTurndown(): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
  });
  service.use(gfm);
  return service;
}

function restoreTokens(markdown: string, tokens: TokenMap): string {
  let out = markdown;
  for (const [token, value] of Object.entries(tokens)) {
    out = out.split(token).join(value);
  }
  return out;
}

/**
 * 若外层只是单一布局包裹容器（如 <div class="markdown prose">），向下展开直达真实语义块列表
 */
export function unwrapLayoutRoot(root: Element): Element[] {
  let current: Element = root;
  while (current.children.length === 1) {
    const only = current.children[0];
    const tag = only.tagName.toLowerCase();
    const isWrapper =
      (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'message-content') &&
      !only.hasAttribute('data-cc-block-kind');
    if (!isWrapper) break;
    // 确保父节点本身没有有意义的裸文本节点
    const directText = Array.from(current.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent?.trim() ?? '')
      .join('');
    if (directText.length > 0) break;
    current = only;
  }
  return Array.from(current.children);
}

/**
 * 将任意 HTML 片段（如 Range.cloneContents() 包装后的容器）转换为净化后的高保真 Markdown
 */
export function htmlFragmentToMarkdown(fragmentContainer: Element): string {
  const { root, tokens } = cloneAndTokenizeContainer(fragmentContainer);
  const turndown = createTurndown();
  const rawMd = turndown.turndown(root.innerHTML);
  return restoreTokens(rawMd, tokens)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/**
 * 将 AI 回答的 HTML 容器解析为可独立挂载与编辑的 ContentBlock 数组
 */
export function htmlElementToContentBlocks(
  element: Element,
  turnId: string
): ContentBlock[] {
  const { root, tokens } = cloneAndTokenizeContainer(element);
  const turndown = createTurndown();
  const children = unwrapLayoutRoot(root);
  const blocks: ContentBlock[] = [];

  const pushBlock = (
    type: BlockType,
    rawMd: string,
    listMeta?: ContentBlock['listMeta']
  ) => {
    const cleaned = restoreTokens(rawMd, tokens)
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
    if (!cleaned) return;
    const idx = blocks.length;
    blocks.push({
      id: `${turnId}_b${idx}`,
      type,
      rawMarkdown: cleaned,
      fingerprint: computeFingerprint(cleaned),
      ...(listMeta ? { listMeta } : {}),
    });
  };

  if (children.length === 0) {
    const md = turndown.turndown(root.innerHTML);
    pushBlock('paragraph', md);
    return blocks;
  }

  for (const child of children) {
    const tag = child.tagName.toLowerCase();
    const customKind = child.getAttribute('data-cc-block-kind');

    if (customKind === 'code') {
      pushBlock('code', child.textContent ?? '');
      continue;
    }

    if (customKind === 'math') {
      pushBlock('math', child.textContent ?? '');
      continue;
    }

    if (/^h[1-6]$/.test(tag)) {
      pushBlock('heading', turndown.turndown(child.outerHTML));
      continue;
    }

    if (tag === 'ul' || tag === 'ol') {
      const ordered = tag === 'ol';
      const startAttr = Number.parseInt(child.getAttribute('start') ?? '1', 10);
      const startNum = Number.isFinite(startAttr) ? startAttr : 1;
      const items = Array.from(child.children).filter(
        (c) => c.tagName.toLowerCase() === 'li'
      );

      items.forEach((li, idx) => {
        const marker = ordered ? `${startNum + idx}.` : '-';
        const indent = marker.length + 1;
        const itemMd = turndown.turndown(li.innerHTML);
        pushBlock('list-item', itemMd, { ordered, marker, indent });
      });
      continue;
    }

    if (
      tag === 'table' ||
      child.hasAttribute('data-markdown-table') ||
      child.getAttribute('data-d-component') === 'table' ||
      child.querySelector(':scope > table') ||
      (child.querySelector('table') &&
        !child.querySelector('p, ul, ol, pre, [data-code-block]'))
    ) {
      const tableEl =
        tag === 'table' ? child : child.querySelector('table')!;
      pushBlock('table', turndown.turndown(tableEl.outerHTML));
      continue;
    }

    if (tag === 'blockquote') {
      pushBlock('blockquote', turndown.turndown(child.outerHTML));
      continue;
    }

    const md = turndown.turndown(child.outerHTML);
    const restoredProbe = restoreTokens(md, tokens).trim();
    if (restoredProbe.startsWith('$$') && restoredProbe.endsWith('$$')) {
      pushBlock('math', md);
    } else if (restoredProbe.startsWith('```')) {
      pushBlock('code', md);
    } else {
      pushBlock('paragraph', md);
    }
  }

  return blocks;
}
