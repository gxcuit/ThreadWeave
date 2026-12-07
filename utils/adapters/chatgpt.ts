import { extractInlineQuotesFromPrompt } from '../core/anchor-matcher';
import type { ContentBlock, ConversationTurn, PlatformId } from '../core/models';
import { findBestMatchingBlock } from '../core/text-fingerprint';
import { htmlElementToContentBlocks } from './html-to-blocks';

export interface PlatformAdapter {
  readonly id: PlatformId;
  readonly label: string;
  matches(url: URL, doc: Document): boolean;
  getConversationKey(url: URL, doc: Document): string;
  getConversationTitle(doc: Document): string;
  extractTurns(doc: Document): ConversationTurn[];
  /**
   * 针对开启了虚拟滚动列表（如 ChatGPT 长会话）的页面，异步扫描并采集全量对话轮次
   */
  extractAllTurnsAsync?(
    doc: Document,
    onProgress?: (collectedCount: number) => void
  ): Promise<ConversationTurn[]>;
  resolveSelectionBlock(
    selection: Selection,
    doc: Document
  ): {
    turnIndex: number;
    blockFingerprint: string;
    quotedText: string;
  } | null;
  insertQuoteToComposer(quotedText: string, doc: Document): boolean;
  /** 每轮 AI 回答的 DOM 容器（数组下标与 extractTurns 的 index 一一对应） */
  getAssistantElementsByTurn(doc: Document): Element[][];
  /** AI 回答容器内真正承载 Markdown 渲染内容的根节点 */
  getContentRoot(assistantEl: Element): Element;
}

const SR_ONLY_SELECTOR =
  '.sr-only, .visually-hidden, .screen-reader-only, [class*="sr-only"], [class*="visually-hidden"]';

const USER_NODE_SELECTOR = [
  '[data-user-message-bubble="true"]',
  '[data-markdown-text-tone="user-message"]',
  '[data-chatgpt-search-unit-key$=":user"]',
  '[data-content-search-unit-key$=":user"]',
  '[data-message-author-role="user"]',
  '[data-message-role="user"]',
  '[data-testid="user-message"]',
  '[data-testid*="user-message"]',
  '[class*="user-message-bubble"]',
].join(', ');

const ASSISTANT_NODE_SELECTOR = [
  '[data-chatgpt-assistant-response]',
  '[data-final-response]',
  '[data-response-body]',
  '[data-chatgpt-search-unit-key$=":assistant"]',
  '[data-content-search-unit-key$=":assistant"]',
  '[data-message-author-role="assistant"]',
  '[data-message-role="assistant"]',
  '[data-message-author-role="model"]',
  '[data-message-role="model"]',
  '[data-testid="assistant-message"]',
  '[data-testid*="assistant-message"]',
  '.agent-turn',
].join(', ');

const MARKDOWN_ROOT_SELECTOR = [
  '[data-markdown-text-style="assistant-message"]',
  '[data-dil-response]',
  '.markdown',
  '[class*="markdown"]',
  '.prose',
  '[class*="prose"]',
].join(', ');

const USER_SPEAKER_RE =
  /^\s*(you said|user said|你说|你說|您说|您說|你说了|你說了|あなたの発言|vous avez dit|du sagtest|dijiste|você disse)\s*[:：]?\s*(?:you|user|你|您)?\s*$/i;

const ASSISTANT_SPEAKER_RE =
  /^\s*(chatgpt said|assistant said|ai said|chatgpt\s*说|chatgpt\s*說|chatgpt\s*回答)\s*[:：]?\s*(?:chatgpt|assistant|ai)?\s*$/i;

function isUserSpeakerLabel(text: string): boolean {
  const t = text.trim();
  return USER_SPEAKER_RE.test(t);
}

function isAssistantSpeakerLabel(text: string): boolean {
  const t = text.trim();
  if (!t || isUserSpeakerLabel(t)) return false;
  if (ASSISTANT_SPEAKER_RE.test(t)) return true;
  // 兼容 Custom GPT 名称，如 "Consensus said:" / "代码助手 说："
  return (
    /^.{1,50}\bsaid\s*[:：]?\s*$/i.test(t) ||
    /^.{1,30}(?:说|說|回答)\s*[:：]?\s*$/.test(t)
  );
}

function stripChatGPTRoleLabel(text: string): string {
  return text
    .replace(
      /^\s*(you said|user said|chatgpt said|assistant said|你说|你說|您说|您說|你说了|你說了|chatgpt\s*说|chatgpt\s*說)\s*[:：]?\s*/i,
      ''
    )
    .trim();
}

function dedupeTopElements(elements: Element[]): Element[] {
  return elements.filter(
    (el) => !elements.some((other) => other !== el && other.contains(el))
  );
}

function hasMeaningfulAssistantContent(el: Element): boolean {
  if ((el.textContent ?? '').trim().length > 0) return true;
  return Boolean(el.querySelector('pre, code, table, img, .katex, math'));
}

