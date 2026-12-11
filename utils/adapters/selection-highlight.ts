import type { SelectionHighlightAnchor } from '../core/models';
import type { PlatformAdapter } from './types';

// Exact text fingerprint: unlike Markdown matching, whitespace/case matter for offsets.
function textKey(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${hash >>> 0}:${text.length}`;
}

export function captureSelectionHighlight(range: Range, adapter: PlatformAdapter, doc: Document): SelectionHighlightAnchor | undefined {
  const root = adapter.getAssistantElementsByTurn(doc).flat().map(el => adapter.getContentRoot(el))
    .find(el => el.contains(range.startContainer) && el.contains(range.endContainer));
  if (!root || range.collapsed) return;
  const before = doc.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const text = range.toString();
  return { rootKey: textKey(root.textContent ?? ''), start, end: start + text.length, text };
}

export function restoreSelectionHighlights(anchors: SelectionHighlightAnchor[], adapter: PlatformAdapter, doc: Document): Range[] {
  const roots = [...new Set(adapter.getAssistantElementsByTurn(doc).flat().map(el => adapter.getContentRoot(el)))];
  const indexed = roots.map(root => ({ root, key: textKey(root.textContent ?? '') }));
  const ranges: Range[] = [];
  const nodesByRoot = new Map<Element, Text[]>();
  for (const anchor of anchors) {
    const matches = indexed.filter(entry => entry.key === anchor.rootKey);
    // Never guess among identical answers or changed content.
    if (matches.length !== 1 || anchor.start < 0 || anchor.end <= anchor.start) continue;
    const root = matches[0].root;
    if ((root.textContent ?? '').slice(anchor.start, anchor.end) !== anchor.text) continue;
    let nodes = nodesByRoot.get(root);
    if (!nodes) {
      nodes = [];
      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
      nodesByRoot.set(root, nodes);
    }
    const range = doc.createRange();
    let offset = 0;
    let started = false;
    for (const node of nodes) {
      const end = offset + node.length;
      if (!started && anchor.start >= offset && anchor.start < end) {
        range.setStart(node, anchor.start - offset);
        started = true;
      }
      if (started && anchor.end <= end) {
        range.setEnd(node, anchor.end - offset);
        ranges.push(range);
        break;
      }
      offset = end;
    }
  }
  return ranges;
}
