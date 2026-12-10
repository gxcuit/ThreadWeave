import { useEffect, useId, useState } from 'react';
import { ListTree } from 'lucide-react';
import { scrollTranscriptToEdge, type OutlineEntry } from '@/utils/adapters/outline';
import type { PlatformAdapter } from '@/utils/adapters/types';
import { t } from '@/utils/i18n';

const itemIds = new WeakMap<Element, number>();
let nextId = 0;
function itemId(element: Element) {
  let id = itemIds.get(element);
  if (id === undefined) itemIds.set(element, id = nextId++);
  return id;
}

export function ConversationOutline({ adapter, href }: { adapter: PlatformAdapter; href: string }) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<OutlineEntry[]>([]);

  useEffect(() => {
    if (!open) return;
    function refresh() {
      const next = window.location.href === href ? adapter.getMountedOutline(document) : [];
      setEntries(previous => previous.length === next.length && previous.every((entry, index) =>
        entry.element === next[index].element && entry.text === next[index].text && entry.level === next[index].level
      ) ? previous : next);
    }
    refresh();
    let timer: number | undefined;
    const observer = new MutationObserver(() => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        refresh();
      }, 150);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [adapter, href, open]);

  function jumpToEdge(edge: 'top' | 'bottom') {
    if (window.location.href !== href) return;
    const scroller = adapter.getTranscriptScroller(document) ?? document.scrollingElement;
    if (scroller) scrollTranscriptToEdge(scroller, edge);
  }

  function jumpToEntry(entry: OutlineEntry) {
    if (window.location.href !== href || !entry.element.isConnected) return;
    // A virtual list can recycle this node before the observer refreshes the outline.
    const stillCurrent = adapter.getMountedOutline(document).some(current =>
      current.element === entry.element && current.text === entry.text && current.level === entry.level);
    if (stillCurrent) entry.element.scrollIntoView({ behavior: 'instant', block: 'center' });
  }

  return (
    <>
      <button type="button" popoverTarget={panelId}
        className="flex h-8 items-center gap-1.5 rounded-full bg-slate-900 px-3 text-xs font-semibold text-white shadow-xl ring-1 ring-white/15 hover:bg-indigo-600">
        <ListTree className="h-4 w-4" aria-hidden="true" />
        {t('outline')}
      </button>
      <nav id={panelId} popover="auto" aria-label={t('outline')}
        className="fixed inset-[auto_20px_64px_auto] m-0 w-80 max-w-[calc(100vw-40px)] rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 shadow-xl"
        onToggle={event => {
          setOpen(event.newState === 'open');
          if (event.newState === 'closed') setEntries([]);
        }}>
        <div className="flex items-center justify-between gap-2">
          <strong>{t('outline')}</strong>
          <div className="flex gap-1">
            <button type="button" className="rounded-md px-2 py-1.5 hover:bg-slate-100" onClick={() => jumpToEdge('top')}>{t('outlineTop')}</button>
            <button type="button" className="rounded-md px-2 py-1.5 hover:bg-slate-100" onClick={() => jumpToEdge('bottom')}>{t('outlineBottom')}</button>
          </div>
        </div>
        {open && <>
          <p className="my-2 text-slate-600">{t('outlineMounted')}</p>
          {entries.length ? (
            <ul className="max-h-[min(50dvh,22rem)] list-none space-y-0.5 overflow-y-auto overscroll-contain">
              {entries.map(entry => (
                <li key={itemId(entry.element)} style={{ paddingInlineStart: entry.level ? `${Math.min(entry.level, 4) * 0.65}rem` : undefined }}>
                  <button type="button" onClick={() => jumpToEntry(entry)} title={entry.text}
                    className={`block w-full break-words rounded-md px-2 py-1.5 text-start hover:bg-indigo-50 ${entry.level ? 'text-slate-700' : 'font-semibold'}`}>
                    <span className="line-clamp-2">{entry.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p>{t('outlineEmpty')}</p>}
        </>}
      </nav>
    </>
  );
}
