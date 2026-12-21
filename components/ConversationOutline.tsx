import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ListTree } from 'lucide-react';
import { scrollTranscriptToEdge } from '@/utils/adapters/outline';
import { groupOutline, mergeOutline, type CachedGroup } from '@/utils/adapters/outline-cache';
import type { PlatformAdapter } from '@/utils/adapters/types';
import { t } from '@/utils/i18n';

type Edge = 'top' | 'bottom';

export function ConversationOutline({ adapter, href }: { adapter: PlatformAdapter; href: string }) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<CachedGroup[]>([]);
  const [hint, setHint] = useState<'outlineMounted' | 'outlineLoading' | 'outlinePartial'>('outlineMounted');
  const list = useRef<HTMLUListElement>(null);
  const edge = useRef<Edge | undefined>('bottom');
  const navigation = useRef<AbortController | null>(null);
  const completed = useRef(new WeakMap<HTMLElement, number>());

  const refresh = useCallback((prependedHeight = 0) => {
    if (window.location.href !== href) return;
    const mounted = adapter.getMountedOutline(document);
    const top = (adapter.getTranscriptScroller(document) ?? document.scrollingElement)?.scrollTop ?? 0;
    const direction = edge.current;
    setGroups(previous => {
      const anchored = prependedHeight
        ? previous.map(group => ({ ...group, top: group.top + prependedHeight }))
        : previous;
      return mergeOutline(anchored, mounted, top, direction);
    });
  }, [adapter, href]);

  function alignList() {
    if (list.current && edge.current) {
      list.current.scrollTop = edge.current === 'top' ? 0 : list.current.scrollHeight;
    }
  }
  useLayoutEffect(alignList, [open, groups]);

  useEffect(() => {
    if (!open) return;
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
      navigation.current?.abort();
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [open, refresh]);

  async function jumpToEdge(target: Edge) {
    if (window.location.href !== href) return;
    navigation.current?.abort();
    // Capture the outgoing window even if its observer update is still pending.
    refresh();
    edge.current = target;
    alignList();
    const scroller = adapter.getTranscriptScroller(document);
    if (target === 'bottom' || !scroller || !adapter.loadOutlineToTop || completed.current.get(scroller) === scroller.scrollHeight) {
      setHint('outlineMounted');
      const container = scroller ?? document.scrollingElement;
      if (container) scrollTranscriptToEdge(container, target);
      return;
    }
    const controller = new AbortController();
    navigation.current = controller;
    const { signal } = controller;
    const cancel = () => controller.abort();
    scroller.addEventListener('wheel', cancel, { passive: true, signal });
    scroller.addEventListener('touchstart', cancel, { passive: true, signal });
    setHint('outlineLoading');
    try {
      const complete = await adapter.loadOutlineToTop(scroller, refresh, signal);
      if (signal.aborted || window.location.href !== href) return;
      if (complete) completed.current.set(scroller, scroller.scrollHeight);
      setHint(complete ? 'outlineMounted' : 'outlinePartial');
    } catch {
      if (!signal.aborted) setHint('outlinePartial');
    } finally {
      if (signal.aborted && navigation.current === controller) setHint('outlineMounted');
      controller.abort();
    }
  }

  async function jumpToEntry(group: CachedGroup, index: number) {
    if (window.location.href !== href) return;
    navigation.current?.abort();
    setHint('outlineMounted');
    edge.current = undefined;
    const controller = new AbortController();
    navigation.current = controller;
    const label = group.entries[index];
    for (let attempt = 0; attempt < 12; attempt++) {
      if (controller.signal.aborted || window.location.href !== href) return;
      const current = groupOutline(adapter.getMountedOutline(document)).find(item => item.key === group.key);
      if (current) {
        const entry = current.entries[index];
        if (entry?.text === label.text && entry.level === label.level) {
          entry.element.scrollIntoView({ behavior: 'instant', block: 'center' });
          return;
        }
        // Never jump to a recycled heading. A remounted answer may still be rendering.
        if (attempt === 0) return;
      }
      if (attempt === 0) {
        const scroller = adapter.getTranscriptScroller(document) ?? document.scrollingElement;
        if (!scroller) return;
        scroller.scrollTo({ top: group.top, behavior: 'instant' });
      }
      await new Promise(resolve => setTimeout(resolve, 60));
    }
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
          if (event.newState === 'closed') {
            navigation.current?.abort();
            edge.current = 'bottom';
          }
        }}>
        <div className="flex items-center justify-between gap-2">
          <strong>{t('outline')}</strong>
          <div className="flex gap-1">
            <button type="button" className="rounded-md px-2 py-1.5 hover:bg-slate-100" onClick={() => jumpToEdge('top')}>{t('outlineTop')}</button>
            <button type="button" className="rounded-md px-2 py-1.5 hover:bg-slate-100" onClick={() => jumpToEdge('bottom')}>{t('outlineBottom')}</button>
          </div>
        </div>
        {open && <>
          <p className="my-2 text-slate-600" role="status">{t(hint)}</p>
          {groups.length ? (
            <ul ref={list} onScroll={event => {
              const el = event.currentTarget;
              if (edge.current === 'bottom' && el.scrollTop + el.clientHeight < el.scrollHeight - 1) edge.current = undefined;
              if (edge.current === 'top' && el.scrollTop > 1) edge.current = undefined;
            }} className="max-h-[min(50dvh,22rem)] list-none space-y-0.5 overflow-y-auto overscroll-contain">
              {groups.map(group => group.entries.map((entry, index) => (
                <li key={`${group.key}:${index}`} style={{ paddingInlineStart: entry.level ? `${Math.min(entry.level, 4) * 0.65}rem` : undefined }}>
                  <button type="button" onClick={() => jumpToEntry(group, index)} title={entry.text}
                    className={`block w-full break-words rounded-md px-2 py-1.5 text-start hover:bg-indigo-50 ${entry.level ? 'text-slate-700' : 'font-semibold'}`}>
                    <span className="line-clamp-2">{entry.text}</span>
                  </button>
                </li>
              )))}
            </ul>
          ) : <p>{t('outlineEmpty')}</p>}
        </>}
      </nav>
    </>
  );
}
