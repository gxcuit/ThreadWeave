import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookmarkCheck, FolderKanban, Loader2 } from 'lucide-react';
import { buildSelectionClip } from '@/utils/adapters/block-clipper';
import {
  extractInitialCuratedDocument,
  resolveAdapter,
} from '@/utils/adapters/registry';
import type {
  ActiveTabSessionSummary,
  ExtensionRuntimeMessage,
} from '@/utils/ai/messaging';
import { renderClipsMarkdown } from '@/utils/core/clip-exporter';
import { mergeSavedWithFreshDocument } from '@/utils/core/curation-reducer';
import { renderCuratedMarkdown } from '@/utils/core/markdown-exporter';
import {
  DEFAULT_EXPORT_OPTIONS,
  type ConversationTurn,
  type CuratedDocument,
  type ExportClip,
  type ExportScope,
  type PendingQuoteAnchor,
} from '@/utils/core/models';
import {
  addClip,
  CLIPS_CHANGED_EVENT,
  clearClips,
  DEFAULT_UI_PREFS,
  loadClips,
  loadCuratedDocument,
  loadPendingAnchors,
  loadUIPrefs,
  type UIPrefs,
} from '@/utils/storage/session-store';
import { t } from '@/utils/i18n';
import { BlockHoverClipHandle } from './BlockHoverClipHandle';
import { ConversationOutline } from './ConversationOutline';
import { CurationStudio } from './CurationStudio';
import { SelectionQuotePill } from './SelectionQuotePill';
import { SelectionHighlights } from './SelectionHighlights';

interface StudioSessionBundle {
  doc: CuratedDocument;
  rawTurns: ConversationTurn[];
  pendingAnchors: PendingQuoteAnchor[];
  initialScope: ExportScope;
  limited: boolean;
}

type TurnScan = { turns: ConversationTurn[]; limited: boolean };

