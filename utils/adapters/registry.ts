import { autoMatchTurnAnchors } from '../core/anchor-matcher';
import {
  DEFAULT_EXPORT_OPTIONS,
  type ConversationTurn,
  type CuratedDocument,
  type PendingQuoteAnchor,
} from '../core/models';
import { chatgptAdapter } from './chatgpt';
import type { PlatformAdapter } from './types';
import { siteForUrl, type SiteId } from './sites';
import { geminiAdapter } from './gemini';

const ADAPTERS: Record<SiteId, PlatformAdapter> = { chatgpt: chatgptAdapter, gemini: geminiAdapter };

export function resolveAdapter(
  url: URL = new URL(window.location.href),
  doc: Document = document
): PlatformAdapter | null {
  const site = siteForUrl(url);
  if (site) return ADAPTERS[site];
  const fixture = doc.documentElement.getAttribute('data-cc-platform');
  if (
    url.pathname === '/playground.html' &&
    doc.documentElement.hasAttribute('data-cc-conv-key') &&
    (['chrome-extension:', 'moz-extension:'].includes(url.protocol) || url.hostname === 'localhost') &&
    fixture && Object.hasOwn(ADAPTERS, fixture)
  ) return ADAPTERS[fixture as SiteId];
  return null;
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