function findVisibleMarkdownRoots(container: Element): Element[] {
  const excludedAncestorSelector = `details:not([open]), [aria-hidden="true"], [data-cc-ignore], [data-markdown-copy="exclude"], ${USER_NODE_SELECTOR}, [data-turn="user"]`;

  // 优先定位新版 ChatGPT 的最内层内容根（兼容 [data-markdown-text-style="assistant-message"] 与 [data-dil-response] 两种嵌套顺序）
  const modernSelector =
    '[data-markdown-text-style="assistant-message"], [data-dil-response]';
  const modernNodes = (
    container.matches(modernSelector)
      ? [container, ...Array.from(container.querySelectorAll(modernSelector))]
      : Array.from(container.querySelectorAll(modernSelector))
  ).filter((el) => !el.closest(excludedAncestorSelector));

  if (modernNodes.length > 0) {
    const leafModernNodes = modernNodes.filter(
      (el) => !modernNodes.some((other) => other !== el && el.contains(other))
    );
    const nonEmptyLeaves = leafModernNodes.filter(hasMeaningfulAssistantContent);
    return nonEmptyLeaves.length > 0 ? nonEmptyLeaves : leafModernNodes;
  }

  if (
    container.matches(MARKDOWN_ROOT_SELECTOR) &&
    !container.closest(excludedAncestorSelector)
  ) {
    return [container];
  }

  const raw = Array.from(container.querySelectorAll(MARKDOWN_ROOT_SELECTOR)).filter(
    (el) => !el.closest(excludedAncestorSelector)
  );
  const top = dedupeTopElements(raw);
  const nonEmpty = top.filter(hasMeaningfulAssistantContent);
  return nonEmpty.length > 0 ? nonEmpty : top;
}

function hasSrOnlySpeaker(
  container: Element,
  predicate: (label: string) => boolean
): boolean {
  const nodes = Array.from(container.querySelectorAll(SR_ONLY_SELECTOR));
  return nodes.some((n) => predicate(n.textContent ?? ''));
}

function findExplicitUserNodes(container: Element): Element[] {
  if (container.matches(USER_NODE_SELECTOR)) return [container];
  return dedupeTopElements(
    Array.from(container.querySelectorAll(USER_NODE_SELECTOR))
  );
}

function findExplicitAssistantNodes(container: Element): Element[] {
  if (container.matches(ASSISTANT_NODE_SELECTOR)) return [container];
  return dedupeTopElements(
    Array.from(container.querySelectorAll(ASSISTANT_NODE_SELECTOR))
  ).filter(hasMeaningfulAssistantContent);
}

function isAssistantTurnAttr(val: string | null): boolean {
  return val === 'assistant' || val === 'agent' || val === 'model';
}

function hasExplicitUserSignal(container: Element): boolean {
  if (container.getAttribute('data-turn') === 'user') return true;
  if (container.getAttribute('data-conversation-role') === 'user') return true;
  if (
    container.querySelector(
      '[data-turn="user"], [data-conversation-role="user"]'
    )
  ) {
    return true;
  }
  if (findExplicitUserNodes(container).length > 0) return true;
  return hasSrOnlySpeaker(container, isUserSpeakerLabel);
}

function hasExplicitAssistantSignal(container: Element): boolean {
  if (isAssistantTurnAttr(container.getAttribute('data-turn'))) return true;
  if (container.getAttribute('data-conversation-role') === 'assistant') {
    return true;
  }
  if (
    container.querySelector(
      '[data-turn="assistant"], [data-turn="agent"], [data-turn="model"], [data-conversation-role="assistant"]'
    )
  ) {
    return true;
  }
  if (findExplicitAssistantNodes(container).length > 0) return true;
  return hasSrOnlySpeaker(container, isAssistantSpeakerLabel);
}

function resolveAssistantElementsInContainer(
  container: Element,
  sameTurnHasUser: boolean
): Element[] {
  const explicitAssistant = findExplicitAssistantNodes(container);
  if (explicitAssistant.length > 0) {
    return explicitAssistant;
  }

  const subTurnAssistant = dedupeTopElements(
    Array.from(
      container.querySelectorAll(
        '[data-turn="assistant"], [data-turn="agent"], [data-turn="model"]'
      )
    )
  ).filter(hasMeaningfulAssistantContent);
  if (subTurnAssistant.length > 0) {
    return subTurnAssistant;
  }

  const mdRoots = findVisibleMarkdownRoots(container).filter(
    hasMeaningfulAssistantContent
  );

  if (!sameTurnHasUser) {
    if (mdRoots.length > 0) {
      return mdRoots.length === 1 ? [container] : mdRoots;
    }
    if (
      hasExplicitAssistantSignal(container) &&
      hasMeaningfulAssistantContent(container)
    ) {
      return [container];
    }
    return [];
  }

  // 同一容器内同时包住 User 与 Assistant 的变体：确保 Markdown 节点独立于用户气泡之外
  if (mdRoots.length > 0) {
    const userNodes = findExplicitUserNodes(container);
    const outsideUser =
      userNodes.length > 0
        ? mdRoots.filter((md) => !userNodes.some((u) => u.contains(md)))
        : mdRoots;
    if (
      outsideUser.length > 0 &&
      (hasExplicitAssistantSignal(container) ||
        userNodes.length > 0 ||
        findStandaloneUserPreWrap(container) !== null)
    ) {
      return outsideUser;
    }
  }

  return [];
}

