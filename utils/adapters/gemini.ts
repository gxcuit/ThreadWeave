import { extractInlineQuotesFromPrompt } from '../core/anchor-matcher';
import type { ContentBlock, ConversationTurn } from '../core/models';
import { findBestMatchingBlock } from '../core/text-fingerprint';
import type { PlatformAdapter } from './types';
import { conversationKey } from './sites';
import { findTranscriptScroller, readMountedOutline, scrollTranscriptToEdge } from './outline';
import { t } from '../i18n';
import { readAnswerBlocks } from './html-to-blocks';

const TRANSCRIPT_SCROLLER = 'infinite-scroller.chat-history';

function collectGeminiPairs(doc: Document): Array<{
  userEl: Element;
  assistantEls: Element[];
}> {
  // 优先扫描 Gemini 的 conversation-container 结对结构
  const transcript = doc.querySelector(TRANSCRIPT_SCROLLER) ?? doc;
  const turnSelector = '.conversation-container, conversation-container, [data-test-id="conversation-turn"]';
  const containers = Array.from(transcript.querySelectorAll(turnSelector))
    .filter(container => !container.parentElement?.closest(turnSelector));
  const pairs: Array<{ userEl: Element; assistantEls: Element[] }> = [];

  if (containers.length > 0) {
    for (const container of containers) {
      const u = container.querySelector(
        'user-query, .user-query-container, .query-text'
      );
      const mList = Array.from(
        container.querySelectorAll(
          'model-response, .model-response-text, message-content'
        )
      );
      if (u && mList.length > 0) {
        // 避免同时选中外层 model-response 与内层 message-content 造成重复
        const topModels = mList.filter(
          (el) => !mList.some((other) => other !== el && other.contains(el))
        );
        pairs.push({ userEl: u, assistantEls: topModels });
      }
    }
    if (pairs.length > 0) return pairs;
  }

  // 通用自定义标签顺序扫描（user-query + model-response）
  const streamNodes = Array.from(
    transcript.querySelectorAll('user-query, model-response')
  );
  for (const node of streamNodes) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'user-query') {
      pairs.push({ userEl: node, assistantEls: [] });
    } else if (tag === 'model-response' && pairs.length > 0) {
      pairs[pairs.length - 1].assistantEls.push(node);
    }
  }

  return pairs.filter((p) => p.assistantEls.length > 0);
}

/** Gemini 为屏幕阅读器插入的隐藏角色标签（如 "You said" / "Gemini said"） */
export const HIDDEN_A11Y_SELECTOR =
  '.cdk-visually-hidden, .screen-reader-only, .sr-only, [class*="visually-hidden"]';

/** 兜底：去掉开头残留的角色标签文字（多语言） */
export function stripRoleLabel(text: string): string {
  return text
    .replace(
      /^\s*(you said|gemini said|show thinking|你说|您说|你说了|gemini 说|显示思路)\s*[:：]?\s*/i,
      ''
    )
    .trim();
}

