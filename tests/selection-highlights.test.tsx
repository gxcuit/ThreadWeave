import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { SelectionHighlights } from '@/components/SelectionHighlights';
import { captureSelectionHighlight, restoreSelectionHighlights } from '@/utils/adapters/selection-highlight';
import type { PlatformAdapter } from '@/utils/adapters/types';
import type { ExportClip } from '@/utils/core/models';
import { addClip, loadClips, removeClip } from '@/utils/storage/session-store';

const adapter = {
  getAssistantElementsByTurn: () => [...document.querySelectorAll('article')].map(el => [el]),
  getContentRoot: (el: Element) => el,
  getConversationKey: () => 'test:highlights',
} as unknown as PlatformAdapter;
const anchors = () => {
  const range = document.createRange();
  range.setStart(document.querySelector('p')!.firstChild!, 2);
  range.setEnd(document.querySelector('strong')!.firstChild!, 3);
  return captureSelectionHighlight(range, adapter, document)!;
};
const payload = () => ({ conversationKey: 'test:highlights', kind: 'selection' as const,
  turnIndex: 0, blockIndex: 0, markdown: 'pha **bet**', userPrompt: '', highlight: anchors() });

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '<article><p>alpha <strong>beta</strong> gamma</p></article>';
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('selection highlight anchors', () => {
  it('restores across inline nodes, reloads and DOM replacement without modifying HTML', () => {
    const anchor = JSON.parse(JSON.stringify(anchors()));
    const html = document.body.innerHTML;
    document.body.innerHTML = html;
    expect(restoreSelectionHighlights([anchor], adapter, document)[0].toString()).toBe('pha bet');
    expect(document.body.innerHTML).toBe(html);
  });
  it('does not depend on mounted turn indices, and refuses ambiguous or changed answers', () => {
    const anchor = anchors();
    document.body.insertAdjacentHTML('afterbegin', '<article>another answer</article>');
    expect(restoreSelectionHighlights([anchor], adapter, document)).toHaveLength(1);
    document.body.append(document.querySelectorAll('article')[1].cloneNode(true));
    expect(restoreSelectionHighlights([anchor], adapter, document)).toHaveLength(0);
    document.querySelectorAll('article')[2].remove();
    document.querySelector('strong')!.textContent = 'changed';
    expect(restoreSelectionHighlights([anchor], adapter, document)).toHaveLength(0);
  });
  it('persists anchors, upgrades legacy clips, deduplicates locations and removes them', async () => {
    const clip = payload();
    await addClip({ ...clip, highlight: undefined });
    expect((await addClip(clip)).added).toBe(false);
    const saved = await loadClips(clip.conversationKey);
    expect(saved[0].highlight).toEqual(clip.highlight);
    expect((await addClip(clip)).clips).toHaveLength(1);
    expect((await addClip({ ...clip, highlight: { ...clip.highlight, start: 0 } })).added).toBe(true);
    await removeClip(clip.conversationKey, saved[0].id);
    expect(await loadClips(clip.conversationKey)).toHaveLength(1);
  });
});

describe('highlight rendering lifecycle', () => {
  it('updates on rerender/remount, clears on removal/navigation and preserves other highlights', async () => {
    vi.useFakeTimers();
    const registry = new Map<string, Set<Range>>();
    const other = new Set<Range>();
    registry.set('host', other);
    vi.stubGlobal('CSS', { highlights: registry });
    vi.stubGlobal('Highlight', class extends Set<Range> {
      constructor(...ranges: Range[]) { super(ranges); }
    });
    const clip: ExportClip = { ...payload(), id: 'one', createdAt: 0 };
    const props = { adapter, clips: [clip], href: window.location.href };
    const { rerender, unmount } = render(<SelectionHighlights {...props} />);
    const name = 'threadweave-export-selection';
    expect([...registry.get(name)!][0].toString()).toBe('pha bet');
    document.querySelector('article')!.innerHTML = '<p>alpha <strong>beta</strong> gamma</p>';
    await act(async () => { await Promise.resolve(); vi.advanceTimersByTime(160); });
    expect([...registry.get(name)!][0].toString()).toBe('pha bet');
    rerender(<SelectionHighlights {...props} clips={[]} />);
    expect(registry.has(name)).toBe(false);
    rerender(<SelectionHighlights {...props} href="https://example.org/other" />);
    expect(registry.has(name)).toBe(false);
    unmount();
    expect(registry.get('host')).toBe(other);
    expect(document.head.querySelector('style')).toBeNull();
  });
  it('gracefully skips unsupported browsers', () => {
    vi.stubGlobal('Highlight', undefined);
    expect(() => render(<SelectionHighlights adapter={adapter} clips={[]} href={location.href} />)).not.toThrow();
  });
});
