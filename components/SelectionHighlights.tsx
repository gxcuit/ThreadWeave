import { useEffect } from 'react';
import type { PlatformAdapter } from '@/utils/adapters/types';
import { restoreSelectionHighlights } from '@/utils/adapters/selection-highlight';
import type { ExportClip } from '@/utils/core/models';

const NAME = 'threadweave-export-selection';

/** Visual companion to the accessible clips list; never wraps host-owned DOM. */
export function SelectionHighlights({ adapter, clips, href }: {
  adapter: PlatformAdapter; clips: ExportClip[]; href: string;
}) {
  useEffect(() => {
    if (typeof Highlight === 'undefined' || !globalThis.CSS?.highlights) return;
    const registry = CSS.highlights;
    const style = document.createElement('style');
    style.textContent = `::highlight(${NAME}) { background-color: #fde68a; color: #1c1917; text-decoration: underline; }`;
    document.head.append(style);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const paint = () => {
      timer = undefined;
      registry.delete(NAME);
      if (window.location.href !== href) return;
      const key = adapter.getConversationKey(new URL(href), document);
      const anchors = clips.filter(clip => clip.conversationKey === key && clip.kind === 'selection')
        .flatMap(clip => clip.highlight ? [clip.highlight] : []);
      if (anchors.length) registry.set(NAME, new Highlight(...restoreSelectionHighlights(anchors, adapter, document)));
    };
    const observer = new MutationObserver(() => {
      // Throttle re-render/streaming updates, without waiting indefinitely for quiet.
      if (timer === undefined) timer = setTimeout(paint, 150);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    paint();
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      registry.delete(NAME); // Preserve highlights owned by the host/other extensions.
      style.remove();
    };
  }, [adapter, clips, href]);
  return null;
}
