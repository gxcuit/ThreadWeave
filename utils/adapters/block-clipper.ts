import type { PlatformAdapter } from './types';
import { captureSelectionHighlight } from './selection-highlight';
import {
  htmlFragmentToMarkdown,
  unwrapLayoutRoot,
} from './html-to-blocks';
import { formatBlockForMarkdown } from '../core/markdown-exporter';
import type { ContentBlock, ExportClip } from '../core/models';
import { findBestMatchingBlock } from '../core/text-fingerprint';

export interface HoveredBlockCandidate {
  element: HTMLElement;
  rect: DOMRect;
  turnIndex: number;
  blockIndex: number;
  block: ContentBlock;
  formattedMarkdown: string;
  userPrompt: string;
}

/**
 * 扫描某个 AI 回答容器内的所有可独立摘录的真实 DOM 块元素（与 htmlElementToContentBlocks 顺序对齐）
 */
function collectLiveBlockElements(contentRoot: Element): HTMLElement[] {
  const topChildren = unwrapLayoutRoot(contentRoot);
  if (topChildren.length === 0) {
    return contentRoot instanceof HTMLElement ? [contentRoot] : [];
  }

  const out: HTMLElement[] = [];
  for (const child of topChildren) {
    const tag = child.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(child.children).filter(
        (c): c is HTMLElement =>
          c.tagName.toLowerCase() === 'li' && c instanceof HTMLElement
      );
      out.push(...items);
    } else if (child instanceof HTMLElement) {
      out.push(child);
    }
  }
  return out;
}

/**
 * 根据鼠标事件目标节点，解析当前悬停的 AI 回答段落/列表项/代码块/公式块
 */
export function resolveHoveredBlock(
  target: EventTarget | null,
  adapter: PlatformAdapter,
  doc: Document
): HoveredBlockCandidate | null {
  if (!target || !(target instanceof Node)) return null;
  const targetEl =
    target.nodeType === Node.ELEMENT_NODE
      ? (target as Element)
      : target.parentElement;
  if (!targetEl) return null;

  const assistantGroups = adapter.getAssistantElementsByTurn(doc);
  const turnIdx = assistantGroups.findIndex((els) =>
    els.some((el) => el.contains(targetEl))
  );
  if (turnIdx < 0) return null;

  const group = assistantGroups[turnIdx];
  const liveElements: HTMLElement[] = [];
  for (const aEl of group) {
    const root = adapter.getContentRoot(aEl);
    liveElements.push(...collectLiveBlockElements(root));
  }

  const matchedDomIdx = liveElements.findIndex((el) => el.contains(targetEl));
  if (matchedDomIdx < 0) return null;

  const liveEl = liveElements[matchedDomIdx];
  const rect = liveEl.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const turn = adapter.extractTurnAt(doc, turnIdx);
  if (!turn || turn.assistantBlocks.length === 0) return null;

  // 优先按下标精确对应，若存在隐藏噪音节点导致微调偏移则按文本指纹兜底对齐
  let blockIndex = Math.min(matchedDomIdx, turn.assistantBlocks.length - 1);
  let block = turn.assistantBlocks[blockIndex];
  const probeText = (liveEl.textContent ?? '').trim();
  if (probeText && turn.assistantBlocks.length > 1) {
    const best = findBestMatchingBlock(probeText.slice(0, 200), turn.assistantBlocks);
    if (best) {
      const idx = turn.assistantBlocks.findIndex((b) => b.id === best.id);
      if (idx >= 0) {
        blockIndex = idx;
        block = best;
      }
    }
  }

  return {
    element: liveEl,
    rect,
    turnIndex: turnIdx,
    blockIndex,
    block,
    formattedMarkdown: formatBlockForMarkdown(block),
    userPrompt: turn.cleanUserPrompt,
  };
}

/**
 * 将当前浏览器划词选区提取为高保真 Markdown 摘录对象（保留粗体、行内代码、数学公式、代码块等）
 */
export function buildSelectionClip(
  selection: Selection,
  adapter: PlatformAdapter,
  doc: Document,
  conversationKey: string
): Omit<ExportClip, 'id' | 'createdAt'> | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }

  const resolved = adapter.resolveSelectionBlock(selection, doc);
  if (!resolved) return null;

  const turn = adapter.extractTurnAt(doc, resolved.turnIndex);
  if (!turn) return null;

  const blockIdx = Math.max(
    0,
    turn.assistantBlocks.findIndex(
      (b) => b.fingerprint === resolved.blockFingerprint
    )
  );
  const matchedBlock = turn.assistantBlocks[blockIdx];

  // 提取选区 DOM 片段并转换 Markdown；若选区落在 <pre>/<code> 内，包裹代码块栅栏
  const range = selection.getRangeAt(0);
  const ancestor =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement;

  let markdown = '';
  const enclosingPre = ancestor?.closest('pre, code-block, [data-code-block]');
  if (enclosingPre) {
    const rawCode = selection.toString().replace(/\r\n/g, '\n').trimEnd();
    const codeTag = enclosingPre.querySelector('code');
    const dataLang =
      codeTag?.getAttribute('data-language') ??
      enclosingPre.getAttribute('data-language');
    const langMatch = (codeTag?.getAttribute('class') ?? '').match(
      /(?:language-|lang-)([a-zA-Z0-9+#._-]+)/
    );
    const lang = (dataLang || langMatch?.[1] || '').trim().toLowerCase();
    markdown = `\`\`\`${lang}\n${rawCode}\n\`\`\``;
  } else {
    const holder = doc.createElement('div');
    holder.appendChild(range.cloneContents());
    markdown = htmlFragmentToMarkdown(holder) || resolved.quotedText;
  }

  return {
    conversationKey,
    kind: 'selection',
    highlight: captureSelectionHighlight(range, adapter, doc),
    turnIndex: resolved.turnIndex,
    blockIndex: blockIdx,
    blockFingerprint: resolved.blockFingerprint,
    blockType: matchedBlock?.type,
    markdown: markdown.trim() || resolved.quotedText,
    userPrompt: turn.cleanUserPrompt,
  };
}