function findStandaloneUserPreWrap(container: Element): Element | null {
  const candidates = Array.from(
    container.querySelectorAll('.whitespace-pre-wrap')
  ).filter(
    (el) =>
      !el.closest(
        `${MARKDOWN_ROOT_SELECTOR}, pre, code, button, details, ${ASSISTANT_NODE_SELECTOR}, [data-turn="assistant"], [data-turn="agent"], [data-cc-ignore]`
      ) && (el.textContent ?? '').trim().length > 0
  );
  return candidates[0] ?? null;
}

function normalizeMultilineText(el: HTMLElement): string {
  el.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  el.querySelectorAll('p, div, li').forEach((block) => {
    block.append('\n');
  });
  return (el.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

function extractChatGPTUserTurnData(userRoot: Element): {
  rawPrompt: string;
  cleanPrompt: string;
  quotes: string[];
} {
  const clone = userRoot.cloneNode(true) as HTMLElement;

  // 移除同一外层容器中可能共存的 AI 回答子树、系统搜索提示胶囊、隐藏无障碍角色标签与按钮图标噪音
  clone
    .querySelectorAll(
      [
        ASSISTANT_NODE_SELECTOR,
        '[data-turn="assistant"]',
        '[data-turn="agent"]',
        '[data-turn="model"]',
        '[data-markdown-copy="exclude"]',
        '[data-prompt-link-href^="chatgpt-system-hint://"]',
        '[data-system-hint-type]',
        '[data-chatgpt-agent-turn-start]',
        '[data-turn-disclosure-button]',
        '[data-cc-ignore]',
        '[hidden]',
        'button',
        'svg',
        'style',
        'script',
        'noscript',
        SR_ONLY_SELECTOR,
      ].join(', ')
    )
    .forEach((el) => el.remove());

  // 若外层容器同时包住问答但未标 assistant 属性，剥离用户气泡之外的 .markdown 回答区
  const explicitUserInClone = clone.querySelector(USER_NODE_SELECTOR);
  clone.querySelectorAll(MARKDOWN_ROOT_SELECTOR).forEach((mdEl) => {
    if (explicitUserInClone) {
      if (!explicitUserInClone.contains(mdEl)) {
        mdEl.remove();
      }
    } else if (!clone.matches(MARKDOWN_ROOT_SELECTOR)) {
      const preWrap = findStandaloneUserPreWrap(clone);
      if (preWrap && !preWrap.contains(mdEl)) {
        mdEl.remove();
      }
    }
  });

  const nativeQuotes: string[] = [];

  // 识别 ChatGPT 原生「Ask ChatGPT」选区引用气泡（通常位于消息主体上方的引用块或带引用图标容器）
  const messageBubble =
    clone.querySelector(
      '[data-user-message-bubble="true"], [data-markdown-text-tone="user-message"], [data-message-author-role="user"], [data-message-role="user"], [data-testid="user-message"], [data-testid*="user-message"], [class*="user-message-bubble"], [data-turn="user"], .whitespace-pre-wrap'
    ) ?? clone;
  const quoteEls = Array.from(
    clone.querySelectorAll(
      'blockquote, [data-testid*="quote"], [data-inline-selection-pill]'
    )
  );

  for (const qEl of quoteEls) {
    const qText = (qEl.textContent ?? '').trim();
    if (qText) {
      nativeQuotes.push(qText);
    }
    qEl.remove();
  }

  // 若外层容器中有位于 user 气泡之外的引用块文本，也单独提取
  if (messageBubble !== clone) {
    const bubbleClone = messageBubble.cloneNode(true) as HTMLElement;
    const outerClone = clone.cloneNode(true) as HTMLElement;
    outerClone
      .querySelectorAll(
        `${USER_NODE_SELECTOR}, [data-turn="user"], .whitespace-pre-wrap`
      )
      .forEach((n) => n.remove());
    const extraQuoteText = stripChatGPTRoleLabel(outerClone.textContent ?? '');
    if (extraQuoteText && extraQuoteText.length >= 4) {
      nativeQuotes.push(extraQuoteText);
    }
    const rawText = stripChatGPTRoleLabel(normalizeMultilineText(bubbleClone));
    const inlineParsed = extractInlineQuotesFromPrompt(rawText);
    return {
      rawPrompt: rawText,
      cleanPrompt: inlineParsed.cleanPrompt,
      quotes: Array.from(new Set([...nativeQuotes, ...inlineParsed.quotes])),
    };
  }

  const rawText = stripChatGPTRoleLabel(normalizeMultilineText(clone));
  const inlineParsed = extractInlineQuotesFromPrompt(rawText);
  return {
    rawPrompt: rawText,
    cleanPrompt: inlineParsed.cleanPrompt,
    quotes: Array.from(new Set([...nativeQuotes, ...inlineParsed.quotes])),
  };
}

function pairTurnContainers(
  containers: Element[]
): Array<{ userEl: Element; assistantEls: Element[] }> {
  const pairs: Array<{ userEl: Element; assistantEls: Element[] }> = [];

  for (const turnEl of containers) {
    if (turnEl.matches('form, nav, aside, header, script, style')) continue;

    const explicitUser = hasExplicitUserSignal(turnEl);
    const explicitAssistant = hasExplicitAssistantSignal(turnEl);
    const standaloneUserPreWrap = !explicitAssistant
      ? findStandaloneUserPreWrap(turnEl)
      : null;
    const hasUser = explicitUser || Boolean(standaloneUserPreWrap);

    const assistantEls = resolveAssistantElementsInContainer(turnEl, hasUser);

    if (hasUser) {
      const scopedUserEl =
        turnEl.querySelector(
          '[data-chatgpt-search-unit-key$=":user"], [data-content-search-unit-key$=":user"]'
        ) ?? turnEl;
      pairs.push({ userEl: scopedUserEl, assistantEls: [] });
      if (assistantEls.length > 0) {
        pairs[pairs.length - 1].assistantEls.push(...assistantEls);
      }
      continue;
    }

    if (assistantEls.length > 0) {
      if (pairs.length > 0) {
        pairs[pairs.length - 1].assistantEls.push(...assistantEls);
      }
      continue;
    }

    // 兜底：位于对话轮次容器列表中、非 AI 回答且包含可见提问文本的容器视为用户提问轮
    const cleanClone = turnEl.cloneNode(true) as HTMLElement;
    cleanClone
      .querySelectorAll(`button, svg, style, script, form, ${SR_ONLY_SELECTOR}`)
      .forEach((n) => n.remove());
    if (stripChatGPTRoleLabel(cleanClone.textContent ?? '').length > 0) {
      pairs.push({ userEl: turnEl, assistantEls: [] });
    }
  }

  return pairs.filter((p) => p.assistantEls.length > 0);
}

function collectBySpeakerHeadings(
  scopeRoot: Element
): Array<{ userEl: Element; assistantEls: Element[] }> {
  const srNodes = Array.from(scopeRoot.querySelectorAll(SR_ONLY_SELECTOR)).filter(
    (el) => !el.closest('nav, aside, form, header')
  );
  const pairs: Array<{ userEl: Element; assistantEls: Element[] }> = [];

  for (const sr of srNodes) {
    const label = sr.textContent ?? '';
    const block = sr.parentElement;
    if (!block) continue;

    if (isUserSpeakerLabel(label)) {
      pairs.push({ userEl: block, assistantEls: [] });
      const inlineAssist = resolveAssistantElementsInContainer(block, true);
      if (inlineAssist.length > 0) {
        pairs[pairs.length - 1].assistantEls.push(...inlineAssist);
      }
    } else if (isAssistantSpeakerLabel(label) && pairs.length > 0) {
      const aEls = resolveAssistantElementsInContainer(block, false);
      if (aEls.length > 0) {
        pairs[pairs.length - 1].assistantEls.push(...aEls);
      }
    }
  }

  return pairs.filter((p) => p.assistantEls.length > 0);
}

function collectByMarkdownGeometry(
  scopeRoot: Element
): Array<{ userEl: Element; assistantEls: Element[] }> {
  const mdRoots = findVisibleMarkdownRoots(scopeRoot).filter(
    (el) =>
      !el.closest('nav, aside, form, header') &&
      hasMeaningfulAssistantContent(el)
  );
  if (mdRoots.length === 0) return [];

  // 多轮对话：利用首个与末个 .markdown 的最近公共祖先（LCA）定位对话流列表根节点
  if (mdRoots.length >= 2) {
    const firstMd = mdRoots[0];
    const lastMd = mdRoots[mdRoots.length - 1];
    let item: Element | null = firstMd;
    while (item?.parentElement && scopeRoot.contains(item.parentElement)) {
      if (item.parentElement.contains(lastMd)) {
        const listChildren = Array.from(item.parentElement.children).filter(
          (c) => !c.querySelector('form, #prompt-textarea')
        );
        const lcaPairs = pairTurnContainers(listChildren);
        if (lcaPairs.length > 0) return lcaPairs;
        break;
      }
      item = item.parentElement;
    }
  }

  // 单轮对话（或同一轮内含多个 .markdown）：从首个 .markdown 向上回溯寻找前序用户提问兄弟节点
  let curr: Element | null = mdRoots[0];
  while (curr && curr !== scopeRoot && curr.parentElement) {
    const parentEl: Element = curr.parentElement;
    if (!scopeRoot.contains(parentEl)) break;

    const siblings = Array.from(parentEl.children).filter(
      (c) =>
        !c.matches('form, nav, aside, header, script, style') &&
        !c.querySelector('form, #prompt-textarea')
    );
    const currIdx = siblings.indexOf(curr);
    if (currIdx > 0) {
      const prevSiblings = siblings.slice(0, currIdx);
      for (let i = prevSiblings.length - 1; i >= 0; i--) {
        const cand = prevSiblings[i];
        if (findVisibleMarkdownRoots(cand).length > 0) continue;
        const probe = cand.cloneNode(true) as HTMLElement;
        probe
          .querySelectorAll(`button, svg, style, script, ${SR_ONLY_SELECTOR}`)
          .forEach((n) => n.remove());
        if (stripChatGPTRoleLabel(probe.textContent ?? '').length > 0) {
          return [{ userEl: cand, assistantEls: mdRoots }];
        }
      }
    }

    const inlineUser = findStandaloneUserPreWrap(curr);
    if (inlineUser) {
      return [{ userEl: curr, assistantEls: mdRoots }];
    }

    curr = parentEl;
  }

  return [];
}

function collectAssistantContainers(doc: Document): Array<{
  userEl: Element;
  assistantEls: Element[];
}> {
  const scopeRoot =
    doc.querySelector(
      '[data-rail-chat-transcript="true"], [aria-label="Conversation"], #thread, main'
    ) ??
    doc.body ??
    doc.documentElement;

  // Tier 0: 2026 新版 ChatGPT [data-turn-key] / [data-content-search-turn-key] 虚拟化对话容器
  const turnKeyContainers = dedupeTopElements(
    Array.from(
      scopeRoot.querySelectorAll(
        '[data-turn-key], [data-content-search-turn-key]'
      )
    )
  );
  if (turnKeyContainers.length > 0) {
    const pairs = pairTurnContainers(turnKeyContainers);
    if (pairs.length > 0) return pairs;
  }

  // Tier 1A: 匹配所有标签（article / section / div）的 conversation-turn 容器
  const turnContainers = dedupeTopElements(
    Array.from(
      scopeRoot.querySelectorAll(
        '[data-testid^="conversation-turn-"], [data-testid="conversation-turn"], div.group\\/conversation-turn'
      )
    )
  );
  if (turnContainers.length > 0) {
    const pairs = pairTurnContainers(turnContainers);
    if (pairs.length > 0) return pairs;
  }

  // Tier 1B: 直接按 data-turn 属性容器配对（兼容移除 data-testid 的新版 section/div）
  const dataTurnNodes = dedupeTopElements(
    Array.from(
      scopeRoot.querySelectorAll(
        '[data-turn="user"], [data-turn="assistant"], [data-turn="agent"], [data-turn="model"]'
      )
    )
  );
  if (dataTurnNodes.length > 0) {
    const pairs = pairTurnContainers(dataTurnNodes);
    if (pairs.length > 0) return pairs;
  }

  // Tier 2: 扫描显式消息角色节点（data-message-author-role / data-message-role / testid）
  const roleNodes = dedupeTopElements(
    Array.from(
      scopeRoot.querySelectorAll(
        `${USER_NODE_SELECTOR}, ${ASSISTANT_NODE_SELECTOR}`
      )
    )
  );
  if (roleNodes.length > 0) {
    const pairs: Array<{ userEl: Element; assistantEls: Element[] }> = [];
    for (const node of roleNodes) {
      if (node.matches(USER_NODE_SELECTOR)) {
        pairs.push({ userEl: node, assistantEls: [] });
      } else if (
        node.matches(ASSISTANT_NODE_SELECTOR) &&
        hasMeaningfulAssistantContent(node) &&
        pairs.length > 0
      ) {
        pairs[pairs.length - 1].assistantEls.push(node);
      }
    }
    const valid = pairs.filter((p) => p.assistantEls.length > 0);
    if (valid.length > 0) return valid;
  }

  // Tier 3: 扫描对话主区域内的 [data-turn-id] 或语义化 <article> 容器
  const structuralTurns = dedupeTopElements(
    Array.from(scopeRoot.querySelectorAll('[data-turn-id], article')).filter(
      (el) => !el.closest('nav, aside, form, header')
    )
  );
  if (structuralTurns.length > 0) {
    const pairs = pairTurnContainers(structuralTurns);
    if (pairs.length > 0) return pairs;
  }

  // Tier 4: 基于屏幕阅读器隐藏角色标题（"You said:" / "ChatGPT said:" / 多语言）配对
  const srPairs = collectBySpeakerHeadings(scopeRoot);
  if (srPairs.length > 0) return srPairs;

  // Tier 5: 基于 .markdown / .prose 节点的 DOM 树最近公共祖先（LCA）几何回退配对
  return collectByMarkdownGeometry(scopeRoot);
}

function buildTurnFromPair(
  pair: { userEl: Element; assistantEls: Element[] },
  idx: number,
  getContentRoot: (el: Element) => Element
): ConversationTurn {
  const turnId = `turn_${idx}`;
  const user = extractChatGPTUserTurnData(pair.userEl);
  const mergedBlocks: ContentBlock[] = [];

  for (const aEl of pair.assistantEls) {
    const contentRoot = getContentRoot(aEl);
    const subBlocks = htmlElementToContentBlocks(contentRoot, turnId);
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

function reindexTurns(turns: ConversationTurn[]): ConversationTurn[] {
  return turns.map((turn, idx) => {
    const turnId = `turn_${idx}`;
    return {
      ...turn,
      id: turnId,
      index: idx,
      assistantBlocks: turn.assistantBlocks.map((b, bIdx) => ({
        ...b,
        id: `${turnId}_b${bIdx}`,
      })),
    };
  });
}

interface CachedVirtualizedSession {
  orderedKeys: string[];
  turnsByKey: Map<string, ConversationTurn>;
}

const virtualizedSessionCache = new Map<string, CachedVirtualizedSession>();

export function clearChatGPTVirtualizedCache(): void {
  virtualizedSessionCache.clear();
}

function isTurnElementHydrated(turnEl: Element): boolean {
  if (!hasExplicitAssistantSignal(turnEl)) return true;
  const roots = findVisibleMarkdownRoots(turnEl);
  return (
    roots.length > 0 &&
    roots.some(
      (r) => r.children.length > 0 && hasMeaningfulAssistantContent(r)
    )
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

async function waitViewportTurnsHydrated(
  scroller: HTMLElement,
  doc: Document,
  maxWaitMs = 750
): Promise<void> {
  const start = Date.now();
  const win = doc.defaultView;
  const vh = win?.innerHeight || scroller.clientHeight || 800;

  while (Date.now() - start < maxWaitMs) {
    const turnEls = Array.from(scroller.querySelectorAll('[data-turn-key]'));
    const visible = turnEls.filter((el) => {
      const r = el.getBoundingClientRect();
      return (r.width > 0 || r.height > 0) && r.bottom > -100 && r.top < vh + 220;
    });
    const targets = visible.length > 0 ? visible : turnEls.slice(0, 1);
    if (targets.length > 0 && targets.every(isTurnElementHydrated)) {
      return;
    }
    await sleepMs(35);
  }
}

function extractTurnFromTurnKeyElement(
  turnEl: Element,
  getContentRoot: (el: Element) => Element
): ConversationTurn | null {
  const pairs = pairTurnContainers([turnEl]);
  if (pairs.length === 0) return null;
  const turn = buildTurnFromPair(pairs[0], 0, getContentRoot);
  return turn.assistantBlocks.length > 0 ? turn : null;
}

export const chatgptAdapter: PlatformAdapter = {
  id: 'chatgpt',
  label: 'ChatGPT',

  matches(url: URL, doc: Document): boolean {
    if (doc.documentElement.getAttribute('data-cc-platform') === 'chatgpt') {
      return true;
    }
    return (
      url.hostname === 'chatgpt.com' ||
      url.hostname.endsWith('.chatgpt.com') ||
      url.hostname === 'chat.openai.com'
    );
  },

  getConversationKey(url: URL, doc: Document): string {
    const explicitKey = doc.documentElement.getAttribute('data-cc-conv-key');
    if (explicitKey) return explicitKey;
    const match = url.pathname.match(/\/c\/([a-zA-Z0-9-]+)/);
    return match ? `chatgpt:${match[1]}` : `chatgpt:${url.pathname}`;
  },

  getConversationTitle(doc: Document): string {
    const raw = (doc.title || '').replace(/\s*[-|–]\s*ChatGPT\s*$/i, '').trim();
    return raw && raw.toLowerCase() !== 'chatgpt' ? raw : 'ChatGPT 会话整理';
  },

  extractTurns(doc: Document): ConversationTurn[] {
    const pairs = collectAssistantContainers(doc);
    return pairs.map((pair, idx) =>
      buildTurnFromPair(pair, idx, (el) => this.getContentRoot(el))
    );
  },

  async extractAllTurnsAsync(
    doc: Document,
    onProgress?: (collectedCount: number) => void
  ): Promise<ConversationTurn[]> {
    const scroller = doc.querySelector<HTMLElement>(
      '[data-app-action-timeline-scroll], .thread-scroll-container, [role="region"][aria-label="Conversation"]'
    );
    const initialVtEls = scroller
      ? Array.from(scroller.querySelectorAll<HTMLElement>('[data-virtualized-turn]'))
      : [];

    if (!scroller || initialVtEls.length === 0) {
      return this.extractTurns(doc);
    }

    const urlStr = doc.defaultView?.location?.href || 'https://chatgpt.com/';
    const convKey = this.getConversationKey(new URL(urlStr), doc);

    const getMarginTop = (vtList: HTMLElement[]): number => {
      const p = vtList[0]?.parentElement;
      if (!p || p === scroller) return 0;
      return Number.parseFloat(p.style.marginTop || '0') || 0;
    };

    const initialMarginTop = getMarginTop(initialVtEls);
    const initialSpan = initialVtEls.reduce(
      (sum, v) => sum + v.offsetHeight + 12,
      0
    );
    const initialAllHydrated = initialVtEls.every((vt) => {
      const tk = vt.querySelector('[data-turn-key]');
      return !tk || isTurnElementHydrated(tk);
    });

    // 快速通道 1：所有虚拟项均已挂载在 DOM 中且无顶部/底部折叠缺口
    if (
      initialMarginTop <= 5 &&
      scroller.scrollHeight - (initialMarginTop + initialSpan) <= 180 &&
      initialAllHydrated
    ) {
      const turns = this.extractTurns(doc);
      const keys = initialVtEls
        .map((vt) => vt.querySelector('[data-turn-key]')?.getAttribute('data-turn-key'))
        .filter((k): k is string => Boolean(k));
      if (keys.length === turns.length && keys.length > 0) {
        const map = new Map<string, ConversationTurn>();
        keys.forEach((k, i) => map.set(k, turns[i]));
        virtualizedSessionCache.set(convKey, { orderedKeys: keys, turnsByKey: map });
      }
      return turns;
    }

    // 快速通道 2：当前会话已完成过全量扫描，且当前底部挂载轮次与历史缓存连续衔接
    const cached = virtualizedSessionCache.get(convKey);
    if (
      cached &&
      cached.orderedKeys.length > 0 &&
      scroller.scrollHeight - (initialMarginTop + initialSpan) <= 180 &&
      initialAllHydrated
    ) {
      const mountedEntries: Array<{ key: string; turn: ConversationTurn }> = [];
      for (const vt of initialVtEls) {
        const tkEl = vt.querySelector('[data-turn-key]');
        const key = tkEl?.getAttribute('data-turn-key');
        if (!tkEl || !key) continue;
        const t = extractTurnFromTurnKeyElement(tkEl, (el) =>
          this.getContentRoot(el)
        );
        if (t) mountedEntries.push({ key, turn: t });
      }
      if (mountedEntries.length > 0) {
        const firstMountedKey = mountedEntries[0].key;
        const overlapIdx = cached.orderedKeys.indexOf(firstMountedKey);
        if (overlapIdx >= 0) {
          const nextKeys = [
            ...cached.orderedKeys.slice(0, overlapIdx),
            ...mountedEntries.map((e) => e.key),
          ];
          for (const entry of mountedEntries) {
            cached.turnsByKey.set(entry.key, entry.turn);
          }
          cached.orderedKeys = Array.from(new Set(nextKeys));
          const assembled = cached.orderedKeys
            .map((k) => cached.turnsByKey.get(k))
            .filter((t): t is ConversationTurn => Boolean(t));
          if (assembled.length > 0) {
            return reindexTurns(assembled);
          }
        }
      }
    }

    // 完整采集通道：
    // 1) 先回到顶部触发 ChatGPT 历史分页全量加载；
    // 2) 临时撑高滚动容器（父级 overflow:hidden 裁剪无闪烁），让 TALVT 虚拟列表与 IntersectionObserver 一次性挂载并水合全部轮次；
    // 3) 若仍存在超出超大高度的剩余虚拟区（或纯 scroll 驱动环境），自动衔接跨步滚动兜底，最后恢复原滚动位置。
    const origScrollTop = scroller.scrollTop;
    const atBottomInitially =
      scroller.scrollHeight - (scroller.scrollTop + scroller.clientHeight) <= 250;
    const prevCss = scroller.style.cssText;

    const orderedKeys: string[] = [];
    const turnsByKey = new Map<string, ConversationTurn>();

    const harvestMountedHydratedTurns = () => {
      const tkList = Array.from(scroller.querySelectorAll('[data-turn-key]'));
      for (const tkEl of tkList) {
        const key = tkEl.getAttribute('data-turn-key');
        if (!key || !isTurnElementHydrated(tkEl)) continue;
        const prev = turnsByKey.get(key);
        const extracted = extractTurnFromTurnKeyElement(tkEl, (el) =>
          this.getContentRoot(el)
        );
        if (extracted) {
          if (!turnsByKey.has(key)) {
            orderedKeys.push(key);
          }
          if (
            !prev ||
            extracted.assistantBlocks.length >= prev.assistantBlocks.length
          ) {
            turnsByKey.set(key, extracted);
          }
          onProgress?.(turnsByKey.size);
        }
      }
    };

    try {
      scroller.style.overflowAnchor = 'none';
      scroller.style.scrollBehavior = 'auto';

      // 阶段 1：置顶触发所有前序历史分页块加载直至首轮 key 稳定
      let lastFirstKey: string | null = null;
      let sameFirstKeyTicks = 0;
      for (let p = 0; p < 25; p++) {
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event('scroll'));
        await sleepMs(90);
        const firstKey =
          scroller
            .querySelector('[data-turn-key]')
            ?.getAttribute('data-turn-key') ?? null;
        const vtNow = Array.from(
          scroller.querySelectorAll<HTMLElement>('[data-virtualized-turn]')
        );
        if (
          firstKey &&
          firstKey === lastFirstKey &&
          getMarginTop(vtNow) <= 5 &&
          scroller.scrollTop <= 5
        ) {
          sameFirstKeyTicks++;
          if (sameFirstKeyTicks >= 4) break;
        } else {
          sameFirstKeyTicks = 0;
          lastFirstKey = firstKey;
        }
      }

      // 阶段 2：临时扩展滚动视口高度以解除虚拟列表裁剪，一次性并发水合全量对话轮次
      const win = doc.defaultView;
      scroller.style.cssText = `${prevCss}; height: 600000px !important; max-height: none !important; min-height: 600000px !important; overflow-anchor: none !important; scroll-behavior: auto !important;`;
      scroller.scrollTop = 0;
      win?.dispatchEvent(new Event('resize'));
      scroller.dispatchEvent(new Event('scroll'));

      let prevMountedCount = 0;
      let stableHydratedTicks = 0;
      const expandDeadline = Date.now() + 8500;
      while (Date.now() < expandDeadline) {
        scroller.scrollTop = 0;
        await sleepMs(80);
        const tks = Array.from(scroller.querySelectorAll('[data-turn-key]'));
        const hydratedNow = tks.filter(isTurnElementHydrated).length;
        if (hydratedNow > turnsByKey.size) {
          onProgress?.(hydratedNow);
        }
        const allReady = tks.length > 0 && hydratedNow === tks.length;
        if (allReady && tks.length === prevMountedCount) {
          stableHydratedTicks++;
          if (stableHydratedTicks >= 3) break;
        } else {
          stableHydratedTicks = 0;
        }
        prevMountedCount = tks.length;
      }

      harvestMountedHydratedTurns();

      // 恢复原始容器样式，检查是否仍有未覆盖的虚拟滚动区（兼容非 ResizeObserver 驱动场景）
      scroller.style.cssText = prevCss;
      win?.dispatchEvent(new Event('resize'));
      await sleepMs(30);

      const vtAfterExpand = Array.from(
        scroller.querySelectorAll<HTMLElement>('[data-virtualized-turn]')
      );
      const spanAfterExpand = vtAfterExpand.reduce(
        (s, v) => s + v.offsetHeight + 12,
        0
      );
      const needsScrollFallback =
        orderedKeys.length <= initialVtEls.length &&
        scroller.scrollHeight -
          (getMarginTop(vtAfterExpand) + spanAfterExpand) >
          180;

      if (needsScrollFallback) {
        scroller.style.scrollBehavior = 'auto';
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event('scroll'));
        await sleepMs(40);

        for (let step = 0; step < 80; step++) {
          await waitViewportTurnsHydrated(scroller, doc, 750);
          const vtList = Array.from(
            scroller.querySelectorAll<HTMLElement>('[data-virtualized-turn]')
          );
          const marginTop = getMarginTop(vtList);
          let runningOffset = marginTop;
          let continuousHydratedBottom = marginTop;
          let brokeChain = false;

          for (const vt of vtList) {
            const h = vt.offsetHeight;
            const tkEl = vt.querySelector('[data-turn-key]');
            const key = tkEl?.getAttribute('data-turn-key');
            const hydrated = tkEl ? isTurnElementHydrated(tkEl) : false;

            if (tkEl && key && hydrated) {
              const prev = turnsByKey.get(key);
              const extracted = extractTurnFromTurnKeyElement(tkEl, (el) =>
                this.getContentRoot(el)
              );
              if (extracted) {
                if (!turnsByKey.has(key)) orderedKeys.push(key);
                if (
                  !prev ||
                  extracted.assistantBlocks.length >=
                    prev.assistantBlocks.length
                ) {
                  turnsByKey.set(key, extracted);
                }
                onProgress?.(turnsByKey.size);
              }
              if (!brokeChain) continuousHydratedBottom = runningOffset + h;
            } else if (key && turnsByKey.has(key)) {
              if (!brokeChain) continuousHydratedBottom = runningOffset + h;
            } else {
              brokeChain = true;
            }
            runningOffset += h + 12;
          }

          const maxScrollTop = Math.max(
            0,
            scroller.scrollHeight - scroller.clientHeight
          );
          if (scroller.scrollTop >= maxScrollTop - 5 && !brokeChain) break;

          const minAdvance =
            scroller.scrollTop + Math.max(450, scroller.clientHeight * 0.8);
          const nextScrollTop = Math.min(
            maxScrollTop,
            Math.max(minAdvance, continuousHydratedBottom - 80)
          );
          if (nextScrollTop <= scroller.scrollTop + 2) {
            if (scroller.scrollTop >= maxScrollTop - 5) break;
            scroller.scrollTop = Math.min(
              maxScrollTop,
              scroller.scrollTop + Math.max(500, scroller.clientHeight)
            );
          } else {
            scroller.scrollTop = nextScrollTop;
          }
          scroller.dispatchEvent(new Event('scroll'));
          await sleepMs(35);
        }
      }
    } finally {
      scroller.style.cssText = prevCss;
      doc.defaultView?.dispatchEvent(new Event('resize'));
      scroller.scrollTop = atBottomInitially
        ? Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        : origScrollTop;
      scroller.dispatchEvent(new Event('scroll'));
    }

    if (orderedKeys.length === 0) {
      return this.extractTurns(doc);
    }

    virtualizedSessionCache.set(convKey, { orderedKeys, turnsByKey });
    const fullTurns = orderedKeys
      .map((k) => turnsByKey.get(k))
      .filter((t): t is ConversationTurn => Boolean(t));

    return reindexTurns(fullTurns);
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

    const pairs = collectAssistantContainers(doc);
    const turnIdx = pairs.findIndex((p) =>
      p.assistantEls.some((el) => el.contains(anchorEl))
    );
    if (turnIdx < 0) return null;

    const turns = this.extractTurns(doc);
    const turn = turns[turnIdx];
    if (!turn || turn.assistantBlocks.length === 0) return null;

    // 找出包含选中片段的最佳段落块（自动忽略 Markdown 粗体/反引号等符号差异）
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

    const proseMirrorCandidates = Array.from(
      doc.querySelectorAll<HTMLElement>(
        '[data-chatgpt-composer] [contenteditable="true"], #prompt-textarea[contenteditable="true"], #prompt-textarea [contenteditable="true"], div[contenteditable="true"]#prompt-textarea, div.ProseMirror[contenteditable="true"], [data-composer-markdown][contenteditable="true"], form div[contenteditable="true"][role="textbox"]'
      )
    );
    const proseMirror =
      proseMirrorCandidates.find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }) ?? proseMirrorCandidates[0];
    if (proseMirror) {
      proseMirror.focus();
      const existing = (proseMirror.textContent ?? '').trim();
      const nextText = existing
        ? `${formattedQuote}\n\n${existing}`
        : `${formattedQuote}\n\n`;
      proseMirror.innerHTML = '';
      for (const line of nextText.split('\n')) {
        const p = doc.createElement('p');
        if (line) {
          p.textContent = line;
        } else {
          p.appendChild(doc.createElement('br'));
        }
        proseMirror.appendChild(p);
      }
      proseMirror.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }

    const textarea = doc.querySelector<HTMLTextAreaElement>(
      'textarea#prompt-textarea, textarea'
    );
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
    return collectAssistantContainers(doc).map((p) => p.assistantEls);
  },

  getContentRoot(assistantEl: Element): Element {
    const mdRoots = findVisibleMarkdownRoots(assistantEl);
    return mdRoots[0] ?? assistantEl;
  },
};
