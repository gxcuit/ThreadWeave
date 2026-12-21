import type { ConversationTurn } from '../core/models';
import type { SiteId } from './sites';
import type { OutlineEntry } from './outline';

export interface PlatformAdapter {
  readonly id: SiteId;
  readonly label: string;
  getMountedOutline(doc: Document): OutlineEntry[];
  /** Visit older windows on explicit Top only. False means the walk was interrupted or incomplete. */
  loadOutlineToTop?(scroller: HTMLElement, visit: (prependedHeight?: number) => void, signal: AbortSignal): Promise<boolean>;
  getTranscriptScroller(doc: Document): HTMLElement | null;
  getConversationKey(url: URL, doc: Document): string;
  getConversationTitle(doc: Document): string;
  extractTurnAt(doc: Document, index: number): ConversationTurn | null;
  extractTurns(doc: Document): ConversationTurn[];
  /**
   * 针对开启了虚拟滚动列表（如 ChatGPT 长会话）的页面，异步扫描并采集全量对话轮次
   */
  extractAllTurnsAsync?(
    doc: Document,
    onProgress?: (collectedCount: number) => void,
    onLimited?: () => void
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
