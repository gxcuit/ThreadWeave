import { autoMatchTurnAnchors } from '../core/anchor-matcher';
import {
  DEFAULT_EXPORT_OPTIONS,
  type ConversationTurn,
  type CuratedDocument,
  type PendingQuoteAnchor,
} from '../core/models';
import { chatgptAdapter, type PlatformAdapter } from './chatgpt';
import { geminiAdapter } from './gemini';

const ADAPTERS: PlatformAdapter[] = [chatgptAdapter, geminiAdapter];

export function resolveAdapter(
  url: URL = new URL(window.location.href),
  doc: Document = document
): PlatformAdapter | null {
  return ADAPTERS.find((adapter) => adapter.matches(url, doc)) ?? null;
}

export function extractInitialCuratedDocument(
  adapter: PlatformAdapter,
  url: URL,
  doc: Document,
  pendingAnchors: PendingQuoteAnchor[] = [],
  preExtractedTurns?: ConversationTurn[]
): CuratedDocument {
  const rawTurns = preExtractedTurns ?? adapter.extractTurns(doc);
  const matched = autoMatchTurnAnchors(rawTurns, pendingAnchors);
  const isPlayground = doc.documentElement.hasAttribute('data-cc-conv-key');

  return {
    conversationKey: adapter.getConversationKey(url, doc),
    platform: isPlayground ? 'playground' : adapter.id,
    title: adapter.getConversationTitle(doc),
    sourceUrl: url.href,
    turns: matched.turns,
    mounts: matched.mounts,
    exportOptions: { ...DEFAULT_EXPORT_OPTIONS },
    updatedAt: Date.now(),
  };
}