export const ExtensionHostApp: React.FC = () => {
  const [studioBundle, setStudioBundle] = useState<StudioSessionBundle | null>(
    null
  );
  const [emptyToast, setEmptyToast] = useState(false);
  const [scanningTurnCount, setScanningTurnCount] = useState<number | null>(
    null
  );
  const activeScan = useRef<{ href: string; task: Promise<TurnScan> } | null>(null);
  const opening = useRef(false);
  const [clips, setClips] = useState<ExportClip[]>([]);
  const [uiPrefs, setUiPrefs] = useState<UIPrefs>(DEFAULT_UI_PREFS);

  const [pageHref, setPageHref] = useState(() => window.location.href);
  const adapter = resolveAdapter(new URL(window.location.href), document);

  const refreshClipsAndPrefs = useCallback(async () => {
    const activeAdapter = resolveAdapter(
      new URL(window.location.href),
      document
    );
    if (!activeAdapter) return;
    const convKey = activeAdapter.getConversationKey(
      new URL(window.location.href),
      document
    );
    const [loadedClips, loadedPrefs] = await Promise.all([
      loadClips(convKey),
      loadUIPrefs(),
    ]);
    setClips(loadedClips);
    setUiPrefs(loadedPrefs);
  }, []);

  useEffect(() => {
    refreshClipsAndPrefs();

    const onClipsChanged = (evt: Event) => {
      const customEvt = evt as CustomEvent<{
        conversationKey: string;
        clips: ExportClip[];
      }>;
      const activeAdapter = resolveAdapter(
        new URL(window.location.href),
        document
      );
      if (!activeAdapter) return;
      const currentKey = activeAdapter.getConversationKey(
        new URL(window.location.href),
        document
      );
      if (customEvt.detail?.conversationKey === currentKey) {
        setClips(customEvt.detail.clips);
      }
    };

    window.addEventListener(CLIPS_CHANGED_EVENT, onClipsChanged);

    // 监听 SPA 路由切换（如在 ChatGPT / Gemini 左侧切换不同历史会话）
    let lastHref = window.location.href;
    const urlCheckTimer = window.setInterval(() => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        setPageHref(lastHref);
        setStudioBundle(null);
        refreshClipsAndPrefs();
      }
    }, 1000);

    return () => {
      window.removeEventListener(CLIPS_CHANGED_EVENT, onClipsChanged);
      window.clearInterval(urlCheckTimer);
    };
  }, [refreshClipsAndPrefs]);

  const readTurns = useCallback((adapter: NonNullable<ReturnType<typeof resolveAdapter>>, href: string) => {
    if (activeScan.current?.href === href) return activeScan.current.task;
    const task = (async (): Promise<TurnScan> => {
      // Yield one microtask so the shared task is registered before work starts.
      await Promise.resolve();
      if (!adapter.extractAllTurnsAsync) return { turns: adapter.extractTurns(document), limited: false };
      setScanningTurnCount(0);
      let limited = false;
      const turns = await adapter.extractAllTurnsAsync(document, count => {
        if (activeScan.current?.href === href) setScanningTurnCount(count);
      }, () => { limited = true; });
      return { turns, limited };
    })();
    activeScan.current = { href, task };
    const finish = () => {
      if (activeScan.current?.task !== task) return;
      activeScan.current = null;
      setScanningTurnCount(null);
    };
    void task.then(finish, finish);
    return task;
  }, []);

  const openStudio = useCallback(async (requestedScope?: ExportScope) => {
    if (opening.current) return;
    const url = new URL(window.location.href);
    const activeAdapter = resolveAdapter(url, document);
    if (!activeAdapter) return;
    if (studioBundle?.doc.sourceUrl === url.href) {
      if (requestedScope) setStudioBundle({ ...studioBundle, initialScope: requestedScope });
      return;
    }

    opening.current = true;
    try {
      const convKey = activeAdapter.getConversationKey(url, document);
      const [{ turns: rawTurns, limited }, savedDoc, pendingAnchors, currentClips, currentPrefs] = await Promise.all([
        readTurns(activeAdapter, url.href),
        loadCuratedDocument(convKey),
        loadPendingAnchors(convKey),
        loadClips(convKey),
        loadUIPrefs(),
      ]);
      if (window.location.href !== url.href) return;
      if (rawTurns.length === 0) {
        setEmptyToast(true);
        window.setTimeout(() => setEmptyToast(false), 2600);
        return;
      }

      setClips(currentClips);
      setUiPrefs(currentPrefs);

      const finalDoc = savedDoc && !limited
        ? mergeSavedWithFreshDocument(savedDoc, rawTurns, pendingAnchors)
        : extractInitialCuratedDocument(
            activeAdapter,
            url,
            document,
            pendingAnchors,
            rawTurns
          );

      let initialScope: ExportScope = 'all';
      if (requestedScope) {
        initialScope = requestedScope;
      } else if (currentPrefs.defaultExportScope === 'clips') {
        initialScope = 'clips';
      } else if (
        currentPrefs.defaultExportScope === 'auto' &&
        currentClips.length > 0
      ) {
        initialScope = 'clips';
      }

      setStudioBundle({
        doc: finalDoc,
        rawTurns,
        pendingAnchors,
        initialScope,
        limited,
      });
    } catch {
      if (window.location.href !== url.href) return;
      setEmptyToast(true);
      window.setTimeout(() => setEmptyToast(false), 2600);
    } finally {
      opening.current = false;
    }
  }, [readTurns, studioBundle]);

  // 快捷键 Alt+Shift+E 与来自 Popup 的指令监听
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.code === 'KeyE') {
        e.preventDefault();
        openStudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onCustomOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ scope?: ExportScope }>).detail;
      openStudio(detail?.scope);
    };
    window.addEventListener('cc:open-studio', onCustomOpen);

    let cleanupRuntime: (() => void) | undefined;
    if (
      typeof chrome !== 'undefined' &&
      chrome.runtime &&
      chrome.runtime.onMessage
    ) {
      const listener = (
        msg: ExtensionRuntimeMessage,
        _sender: chrome.runtime.MessageSender,
        sendResponse: (res: unknown) => void
      ) => {
        const activeAdapter = resolveAdapter(
          new URL(window.location.href),
          document
        );
        if (!activeAdapter) {
          sendResponse({ ok: false, error: '当前页面不受支持' });
          return false;
        }

        const url = new URL(window.location.href);
        const convKey = activeAdapter.getConversationKey(url, document);

        if (msg?.type === 'CC_OPEN_STUDIO') {
          openStudio(msg.scope);
          sendResponse({ ok: true });
          return false;
        }

        if (msg?.type === 'CC_UI_PREFS_UPDATED') {
          setUiPrefs(msg.prefs);
          sendResponse({ ok: true });
          return false;
        }

        if (msg?.type === 'CC_GET_SESSION_SUMMARY') {
          loadClips(convKey).then((sessionClips) => {
            const sel = window.getSelection();
            const hasActiveSelection = Boolean(
              sel &&
                !sel.isCollapsed &&
                activeAdapter.resolveSelectionBlock(sel, document)
            );
            const summary: ActiveTabSessionSummary = {
              supported: true,
              conversationKey: convKey,
              title: activeAdapter.getConversationTitle(document),
              platform: activeAdapter.id,
              sourceUrl: url.href,
              clipCount: sessionClips.length,
              hasActiveSelection,
            };
            sendResponse({ ok: true, summary });
          });
          return true;
        }

        if (msg?.type === 'CC_ADD_CURRENT_SELECTION') {
          const sel = window.getSelection();
          const clipPayload = sel
            ? buildSelectionClip(sel, activeAdapter, document, convKey)
            : null;
          if (!clipPayload) {
            sendResponse({
              ok: false,
              error: '请先在对话页中用鼠标选中一段 AI 回答文字',
            });
            return false;
          }
          addClip(clipPayload).then(({ added, clips: nextClips }) => {
            window.getSelection()?.removeAllRanges();
            sendResponse({
              ok: true,
              added,
              clipCount: nextClips.length,
            });
          });
          return true;
        }

        if (msg?.type === 'CC_CLEAR_SESSION_CLIPS') {
          clearClips(convKey).then(() => {
            sendResponse({ ok: true, clipCount: 0 });
          });
          return true;
        }

        if (msg?.type === 'CC_EXPORT_MARKDOWN_NOW') {
          Promise.all([
            loadCuratedDocument(convKey),
            loadPendingAnchors(convKey),
            loadClips(convKey),
          ]).then(([savedDoc, pendingAnchors, sessionClips]) => {
            const title = activeAdapter.getConversationTitle(document);
            if (msg.scope === 'clips') {
              if (sessionClips.length === 0) {
                sendResponse({
                  ok: false,
                  error:
                    '当前还没有已选摘录，请先在页面中划词点击「加入导出」或悬停段落左侧点击「+」',
                });
                return;
              }
              const opts = savedDoc?.exportOptions ?? DEFAULT_EXPORT_OPTIONS;
              const markdown = renderClipsMarkdown(
                {
                  title,
                  platform: activeAdapter.id,
                  sourceUrl: url.href,
                },
                sessionClips,
                opts
              );
              sendResponse({ ok: true, markdown, title });
              return;
            }

            readTurns(activeAdapter, url.href).then(({ turns: rawTurns, limited }) => {
              if (window.location.href !== url.href) {
                sendResponse({ ok: false, error: t('refresh') });
                return;
              }
              if (rawTurns.length === 0) {
                sendResponse({
                  ok: false,
                  error: '当前页面尚未检测到可导出的问答对话',
                });
                return;
              }
              if (limited) {
                sendResponse({ ok: false, error: t('turnScanLimited') });
                return;
              }
              const doc = savedDoc
                ? mergeSavedWithFreshDocument(savedDoc, rawTurns, pendingAnchors)
                : extractInitialCuratedDocument(
                    activeAdapter,
                    url,
                    document,
                    pendingAnchors,
                    rawTurns
                  );
              const markdown = renderCuratedMarkdown(doc);
              sendResponse({ ok: true, markdown, title: doc.title });
            }, () => sendResponse({ ok: false, error: t('refresh') }));
          }, () => sendResponse({ ok: false, error: t('refresh') }));
          return true;
        }

        return false;
      };
      chrome.runtime.onMessage.addListener(listener);
      cleanupRuntime = () => chrome.runtime.onMessage.removeListener(listener);
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('cc:open-studio', onCustomOpen);
      cleanupRuntime?.();
    };
  }, [openStudio, readTurns]);

  if (!adapter) return null;

  return (
    <div className="cc-root">
      <SelectionHighlights adapter={adapter} clips={clips} href={pageHref} />
      <SelectionQuotePill key={pageHref} adapter={adapter} />

      <BlockHoverClipHandle
        adapter={adapter}
        enabled={uiPrefs.showBlockHoverButton}
        clips={clips}
      />

      {/* 右下角常驻悬浮入口按钮组 */}
      {!studioBundle && (
        <div
          style={{
            position: 'fixed',
            right: '20px',
            bottom: '22px',
            zIndex: 2147483644,
          }}
          className="flex items-center gap-2"
        >
          {scanningTurnCount === null && <ConversationOutline key={pageHref} adapter={adapter} href={pageHref} />}
          {clips.length > 0 && (
            <button
              type="button"
              onClick={() => openStudio('clips')}
              title={t('onlyClips')}
              className="flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xl ring-1 ring-white/20 transition hover:bg-emerald-500 hover:scale-[1.02]"
            >
              <BookmarkCheck className="h-4 w-4" />
              <span>{t('onlyClips')} ({clips.length})</span>
            </button>
          )}

          <button
            type="button"
            disabled={scanningTurnCount !== null}
            onClick={() => openStudio()}
            aria-label={t('organize')}
            title={`${t('organize')} (Alt+Shift+E)`}
            className="flex h-8 min-w-8 items-center justify-center gap-1 rounded-full bg-slate-900 px-2 text-xs font-semibold text-white shadow-xl ring-1 ring-white/15 transition hover:bg-indigo-600 hover:scale-[1.02] disabled:cursor-wait disabled:opacity-90"
          >
            {scanningTurnCount !== null ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-indigo-300" />
                <span>
                  {t('scanning')} ({scanningTurnCount})
                </span>
              </>
            ) : (
              <>
                <FolderKanban className="h-4 w-4 text-indigo-300" />
              </>
            )}
          </button>
        </div>
      )}

      {emptyToast && (
        <div
          style={{
            position: 'fixed',
            right: '20px',
            bottom: '72px',
            zIndex: 2147483645,
          }}
          className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs text-amber-200 shadow-lg"
        >
          {t('emptyTurns')}
        </div>
      )}

      {studioBundle && (
        <CurationStudio
          initialDoc={studioBundle.doc}
          rawTurns={studioBundle.rawTurns}
          pendingAnchors={studioBundle.pendingAnchors}
          initialScope={studioBundle.initialScope}
          limited={studioBundle.limited}
          clips={clips}
          adapter={adapter}
          onClose={() => setStudioBundle(null)}
        />
      )}
    </div>
  );
};