function extractGeminiUserPrompt(userEl: Element): {
  rawPrompt: string;
  cleanPrompt: string;
  quotes: string[];
} {
  const queryBody =
    userEl.querySelector('.query-text, user-query-content') ?? userEl;
  const clone = queryBody.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(`button, svg, mat-icon, style, script, ${HIDDEN_A11Y_SELECTOR}`)
    .forEach((n) => n.remove());

  // 保留换行结构提取用户提问文本
  clone.querySelectorAll('p, div, br').forEach((el) => {
    if (el.tagName.toLowerCase() === 'br') {
      el.replaceWith('\n');
    } else {
      el.append('\n');
    }
  });

  const rawText = stripRoleLabel(
    (clone.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
  );
  const parsed = extractInlineQuotesFromPrompt(rawText);
  return {
    rawPrompt: rawText,
    cleanPrompt: parsed.cleanPrompt,
    quotes: parsed.quotes,
  };
}

function buildGeminiTurn(pair: ReturnType<typeof collectGeminiPairs>[number], idx: number,
  getContentRoot: (el: Element) => Element): ConversationTurn {
  const turnId = `turn_${idx}`;
  const user = extractGeminiUserPrompt(pair.userEl);
  const mergedBlocks: ContentBlock[] = [];

  for (const mEl of pair.assistantEls) {
    const contentRoot = getContentRoot(mEl);
    const subBlocks = readAnswerBlocks(contentRoot);
    for (const sb of subBlocks) {
      mergedBlocks.push({
        ...sb,
        id: `${turnId}_b${mergedBlocks.length}`,
      });
    }
  }

  return {
    id: turnId,
    index: idx,
    userPrompt: user.rawPrompt,
    cleanUserPrompt: user.cleanPrompt,
    quotedSnippets: user.quotes,
    assistantBlocks: mergedBlocks,
    disposition: 'main',
  };
}

// A recent settled prefix is reusable only on this very transcript and route.
// We still read the current DOM, including newly appended/edited answers.
const loadedPrefix = new WeakMap<HTMLElement, { first: Element; href?: string; checked: number }>();

async function loadOlderQueries(scroller: HTMLElement, onProgress?: (count: number) => void, signal?: AbortSignal) {
  const doc = scroller.ownerDocument;
  const reverse = doc.defaultView?.getComputedStyle(scroller).flexDirection === 'column-reverse';
  const href = doc.defaultView?.location.href;
  const queries = scroller.getElementsByTagName('user-query');
  const previous = loadedPrefix.get(scroller);
  const loading = () => !!scroller.querySelector('[aria-busy="true"]') ||
    Array.from(scroller.querySelectorAll('[role="progressbar"], [data-test-id="loading-history-spinner"], [data-test-id="loading-content-spinner"]'))
      .some(el => el.getClientRects().length > 0);
  if (previous && previous.href === href && previous.first === queries[0] &&
      Date.now() - previous.checked < 30_000 && !loading()) return true;

  let first = queries[0];
  let count = queries.length;
  let height = scroller.scrollHeight;
  let quietSince = Date.now();
  const deadline = quietSince + 45_000;
  const triggerPage = () => {
    scroller.scrollTop = reverse ? scroller.clientHeight - scroller.scrollHeight : 0;
    scroller.dispatchEvent(new Event('scroll'));
  };
  onProgress?.(count);
  triggerPage();
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 150));
    if (signal?.aborted || !scroller.isConnected || href !== doc.defaultView?.location.href) return false;
    if (queries[0] !== first || queries.length !== count || scroller.scrollHeight !== height) {
      if (queries.length !== count) onProgress?.(queries.length);
      first = queries[0];
      count = queries.length;
      height = scroller.scrollHeight;
      quietSince = Date.now();
      triggerPage();
    } else if (loading()) {
      quietSince = Date.now();
    } else if (Date.now() - quietSince >= 2400) {
      if (first) loadedPrefix.set(scroller, { first, href, checked: Date.now() });
      return true;
    }
  }
  return false;
}

export const geminiAdapter: PlatformAdapter = {
  id: 'gemini',
  label: 'Google Gemini',

  getTranscriptScroller: doc => findTranscriptScroller(doc, TRANSCRIPT_SCROLLER),

  getMountedOutline(doc) {
    const scope = this.getTranscriptScroller(doc) ?? doc.querySelector('main') ?? doc;
    return readMountedOutline(scope, 'user-query, .user-query-container, .query-text',
      'message-content, .model-response-text, model-response', undefined,
      node => node.closest('.conversation-container, conversation-container, [data-test-id="conversation-turn"]')?.id || undefined);
  },

  async loadOutlineToTop(scroller, visit, signal) {
    const href = scroller.ownerDocument.defaultView?.location.href;
    const complete = await loadOlderQueries(scroller, undefined, signal);
    if (signal.aborted || !scroller.isConnected || scroller.ownerDocument.defaultView?.location.href !== href) return false;
    scrollTranscriptToEdge(scroller, 'top');
    visit();
    return complete;
  },

  getConversationKey(url, doc) { return conversationKey('gemini', url, doc); },

  getConversationTitle(doc: Document): string {
    const selectedNav = doc.querySelector(
      '.conversation.selected .conversation-title, [aria-current="page"] .title-text, [aria-current="page"] [data-test-id="conversation-title"]'
    );
    const navText = selectedNav?.textContent?.trim();
    if (navText) return navText;

    const raw = (doc.title || '')
      .replace(/\s*[-|–]\s*Google Gemini\s*$/i, '')
      .replace(/^Google Gemini$/i, '')
      .trim();
    return raw || t('geminiTitle');
  },

  extractTurns(doc: Document): ConversationTurn[] {
    const pairs = collectGeminiPairs(doc);
    return pairs.map((pair, idx) => buildGeminiTurn(pair, idx, el => this.getContentRoot(el)));
  },

  extractTurnAt(doc, index) {
    const pair = collectGeminiPairs(doc)[index];
    return pair ? buildGeminiTurn(pair, index, el => this.getContentRoot(el)) : null;
  },

  async extractAllTurnsAsync(doc, onProgress, onLimited) {
    // Older turns are prepended in the transcript. Do not scroll the history sidebar.
    const scroller = this.getTranscriptScroller(doc);
    if (!scroller || scroller.clientHeight === 0) return this.extractTurns(doc);
    const original = scroller.scrollTop;
    const initialHeight = scroller.scrollHeight;
    const reverse = doc.defaultView?.getComputedStyle(scroller).flexDirection === 'column-reverse';
    const href = doc.defaultView?.location.href;
    try {
      const complete = await loadOlderQueries(scroller, onProgress);
      if (!scroller.isConnected || href !== doc.defaultView?.location.href) return [];
      if (!complete) onLimited?.();
      return this.extractTurns(doc);
    } finally {
      scroller.scrollTop = original + (reverse ? 0 : scroller.scrollHeight - initialHeight);
    }
  },

  resolveSelectionBlock(selection: Selection, doc: Document) {
    const quotedText = selection.toString().trim();
    if (!quotedText || quotedText.length < 2 || selection.rangeCount === 0) {
      return null;
    }

    const anchorNode = selection.getRangeAt(0).commonAncestorContainer;
    const anchorEl =
      anchorNode.nodeType === Node.ELEMENT_NODE
        ? (anchorNode as Element)
        : anchorNode.parentElement;
    if (!anchorEl) return null;

    const pairs = collectGeminiPairs(doc);
    const turnIdx = pairs.findIndex((p) =>
      p.assistantEls.some((el) => el.contains(anchorEl))
    );
    if (turnIdx < 0) return null;

    const turn = buildGeminiTurn(pairs[turnIdx], turnIdx, el => this.getContentRoot(el));
    if (!turn || turn.assistantBlocks.length === 0) return null;

    const matchedBlock =
      findBestMatchingBlock(quotedText, turn.assistantBlocks) ??
      turn.assistantBlocks[0];

    return {
      turnIndex: turnIdx,
      blockFingerprint: matchedBlock.fingerprint,
      quotedText,
    };
  },

  insertQuoteToComposer(quotedText: string, doc: Document): boolean {
    const formattedQuote = quotedText
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');

    const richEditor = doc.querySelector<HTMLElement>(
      'rich-textarea .ql-editor, div.ql-editor[contenteditable="true"], div[contenteditable="true"][role="textbox"]'
    );
    if (richEditor) {
      richEditor.focus();
      const existing = (richEditor.textContent ?? '').trim();
      const nextText = existing
        ? `${formattedQuote}\n\n${existing}`
        : `${formattedQuote}\n\n`;
      richEditor.innerHTML = '';
      for (const line of nextText.split('\n')) {
        const p = doc.createElement('p');
        if (line) {
          p.textContent = line;
        } else {
          p.appendChild(doc.createElement('br'));
        }
        richEditor.appendChild(p);
      }
      richEditor.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    const textarea = doc.querySelector<HTMLTextAreaElement>('textarea');
    if (textarea) {
      const existing = textarea.value.trim();
      textarea.value = existing
        ? `${formattedQuote}\n\n${existing}`
        : `${formattedQuote}\n\n`;
      textarea.focus();
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    return false;
  },

  getAssistantElementsByTurn(doc: Document): Element[][] {
    return collectGeminiPairs(doc).map((p) => p.assistantEls);
  },

  getContentRoot(assistantEl: Element): Element {
    return (
      assistantEl.querySelector(
        'message-content .markdown, message-content, .markdown'
      ) ?? assistantEl
    );
  },
};
